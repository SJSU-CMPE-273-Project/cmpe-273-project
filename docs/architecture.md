# RelayGuard architecture, as built (Dec 2026)

> **Retired Dec 23, 2026.** The AWS server behind `relayguard.duckdns.org` was deleted and its IP address released after grading, so the live links and SSH commands in this document no longer work. See the [recorded demo](https://www.youtube.com/watch?v=THCjTcttdxk).

Diagrams of what actually runs, on `main` and on the live deploy at
https://relayguard.duckdns.org. GitHub renders the Mermaid blocks below as pictures.
The README has a one-page version; this page goes hop by hop.

1. [The whole system](#1-the-whole-system)
2. [One message, happy path](#2-one-message-happy-path)
3. [A repeat is blocked at the door](#3-a-repeat-is-blocked-at-the-door)
4. [Inside the delivery worker](#4-inside-the-delivery-worker)
5. [When every provider fails: DLQ, AI suggestion, human approval](#5-when-every-provider-fails-dlq-ai-suggestion-human-approval)
6. [How we test it: Toxiproxy and the Oracle](#6-how-we-test-it-toxiproxy-and-the-oracle)
7. [Tracing with OpenTelemetry](#7-tracing-with-opentelemetry)
8. [Where it runs: one-node k3s on AWS](#8-where-it-runs-one-node-k3s-on-aws)
9. [Where to see each part working](#9-where-to-see-each-part-working)

## 1. The whole system

```mermaid
flowchart TB
    subgraph P["Producers"]
        direction TB
        J["Core banking (Java)"]
        PY["Fraud engine (Python)"]
        RB["Auth / OTP (Ruby)"]
        LG["Load generator /<br/>demo trigger"]
    end

    IG[("Iggy<br/>stream relayguard / topic requests<br/>6 partitions, persisted")]
    BR["ingest-bridge (Go)<br/>validate, dedup on event_id,<br/>key = account_id"]
    K[("Kafka<br/>notifications.requested<br/>6 partitions")]
    DLQT[("Kafka<br/>notifications.dlq")]

    subgraph W["Durable delivery"]
        direction TB
        T[["Temporal<br/>1 workflow per account"]]
        DW["delivery-worker ×2 (Go)<br/>one consumer group"]
        T <--> DW
    end

    TP{{"Toxiproxy<br/>:21001 :21002 :21003"}}

    subgraph A["Channel adapters"]
        direction TB
        S1["SMS primary (Ruby)"]
        S2["SMS secondary (Ruby)"]
        PE["Push / email (Node)"]
    end

    OR["Oracle (Python)<br/>plays the provider,<br/>grades every run"]

    PG[("PostgreSQL<br/>processed_events · deliveries<br/>delivery_attempts · dead_letters<br/>replay_requests · agent_proposals<br/>producer_controls · ops_audit")]

    subgraph C["Ops console (React + Node)"]
        direction TB
        PUB["Public: read-only<br/>relayguard.duckdns.org"]
        OPC["Operator: private<br/>SSH tunnel + token"]
    end

    GM["Gemini<br/>(DLQ suggestions)"]
    JG["Jaeger /jaeger<br/>(Instana when the trial is up)"]

    P --> IG --> BR --> K --> DW
    DW --> TP --> A --> OR
    DW -. "all channels failed" .-> DLQT
    BR --- PG
    DW --- PG
    C --- PG
    OPC -. "Ask AI" .-> GM
    PUB -. "Oracle results" .-> OR
    BR & DW & A & OR -. "OTLP spans" .-> JG
```

What each box is for:

| Box | Job | Guarantee it carries |
|---|---|---|
| **Iggy** | Fast front door. A producer is done once Iggy has the message on disk. | Nothing lost between "sent" and "processed" |
| **ingest-bridge** | Reads Iggy, drops repeats (`processed_events`, `ON CONFLICT DO NOTHING`), writes Kafka with key `account_id`, honours the per-producer kill switch (`producer_controls`). Saves its Iggy offset so a crash resumes in place. | Exactly once at the door; ordering starts here |
| **Kafka** | Work log. Same key → same partition, so one account's messages stay in order. Two workers share the 6 partitions in one consumer group and rebalance if one dies. | Order per account; worker failover |
| **Temporal + worker** | One workflow per account sends messages strictly in sequence. Retries, circuit breaker, failover, 429 handling, TTL. Ledger rows in Postgres stop a retry from sending twice. | Exactly once delivery; in order; nothing late |
| **Toxiproxy** | A proxy on every worker → adapter link. Normally a pass-through; tests use it to cut or slow a link on command. | Lets us *prove* the above under real network faults |
| **Adapters** | Turn a delivery into a provider call. Bulkhead (cap on in-flight calls) and 429 back pressure. | Overload is pushed back, not dropped |
| **Oracle** | Pretends to be the phone company. Records every message it receives and grades: no loss, no duplicates, order, latency, TTL. | Independent evidence: RelayGuard does not grade itself |
| **Ops console** | Public read-only view; private operator view for replay, kill switch, Ask AI, approve. | A human stays in control |

`notifications.status` is created by `infra/kafka/create-topics.sh` but nothing publishes to it yet; status lives in Postgres (`deliveries`, `delivery_attempts`).

## 2. One message, happy path

The span names in brackets are what you see for that step in Jaeger.

```mermaid
sequenceDiagram
    autonumber
    participant P as Producer
    participant IG as Iggy
    participant BR as ingest-bridge
    participant PG as Postgres
    participant K as Kafka
    participant W as delivery-worker
    participant TP as Toxiproxy
    participant S as SMS primary
    participant O as Oracle

    P->>IG: NotificationRequested (event_id, account_id, sequence)
    IG-->>P: stored on disk
    BR->>IG: poll partition
    Note over BR: [bridge.process]
    BR->>PG: INSERT processed_events (new event_id)
    BR->>K: produce, key = account_id
    W->>K: consume (consumer group)
    Note over W: [worker.handoff] to the account's Temporal workflow
    W->>PG: ledger: pending
    Note over W: [delivery.attempt sms_primary]
    W->>TP: POST :21001/send
    TP->>S: forward
    Note over S: [POST /send]
    S->>O: POST /sms
    Note over O: [POST /sms] record receipt
    O-->>S: 200
    S-->>W: 200 (via Toxiproxy)
    W->>PG: ledger: delivered
```

## 3. A repeat is blocked at the door

This is the "Blocked at the door" counter on the public site. The demo button sends 3 new
messages and then the same 3 again.

```mermaid
sequenceDiagram
    participant P as Producer (retrying after a timeout)
    participant IG as Iggy
    participant BR as ingest-bridge
    participant PG as Postgres
    participant K as Kafka

    P->>IG: same event_id again
    BR->>IG: poll
    BR->>PG: INSERT processed_events (same event_id)
    PG-->>BR: conflict, 0 rows (already seen)
    Note over BR: dropped and counted.<br/>Nothing reaches Kafka,<br/>the customer gets one text.
```

If a repeat ever got past the door (say a worker crashed after sending but before
committing), the delivery ledger catches it: a message already marked `delivered` is
never sent again.

## 4. Inside the delivery worker

Per account, one message at a time:

```mermaid
flowchart TD
    A["Next message for this account<br/>(in sequence order)"] --> B{"Ledger says<br/>already delivered?"}
    B -- yes --> SKIP["Skip"]
    B -- no --> T{"Past its TTL?<br/>(e.g. OTP after 5 min)"}
    T -- yes --> EXP["Mark expired<br/>never delivered late"]
    T -- no --> C1{"SMS primary<br/>circuit open?"}
    C1 -- no --> S1["Send via SMS primary"]
    S1 -- ok --> OK["Mark delivered<br/>→ next message"]
    S1 -- "429" --> RA["Wait Retry-After"] --> S1
    S1 -- "error / timeout" --> RT["Backoff + jitter, retry"]
    RT -- "retries left" --> S1
    RT -- "breaker opens" --> C1
    C1 -- yes --> S2["Failover: SMS secondary"]
    S2 -- ok --> OK
    S2 -- fail --> PE["Fallback: push / email"]
    PE -- ok --> OK
    PE -- fail --> DL["Dead letter<br/>Postgres dead_letters + Kafka notifications.dlq<br/>with full attempt history"]
```

## 5. When every provider fails: DLQ, AI suggestion, human approval

```mermaid
sequenceDiagram
    autonumber
    participant W as delivery-worker
    participant PG as Postgres
    actor Op as Operator
    participant UI as Operator console
    participant G as Gemini
    participant T as Temporal

    W->>PG: dead_letters row + attempt history
    W-)W: also publish to notifications.dlq
    Op->>UI: Needs attention → Ask AI
    UI->>PG: read failure history
    UI->>G: prompt with the history (no phone numbers or text)
    G-->>UI: replay / discard / escalate + reason
    UI->>PG: agent_proposals (tokens counted against the daily budget)
    Op->>UI: Approve (replay)
    UI->>PG: replay_requests + ops_audit (who, when, why)
    W->>PG: replay dispatcher picks up the request
    W->>T: start workflow delivery-replay/<event_id>
    Note over T: a second replay of the same event_id is rejected,<br/>and it reuses the original event_id, so no duplicate send
    T->>W: deliver as in section 2
```

The AI never acts on its own. Approving an **escalate** suggestion only records the decision.

## 6. How we test it: Toxiproxy and the Oracle

```mermaid
flowchart LR
    subgraph H["Harness (harness/chaos/run_all.sh)"]
        direction TB
        LG["Load generator<br/>normal · 10× burst · replay"]
        CH["Chaos scripts T0–T8"]
    end

    subgraph SUT["RelayGuard under test"]
        direction LR
        IN["Iggy → bridge → Kafka"] --> DW["delivery-worker ×2"]
        DW --> TP{{"Toxiproxy"}}
        TP --> AD["adapters"]
    end

    OR["Oracle"]

    LG -- "1 register expected events<br/>POST /expected" --> OR
    LG -- "2 send events" --> IN
    CH -- "3 inject fault" --> TP
    CH -- "kill pod / restart" --> DW
    CH -- "fault mode (hang)" --> AD
    AD -- "4 provider calls" --> OR
    CH -- "5 GET /report" --> OR
    OR -- "pass / fail per check" --> CH
```

How Toxiproxy injects a fault: each adapter is reached through a named proxy
(`sms_primary` :21001, `sms_secondary` :21002, `push_email` :21003, see
`infra/toxiproxy/toxiproxy.json`). The worker only knows the proxy addresses
(`services/delivery-worker-go/adapter.go`). A test calls Toxiproxy's admin API
(port 8474) to disable a proxy (the provider is "down") or add a toxic (latency, timeout,
reset). The worker sees a real broken connection, not a mock.

| Test | Fault | How it is injected | What the Oracle must show |
|---|---|---|---|
| T0 | none (baseline, 60 s) | – | every check passes, including p99 ≤ 2 s |
| T1 | SMS primary adapter down for 5 min | the adapter container is stopped | 0 lost after recovery; backlog drains |
| T2 | worker killed mid-send (`kill -9`) | container / pod kill | Temporal resumes from history; 0 dup, 0 lost |
| T3 | replay the last 1,000 events (same `event_id`s) | load generator replay | blocked at the door; 0 dup, 0 lost |
| T4 | message N fails twice, then succeeds | Oracle returns 503 for N twice | N, N+1, N+2 still arrive in order |
| T5 | poison message (provider always refuses) | Oracle failure rule | it lands in the DLQ, the rest still deliver, one audited replay delivers it once, a second replay is refused |
| T6 | primary SMS provider outage (45 s) | Toxiproxy cuts `sms_primary` | failover; 0 lost, 0 dup; reports failover time |
| T7 | 10× burst for 2 min | load generator burst | 0 lost, 0 dup, order kept; known gap: the worker cannot drain it in time (#50) |
| T8 | slow provider | adapter fault mode `timeout` | overflow refused with 429 + Retry-After; the slow provider is isolated (bulkhead) |

Results: [`docs/results/`](results/README.md).

## 7. Tracing with OpenTelemetry

The ingest bridge, delivery workers, adapters and Oracle export OTLP/HTTP to `jaeger:4318` when `OTEL_EXPORTER_OTLP_ENDPOINT` is set
(in k3s it comes from the `relayguard-config` ConfigMap). The trace context travels with the
message, so one trace covers the whole path. (Producer tracing is still open, #7.)

```mermaid
flowchart LR
    A["ingest-bridge<br/>bridge.process"] --> B["delivery-worker<br/>worker.handoff"]
    B --> C["delivery-worker<br/>delivery.attempt sms_primary"]
    C --> D["sms-adapter-primary<br/>POST /send"]
    D --> E["oracle<br/>POST /sms"]
```

After a failover you see a failed `delivery.attempt sms_primary` followed by
`delivery.attempt sms_secondary` in the same trace. The Oracle logs each receipt with its
`trace_id`, so a graded receipt links back to its trace. With the Instana trial, the same
spans go to Instana instead of (or as well as) Jaeger.

## 8. Where it runs: one-node k3s on AWS

```mermaid
flowchart TB
    U(["Browser"]) -- "HTTPS 443" --> TR
    LAP(["Operator laptop"]) -- "SSH 22 (allow-listed IPs)<br/>+ port-forward :3001" --> OPC

    subgraph EC2["EC2 m7i-flex.large · Elastic IP · relayguard.duckdns.org"]
        subgraph K3S["k3s, namespace relayguard"]
            TR["Traefik + Let's Encrypt"]
            TR --> PUB["ops-console ×2<br/>PUBLIC_DEMO=true"]
            TR --> JG["Jaeger /jaeger"]
            OPC["ops-console-operator<br/>(no Ingress, no public URL)"]
            subgraph SS["StatefulSets + PVCs"]
                PG[("Postgres")]
                KF[("Kafka KRaft")]
                IGG[("Iggy")]
                TM[("Temporal")]
            end
            subgraph D["Deployments"]
                BRD["ingest-bridge"]
                DWD["delivery-worker ×2"]
                TPD["toxiproxy"]
                AD["adapters ×3"]
                ORD["oracle"]
                DT["demo-trigger"]
            end
        end
    end
```

Details: [`deploy/k3s/README.md`](../deploy/k3s/README.md).

## 9. Where to see each part working

| Part | Where to look | What it tells you |
|---|---|---|
| Whole pipeline | Public site → **Send test messages** | 3 new messages delivered end to end, 3 repeats blocked at the door |
| Guarantees | Public site, top cards (from the Oracle) | 0 lost, 0 duplicates, 0 out of order; p99 against 2 s |
| Tracing | https://relayguard.duckdns.org/jaeger → service `ingest-bridge` → Find Traces | the path of one message and the time spent at each hop |
| DLQ and AI | Operator console → **Needs attention** → **Ask AI** → **Approve** | failures are parked, the AI suggests, a human decides |
| Kafka | on the server: `kafka-consumer-groups.sh --describe --all-groups` | which worker owns which partition, and the lag |
| Oracle | on the server: port-forward `svc/oracle 8080`, then `curl localhost:8080/report` | the five checks for the current run |
| Toxiproxy | on the server: port-forward `deploy/toxiproxy 8474`, then `curl localhost:8474/proxies` | the three proxies and whether each is enabled |
| Chaos tests | locally: `harness/chaos/run_all.sh` | T0–T8 pass/fail with numbers |
