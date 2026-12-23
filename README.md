# RelayGuard: Reliable Messaging Service with Retry Semantics

**CMPE 273 · Enterprise Distributed Systems · Team Project · GroupProject 8**

RelayGuard delivers bank alerts (fraud alerts, one-time codes, deposit notices) from producer teams in Java, Python and Ruby to the customer's phone with **no loss, no duplicates and per-customer order**, even when workers crash, providers go down or traffic spikes. Every claim is checked by a failure-test harness and an oracle that plays the customer's phone.

## Deliverables

Everything to grade the project, in one place.

| Deliverable | Link |
|---|---|
| 📄 **Final report** (IEEE conference paper, PDF) | [`docs/report/RelayGuard-IEEE-Final-Report.pdf`](docs/report/RelayGuard-IEEE-Final-Report.pdf) |
| 🌐 **Live app** (public, read-only Ops Console) | Retired Dec 23, 2026, after grading: the AWS server is deleted and its IP released. Watch the [recorded demo](https://www.youtube.com/watch?v=THCjTcttdxk) or [run it locally](#run-it-locally) |
| 🔍 **Traces** (Jaeger) | Retired with the live app; shown in the [recorded demo](https://www.youtube.com/watch?v=THCjTcttdxk) |
| 🎥 **Recorded demo** (about 13.5 min) | [Youtube Demo Link](https://www.youtube.com/watch?v=THCjTcttdxk) · [Release page](https://github.com/SJSU-CMPE-273-Project/cmpe-273-project/releases/tag/demo-video-2026-12-14) |
| 🖥️ **Presentation slides** | https://docs.google.com/presentation/d/1fsp5XVNoA3ldmRdogUnLxgPQnJGbp2SZxnHvZQ9DB0o/edit?usp=sharing |
| 📊 **Failure-test results** (T0–T8) | [Failure-test results](#failure-test-results) · [`docs/results/results-tables.md`](docs/results/results-tables.md) |
| 🎬 **Live demo script** | [`docs/demo/run-sheet.md`](docs/demo/run-sheet.md) |
| 💻 **Code and how to run it** | This repository · [Run it locally](#run-it-locally) · [AWS deployment runbook](deploy/k3s/README.md) |

## Status

**Final submission, Dec 14, 2026.** The full pipeline runs end to end: producers → Iggy → ingest bridge → Kafka → Temporal delivery worker → SMS / push / email adapters. It **ran live on one AWS EC2 server with k3s** ([#60][pr60]) from Dec 4 until Dec 23, 2026, when the server was deleted and its IP address released after grading, with a read-only public Ops Console ([#61][pr61]), a private operator console for replay and the Gemini DLQ assistant, and OpenTelemetry traces in Jaeger. **7 of 9 failure tests pass** ([#59][pr59]), and no test produced a duplicate or out-of-order delivery. The two that miss are about speed: end-to-end latency at normal load (T0) and draining a 10× burst in its 2-minute window (T7, [#50][i50]).

## Contents

- [Deliverables](#deliverables) · [Status](#status)
- [At a glance](#at-a-glance)
- 📄 [Final report (IEEE PDF)](docs/report/RelayGuard-IEEE-Final-Report.pdf)
- [Why RelayGuard](#why-relayguard) · [How it compares](#how-it-compares) · [Key terms](#key-terms)
- [Team and contributions](#team-and-contributions)
- [Services](#services)
- [Documents and diagrams](#documents-and-diagrams)
- [Failure-test results](#failure-test-results)
- [Run it locally](#run-it-locally)
- [Tests and CI](#tests-and-ci)
- Project proposal: [Abstract](#abstract) · [Architecture](#proposed-architecture) · [Technology](#proposed-technology)
- Addendum: [Graded requirements checklist](#graded-requirements-checklist) · [Design thinking](#design-thinking-stanford-dschool--ideo) · [Agentic harness](#agentic-harness-dlq-ops-agent) · [Security and OWASP](#security-and-owasp) · [Token economics](#token-economics) · [Deployment](#deployment) · [How we work](#how-we-work)

## At a glance

| | |
|---|---|
| **Course** | CMPE 273 Enterprise Distributed Systems, Fall 2026, San José State University |
| **Team** | GroupProject 8: Y-Nha Nguyen (team lead), Pooja Singh, Katherine Li, Aaron Jiang  |
| **Repository** | https://github.com/SJSU-CMPE-273-Project/cmpe-273-project |
| **Project board** | [RelayGuard Sprint Board](https://github.com/orgs/SJSU-CMPE-273-Project/projects/1): every issue with its lane, sprint and status (Todo, In Progress, Done) |
| **Work tracking** | GitHub [Issues](https://github.com/SJSU-CMPE-273-Project/cmpe-273-project/issues) (one per task, labelled `lane-1` … `lane-4` or `team`) and [Milestones](https://github.com/SJSU-CMPE-273-Project/cmpe-273-project/milestones) (one per sprint). See [How we work](#how-we-work) |
| **Live demo** | **Retired Dec 23, 2026** (AWS server deleted, IP released); see the [recorded demo](https://www.youtube.com/watch?v=THCjTcttdxk). While live, it had a public read-only Ops Console with Jaeger traces, and a private operator console over an SSH tunnel (replay, kill switch, Ask AI, approve). **Local (Docker Compose):** see [Run it locally](#run-it-locally). It ran on one AWS EC2 server with k3s ([#60][pr60]); runbook to redeploy it in [`deploy/k3s/README.md`](deploy/k3s/README.md), demo script in [`docs/demo/run-sheet.md`](docs/demo/run-sheet.md) |
| **Stack** | Apache Iggy, Apache Kafka, Temporal, PostgreSQL, Protobuf; services in Go, Java, Python, Ruby, Node.js and TypeScript/React; Toxiproxy for fault injection; OpenTelemetry + Jaeger for tracing |
| **Final report** | 📄 IEEE conference paper (PDF, 7 pages): [`docs/report/RelayGuard-IEEE-Final-Report.pdf`](docs/report/RelayGuard-IEEE-Final-Report.pdf) |
| **Main claim** | One idempotency key from source event to provider call, plus one durable Temporal workflow per account, gives exactly-once, in-order delivery through crashes, replays and outages |

## Why RelayGuard

**A fraud alert that arrives twice, out of order or not at all costs a bank money and trust.** Most messaging tools promise to *try*. RelayGuard promises that every alert reaches the customer's phone **once, in order, or is accounted for**, and it proves that with an independent judge on every test run.

- **Zero duplicates and zero order violations in every failure test**, including a `kill -9` of the delivery worker mid-send, a re-publish of 1,000 events and a 45-second provider outage ([results](#failure-test-results)).
- **Fails over in 0.44 s** from the primary SMS provider to a second provider, then to push or email, without sending the same alert twice.
- **Never guesses on an unclear send.** If a send timed out, RelayGuard retries the *same* provider with the *same* idempotency key, so the provider absorbs it if the first try got through.
- **Dead letters aren't a dead end.** Failed alerts keep their full history; an AI assistant suggests replay, discard or escalate, a human approves, and replay is exactly once.
- **Polyglot like a real bank:** Java, Python and Ruby producers publish to one Protobuf contract; RelayGuard owns delivery as a shared platform.
- **Deployed live on AWS** (Dec 4–23, 2026), with one trace per message in Jaeger from the ingest bridge to the fake phone.

### How it compares

These products are production services at a scale we don't claim. RelayGuard focuses on the guarantee they usually leave to the customer: **in order for each customer, the effect of exactly once even through retries and failover, and an independent check that proves it.**

| Product | What it does well | What RelayGuard adds |
|---|---|---|
| **Twilio, Vonage, Sinch, Infobip, Plivo** (SMS providers) | Send the message; retry inside their own network | Failover to a *different* provider, then to push or email, without a duplicate text |
| **Courier, Knock, Novu, SuprSend** (notification platforms) | One API for every channel, routing, templates | Strict per-customer order, and a safe answer to "did it send or not?" instead of at-least-once retries |
| **AWS SNS, Firebase Cloud Messaging** | Cheap delivery at huge scale | SNS standard topics deliver at least once with no per-customer order; RelayGuard dedups and orders |
| **Braze, Customer.io, OneSignal** | Marketing and engagement messaging | Built for critical alerts: fraud alerts and OTPs with a time-to-live that is enforced |
| **Svix, Hookdeck** (webhook delivery) | Retries, dead-letter queue, replay | The same reliability ideas applied to SMS, push and email to a person, plus an AI-assisted, human-approved DLQ |
| **Temporal, AWS Step Functions** | Durable workflow engines | These are building blocks, not products: RelayGuard *uses* Temporal for its delivery saga |
| **Netflix RENO, LinkedIn Air Traffic Controller** (in-house) | Notification platforms for one company | Similar goals, published as engineering blogs; RelayGuard is open, testable end to end, and graded by an oracle |

## Key terms

**Identifiers: what each one is for**

| ID | Created by | Used for |
|---|---|---|
| `event_id` (UUID) | Producer | Dedup at the ingest bridge (unique key in Postgres), the provider `Idempotency-Key`, the oracle's duplicate check, and the DLQ replay workflow ID `delivery-replay/<event_id>` |
| `account_id` | Producer | Kafka partition key (one customer's messages share a partition) and the **Temporal workflow ID**: one workflow per account, so its messages go out one at a time |
| `sequence` | Producer (single sequence owner) | Per-customer order. Gaps are allowed; going backwards is not |
| `traceparent` (W3C trace context) | Producer | OpenTelemetry: one trace per message in Jaeger. The producers stamp it; spans start at the ingest bridge ([#7](https://github.com/SJSU-CMPE-273-Project/cmpe-273-project/issues/7) adds producer spans) |
| Iggy and Kafka partition + offset | The brokers | Crash recovery: the bridge resumes from saved offsets; the worker commits a Kafka offset only after Temporal accepts the message |
| `provider_message_id` | Provider (the oracle) | Proof that a retry was absorbed: an idempotent replay returns the same ID |
| Temporal run ID | Temporal | One run of an account's workflow |

**Concepts**

| Term | In RelayGuard |
|---|---|
| **Happy path** | Normal traffic with nothing broken: test **T0 Baseline** (20 events/s for 60 s, no fault). Every other test (T1–T8) injects a fault |
| **Saga** | The per-account Temporal workflow is a saga that recovers *forward*: retry with jitter → circuit breaker → failover (SMS primary → SMS secondary → push or email) → dead-letter queue. There is no rollback step, because an SMS can't be unsent; every step is recorded in the Postgres ledger and audit log instead. Two-phase commit was rejected for the same reason: a provider can't take part in it |
| **Idempotency key** | The `event_id`, sent as the `Idempotency-Key` header. A provider that sees the same key twice delivers once |
| **Effectively exactly once** | Exactly-once over an unreliable network is impossible in theory. RelayGuard gets the *effect*: at-least-once retries plus dedup by `event_id` at the bridge and at the provider |
| **Ambiguous send** | A send that timed out or crashed mid-call, so nobody knows if it went through. RelayGuard pins the retry to the same provider and key instead of failing over |
| **Circuit breaker** | Stops calling a provider that keeps failing, so the workflow fails over quickly instead of waiting on timeouts |
| **Dead-letter queue (DLQ)** | Where a message goes after every channel's retry budget is used up. It keeps the failure history and can be replayed exactly once after a human approves |
| **Consumer group** | The two delivery-worker replicas share one Kafka consumer group: partitions are split between them, and Kafka rebalances if one dies |
| **Oracle (fake phone)** | One Python service that plays **every** provider (SMS primary, SMS secondary, push, email) behind Toxiproxy, and grades each run on no loss, no duplicates, per-account order, latency and no late delivery. It counts only its own receipts, never the worker's word, and never stores phone numbers or message text ([oracle README](harness/oracle/README.md)) |
| **Reconciliation** | (1) After each run the oracle compares the events producers sent with its own receipts plus the expired and dead-lettered rows in Postgres: every event must be delivered, expired or dead-lettered, never missing. (2) Before a DLQ replay, the worker first looks for an existing replay workflow for that event, even a finished one, so a crash or double click can't send twice |
| **Toxiproxy** | A proxy between the adapters and the oracle that injects outages, latency and dropped connections for the failure tests |
| **EC2 `m7i-flex.large`** | The AWS server the live demo ran on (deleted Dec 23, 2026): 2 vCPU, 8 GB RAM, us-east-2 (Ohio), running k3s (lightweight Kubernetes). "Flex" instances are AWS's lower-cost general-purpose type for workloads that don't need full CPU all the time. About $2.40 a day ([Deployment](#deployment)) |

## Team and contributions

Work was split into four lanes, each with its own GitHub label. Shared work (proposal, design thinking, contract, token economics, review slides) was done together.

| Member | Lane | What they own | Highlights | Merged PRs |
|---|---|---|---|---|
| **Y-Nha Nguyen** ([`ynguyen0`](https://github.com/ynguyen0)), team lead | 1 Ingest and producers; 2 Delivery core; 4 DLQ agent | Java, Python and Ruby producers; Iggy → Kafka ingest bridge; Temporal delivery worker; DLQ ops agent | Producers publish `NotificationRequested` to Iggy with per-account sequence numbers; Iggy init and contract bindings ([#45][i45]). Crash-recoverable ingest bridge. Per-account Temporal workflow, retries with jitter, circuit breakers and failover, 429 / `Retry-After` handling, DLQ with failure history and idempotent replay. Gemini DLQ triage with versioned prompts, eval CI, human-approved replay and daily token budgets | [#31][pr31], [#34][pr34], [#35][pr35], [#36][pr36], [#37][pr37], [#51][pr51], [#56][pr56] |
| **Pooja Singh** ([`Psinghvisen`](https://github.com/Psinghvisen)) | 3 Adapters and reliability harness | SMS and push/email adapters; oracle; load generator; chaos scripts T0–T8; results; OpenTelemetry tracing; AWS deploy | Wrote the proposal and the platform scaffold (Compose stack, Protobuf contract, schema). Ruby SMS adapters (primary and secondary) behind Toxiproxy with a bulkhead and 429 back pressure. Node push/email adapter as the last fallback channel. Oracle ("fake phone") that grades every run on loss, duplicates, order, latency and TTL. OpenTelemetry tracing across the adapters and oracle ([#3][pr3]) and the ingest bridge and delivery worker ([#58][pr58], closes [#12][i12]). Load generator, one script per failure test, and a one-command runner. Ran the end-to-end tests and wrote up the results ([#40][pr40], [#53][pr53], [#54][pr54], [#59][pr59]). Review fixes on the agent ([#51][pr51]). Deployed the live demo on AWS: k3s on EC2, HTTPS, public read-only console plus a private operator console ([#60][pr60]); this README ([#57][pr57]) | [#1][pr1], [#2][pr2], [#3][pr3], [#29][pr29], [#32][pr32], [#33][pr33], [#40][pr40], [#52][pr52], [#53][pr53], [#54][pr54], [#57][pr57], [#59][pr59], [#58][pr58], [#60][pr60], [#61][pr61], [#65][pr65] |
| **Katherine Li** ([`kjli03`](https://github.com/kjli03)) | 4 Ops Console and platform | React / Express Ops Console; public demo and landing page; deployment and platform setup | Built the initial Lane 4 Ops Console for live public demo including metrics, account timelines, DLQ history, replay controls, producer guardrails, and public/authorized modes ([#55][pr55]). Built the public landing page, quick-overview section, standalone SVG logo and favicon ([#71][pr71]). Fixed Apple Silicon/PostgreSQL crashes and host-port conflicts ([#21][i21]); prepared k3s/Caddy deployment, Docker image publishing before Pooja's AWS deployment ([#60][pr60], [#65][pr65]). Wrote Ops Console/setup/project-report documentation and live demo segment presentation slides | [#55][pr55], [#60][pr60], [#61][pr61], [#62][pr62], [#65][pr65], [#71][pr71] |
| **Aaron Jiang** ([`ajiaron`](https://github.com/ajiaron)) | 2 Delivery core | Tracing review and verification | Reviewed and tested the delivery-worker and ingest-bridge tracing ([#41][pr41], carried into [#58][pr58]): ran the Go 1.25 tests in Docker and checked in Jaeger that one message is one trace end to end, that retries and provider failover get their own spans, and that alerts are still delivered when Jaeger is down. His review asked to keep the T7 intake fix alongside the tracing and to turn tracing on for the adapters and oracle in Compose, with `--build` in the start command; both are in `main`. Prepared the tracing for the planned IBM Instana backend (the trial was never provisioned, so Jaeger is the backend) | |

Sprint goals and dates are in [How we work](#how-we-work); who owns which folder is in [`docs/OWNERSHIP.md`](docs/OWNERSHIP.md).

## Services

Every service talks through one Protobuf contract ([`contracts/`](contracts/README.md)), so each team publishes or consumes in its own language.

| Service | Language | Role | Lane | README |
|---|---|---|---|---|
| Core banking producer | Java | Deposit events, in order (pending, then confirmed) | 1 | [`services/core-banking-java`](services/core-banking-java/README.md) |
| Fraud engine producer | Python | Fraud-alert events | 1 | [`services/fraud-engine-python`](services/fraud-engine-python/README.md) |
| Auth / OTP producer | Ruby | One-time-code events (5 min TTL) | 1 | [`services/auth-otp-ruby`](services/auth-otp-ruby/README.md) |
| Ingest bridge | Go | Iggy → Kafka, dedup on `event_id`, keyed by `account_id` | 1 | [`services/ingest-bridge-go`](services/ingest-bridge-go/README.md) |
| Delivery worker | Go | One Temporal workflow per account: retries, circuit breaker, failover, DLQ, replay | 2 | [`services/delivery-worker-go`](services/delivery-worker-go/README.md) |
| SMS adapter (primary and secondary) | Ruby | SMS "providers" behind Toxiproxy; bulkhead and 429 back pressure | 3 | [`services/sms-adapter-ruby`](services/sms-adapter-ruby/README.md) |
| Push / email adapter | Node.js | Last fallback channel | 3 | [`services/push-email-adapter-node`](services/push-email-adapter-node/README.md) |
| Ops Console | TypeScript / React | Message timeline, DLQ, replay, agent suggestions | 4 | [`services/ops-console-react`](services/ops-console-react/README.md) |
| Oracle | Python | Fake phone: records every delivery and checks the invariants | 3 | [`harness/oracle`](harness/oracle/README.md) |
| Load generator | Python (plus a Go Iggy ingest probe) | Normal load, 10× burst, replay of past events | 3 | [`harness/load-generator`](harness/load-generator/README.md) |

## Documents and diagrams

| Document | Where |
|---|---|
| **Final report (IEEE conference paper, PDF)** | [`docs/report/RelayGuard-IEEE-Final-Report.pdf`](docs/report/RelayGuard-IEEE-Final-Report.pdf) |
| Architecture diagrams, as built (message path, failover, DLQ + AI, chaos tests, tracing, deploy) | [`docs/architecture.md`](docs/architecture.md) |
| System overview and per-account delivery workflow (diagrams) | [Proposed Architecture](#proposed-architecture) in this README |
| End-to-end guarantee, hop by hop | [How the end-to-end guarantee works](#how-the-end-to-end-guarantee-works-hop-by-hop) |
| Graded requirements checklist (what the professor grades, and where) | [Graded Requirements Checklist](#graded-requirements-checklist) |
| Design thinking: personas, empathy map, HMW, as-is vs. to-be | [Design Thinking](#design-thinking-stanford-dschool--ideo) |
| Message contract (Protobuf, JSON Schema, fixtures, bindings) | [`contracts/README.md`](contracts/README.md) |
| Database schema (dedup keys, delivery log, DLQ, agent tables) | [`infra/postgres/init/`](infra/postgres/init/) |
| Reliability harness: invariants, SLOs, test matrix | [`harness/README.md`](harness/README.md) |
| Failure-test results, one folder per run | [`docs/results/`](docs/results/README.md) |
| DLQ agent prompts and evals | [`agent/prompts/`](agent/prompts/), [`agent/evals/`](agent/evals/) |
| Security, OWASP and token economics | [Security and OWASP](#security-and-owasp), [Token Economics](#token-economics) |
| Local setup and troubleshooting | [`docs/SETUP.md`](docs/SETUP.md) |
| Who owns what | [`docs/OWNERSHIP.md`](docs/OWNERSHIP.md) |
| Lane 3 briefing page (adapters, oracle, harness) | [`docs/relayguard-lane3-briefing.html`](docs/relayguard-lane3-briefing.html) |
| Deployment runbook (AWS EC2 + k3s, operator console, secrets) | [`deploy/k3s/README.md`](deploy/k3s/README.md) ([#60][pr60]) |
| Live demo run sheet (checklist, script, fallbacks, Q&A) | [`docs/demo/run-sheet.md`](docs/demo/run-sheet.md) |

## Failure-test results

Latest run: **Dec 3, 2026 on `main`**, end to end unless marked adapter level. Each test is a script in [`harness/chaos/`](harness/chaos/) that injects a fault and then asks the oracle for a report. The oracle checks five things on every run: no loss, no duplicates, per-account order, latency and no late delivery (TTL). Fault tests are graded on loss, duplicates, order and TTL, and each has its own recovery target; only T0 is also graded on latency (p99 ≤ 2 s).

| Test | Fault injected | Lost / dup / out of order | Recovery | Verdict |
|---|---|---|---|---|
| T0 Baseline | None, 20/s for 60 s | 0 / 0 / 0 | p99 61.9 s end to end, median 2.0 s (target 2 s); 67 ms at adapter level | **FAIL** end to end (latency), PASS adapter level |
| T1 Consumer down | SMS adapter stopped for 5 min | 0 / 0 / 0 | Drained 42.3 s after restart (target ≤ 120 s) | PASS |
| T2 Crash | `kill -9` delivery worker mid-send | 0 / 0 / 0 | All messages accounted for 71 s after restart | PASS |
| T3 Replay | Re-publish the last 1,000 events | 0 / 0 / 0 | 1,000 provider calls for 2,000 sends: every replay skipped | PASS |
| T4 Ordering | Message N fails twice | 0 / 0 / 0 | Delivered 1, 2, 3 in order | PASS |
| T5 Poison message | Provider always rejects one message | 0 / 0 / 0 | Lands in DLQ; replay after the fix delivers exactly once; second replay refused | PASS |
| T6 Provider outage | Primary SMS provider down for 45 s | 0 / 0 / 0 | Failover in 0.44 s; p99 3.4 s during the outage (target ≤ 30 s) | PASS |
| T7 Burst | 10× rate (200/s) for 2 min | 21,706 not delivered in the window / 0 / 0 | Did not drain in the window: the ingest bridge forwards about 30/s and delivery runs about 10/s ([#50][i50]); adapter level drains with 0 lost | **FAIL** end to end (loss), PASS adapter level |
| T8 Slow provider | Provider hangs 5 s, bulkhead of 8 | n/a | Overflow gets 429 in 0.17 s; `/health` stays up | PASS (adapter level) |

**Across every run: 0 duplicate deliveries and 0 order violations**, including the crash, replay, outage and overload tests. The open problem is throughput on the Iggy → Kafka → Temporal path: under the T7 burst the ingest bridge tops out near 30 events/s and delivery on the dev Temporal server near 10/s, which also shows up as T0's long latency tail. Full tables, run-by-run numbers and links to each oracle report: [`docs/results/results-tables.md`](docs/results/results-tables.md) ([#53][pr53], [#59][pr59]).

## Run it locally

Needs Docker with Compose v2 and about 6 GB of free RAM. Full details and common problems: [`docs/SETUP.md`](docs/SETUP.md).

```bash
make up                 # start the platform (docker compose up -d)
make ps                 # all services running or healthy
make topics             # lists the notifications.* Kafka topics
```

| UI | URL |
|---|---|
| Ops Console (operator actions allowed from this machine, no token needed) | http://localhost:18084 |
| Oracle report, the five checks (harness profile: started by the failure tests, or `docker compose --profile harness up -d oracle`) | http://localhost:18080/report?format=text |
| Temporal (namespace `relayguard`) | http://localhost:8233 |
| Jaeger tracing (after `make up-obs`) | http://localhost:16686 |
| Toxiproxy API | http://localhost:8474/proxies |
| Iggy HTTP API | http://localhost:3000 |

Deployed vs local: the AWS deployment (public site, `/jaeger` and the operator console) was retired on Dec 23, 2026; the table above is your own Docker Compose stack.

Run the failure tests (results land in `docs/results/<timestamp>/` with a `summary.md`):

```bash
harness/chaos/run_all.sh                  # T0–T8
harness/chaos/run_all.sh t3 t7            # only some tests
TARGET=adapter harness/chaos/run_all.sh   # adapter-level T0, T3, T7 (no worker needed)
```

`make down` stops everything and keeps data; `make reset` wipes all volumes.

## Tests and CI

| What | Command |
|---|---|
| Contract bindings across languages | `make contracts-test` |
| Delivery worker (Go) | `go test -race ./services/delivery-worker-go/...` |
| Ops Console (unit tests and build) | `cd services/ops-console-react && npm ci && npm test && npm run build` |
| Oracle and load generator (pytest) | `cd harness/oracle && pytest`, `cd harness/load-generator && pytest` |
| DLQ agent prompt evals (live Gemini, needs `GEMINI_API_KEY`) | `node agent/evals/run.js` |

**Continuous integration** ([`.github/workflows/agent-evals.yml`](.github/workflows/agent-evals.yml)) runs on changes to the agent, Ops Console, delivery worker or schema:

| Job | What it runs |
|---|---|
| `harness` | PostgreSQL 16 service; Ops Console `npm ci`, `npm test`, `npm run build`; `go test -race` on the delivery worker |
| `live-prompts` | Live prompt evals against Gemini with the active `dlq-v2` prompt (pushes and manual runs only, because fork PRs can't read secrets); uploads the eval report |

---

*The original project proposal (submitted Oct 13, 2026) follows, then the November addendum covering the remaining graded requirements.*

[pr1]: https://github.com/SJSU-CMPE-273-Project/cmpe-273-project/pull/1
[pr2]: https://github.com/SJSU-CMPE-273-Project/cmpe-273-project/pull/2
[pr3]: https://github.com/SJSU-CMPE-273-Project/cmpe-273-project/pull/3
[pr29]: https://github.com/SJSU-CMPE-273-Project/cmpe-273-project/pull/29
[pr31]: https://github.com/SJSU-CMPE-273-Project/cmpe-273-project/pull/31
[pr32]: https://github.com/SJSU-CMPE-273-Project/cmpe-273-project/pull/32
[pr33]: https://github.com/SJSU-CMPE-273-Project/cmpe-273-project/pull/33
[pr34]: https://github.com/SJSU-CMPE-273-Project/cmpe-273-project/pull/34
[pr35]: https://github.com/SJSU-CMPE-273-Project/cmpe-273-project/pull/35
[pr36]: https://github.com/SJSU-CMPE-273-Project/cmpe-273-project/pull/36
[pr37]: https://github.com/SJSU-CMPE-273-Project/cmpe-273-project/pull/37
[pr40]: https://github.com/SJSU-CMPE-273-Project/cmpe-273-project/pull/40
[pr51]: https://github.com/SJSU-CMPE-273-Project/cmpe-273-project/pull/51
[pr53]: https://github.com/SJSU-CMPE-273-Project/cmpe-273-project/pull/53
[pr59]: https://github.com/SJSU-CMPE-273-Project/cmpe-273-project/pull/59
[pr54]: https://github.com/SJSU-CMPE-273-Project/cmpe-273-project/pull/54
[pr55]: https://github.com/SJSU-CMPE-273-Project/cmpe-273-project/pull/55
[pr56]: https://github.com/SJSU-CMPE-273-Project/cmpe-273-project/pull/56
[pr52]: https://github.com/SJSU-CMPE-273-Project/cmpe-273-project/pull/52
[pr41]: https://github.com/SJSU-CMPE-273-Project/cmpe-273-project/pull/41
[pr58]: https://github.com/SJSU-CMPE-273-Project/cmpe-273-project/pull/58
[pr65]: https://github.com/SJSU-CMPE-273-Project/cmpe-273-project/pull/65
[pr57]: https://github.com/SJSU-CMPE-273-Project/cmpe-273-project/pull/57
[pr60]: https://github.com/SJSU-CMPE-273-Project/cmpe-273-project/pull/60
[pr61]: https://github.com/SJSU-CMPE-273-Project/cmpe-273-project/pull/61
[pr62]: https://github.com/SJSU-CMPE-273-Project/cmpe-273-project/pull/62
[pr71]: https://github.com/SJSU-CMPE-273-Project/cmpe-273-project/pull/71
[i12]: https://github.com/SJSU-CMPE-273-Project/cmpe-273-project/issues/12
[i18]: https://github.com/SJSU-CMPE-273-Project/cmpe-273-project/issues/18
[i20]: https://github.com/SJSU-CMPE-273-Project/cmpe-273-project/issues/20
[i21]: https://github.com/SJSU-CMPE-273-Project/cmpe-273-project/issues/21
[i26]: https://github.com/SJSU-CMPE-273-Project/cmpe-273-project/issues/26
[i45]: https://github.com/SJSU-CMPE-273-Project/cmpe-273-project/issues/45
[i50]: https://github.com/SJSU-CMPE-273-Project/cmpe-273-project/issues/50
[i24]: https://github.com/SJSU-CMPE-273-Project/cmpe-273-project/issues/24
[i27]: https://github.com/SJSU-CMPE-273-Project/cmpe-273-project/issues/27

---

## Title

**RelayGuard: An End-to-End Reliable, Ordered, Exactly-Once Alert Delivery Service for Polyglot Enterprise Systems**

---

## Abstract

Banks send customers time-critical messages: fraud alerts, deposit confirmations, one-time passcodes, low-balance warnings. Delivery crosses many systems owned by different teams in different languages. The core ledger emits an event, a fraud engine scores it, a notification service formats it, and an SMS provider delivers it. Any of these can fail. A provider can go down, a consumer can crash mid-send, or a cellular network can drop for minutes.

Naive retry makes things worse. Retries can send the same fraud alert three times, deliver "deposit confirmed" before "deposit pending," or quietly give up and drop the message. Customers then either ignore duplicate alerts or never see the one that mattered.

Existing tools each guarantee one hop. Kafka keeps the event durable, a worker retries a call, and an SMS provider retries to the handset. **RelayGuard guarantees the whole path, from transaction event to the customer's phone**, under crashes, retries, bursts and downstream outages. We prove it with measured failure tests.

RelayGuard provides:

- **Retries with backoff:** exponential backoff with jitter, a per-provider circuit breaker, and failover to a secondary provider or channel (SMS, then push, then email).
- **Dead-letter handling:** messages that never succeed go to a dead-letter queue with full failure history and can be replayed by an operator.
- **De-duplication:** one idempotency key from the source event to the provider call, so retries never deliver twice.
- **Per-customer ordering:** a customer's messages are delivered in the order the events occurred, while different customers proceed in parallel.
- **Crash-proof delivery:** each customer's delivery runs as a durable Temporal workflow that resumes exactly where it stopped after any crash.

### User Story

> **As a** mobile banking customer,
> **I want** my instant SMS fraud alerts and deposit confirmation notifications to be delivered reliably and in the exact order they occurred,
> **so that** even if the cellular network or SMS provider has an outage, the system automatically retries delivery without dropping my messages or spamming me with duplicate alerts when the network comes back online.

**Acceptance criteria**
1. No message is lost when the SMS provider, a consumer service or a broker is down. Messages are retried and delivered after recovery.
2. No customer receives the same alert twice, even when the same event is retried or replayed.
3. A customer's messages arrive in event order. A failing message for customer A does not block customer B.
4. After the maximum number of retries, a message goes to the dead-letter queue with its failure history, and an operator can replay it once.
5. Killing any service mid-delivery does not lose or repeat a send.
6. Every guarantee above is demonstrated by an automated failure test with measured results.

### What is novel

| Typical retry/queue project | RelayGuard |
|---|---|
| "We use Kafka, so it's reliable" | Guarantee defined **end to end** (event → phone) and proven per hop |
| Retries that can duplicate | One idempotency key carried from source event to provider call |
| Global ordering or none | **Per-customer ordering** with parallelism across customers (Temporal entity workflow per account) |
| Retry loop inside one process | Retries, timers and failover in a **durable workflow** that survives crashes |
| DLQ as a dead end | DLQ with failure history and **safe, idempotent replay** |
| Single-language app | **Polyglot producers and consumers** (Java, Python, Go, Ruby, TypeScript) through one contract, like a real bank |
| Demo shows the happy path | **Measured failure tests**: loss rate, duplicate rate, ordering violations, p99 latency under fault |

---

## Business Value

- **Customer trust and fraud loss.** A fraud alert that arrives late or gets lost means money is gone before the customer can react. Reliable, fast delivery directly reduces fraud losses.
- **No alert fatigue.** Duplicate or out-of-order alerts train customers to ignore them. Exactly-once, ordered delivery keeps alerts meaningful.
- **Lower cost.** SMS is billed per message. Deduplication stops paying for duplicate sends during retry storms.
- **Compliance and auditability.** Banks must show which notifications were sent and when. RelayGuard keeps a full delivery audit trail in Postgres, and dead-lettered messages are visible, not silently dropped.
- **Fits a real enterprise.** Each team keeps its own language and service. They publish to one contract, and RelayGuard owns delivery guarantees as a shared platform.
- **Reusable.** The same service applies to OTP codes, order updates, healthcare reminders and IoT alerts (for example, cold-chain temperature alerts).

---

## Proposed Architecture

### System overview

As built, and as deployed on AWS until Dec 23, 2026. Step-by-step diagrams (one message's path, duplicate blocking, failover, DLQ and AI approval, chaos tests, tracing, k3s deploy): [`docs/architecture.md`](docs/architecture.md).

```mermaid
flowchart TB
    subgraph L1["① Producers: different teams, different languages"]
        direction LR
        CB["Core Banking<br/>(Java)"]
        FR["Fraud Engine<br/>(Python)"]
        AU["Auth / OTP<br/>(Ruby)"]
    end

    subgraph L2["② Ingest"]
        direction LR
        IG[("Apache Iggy<br/>relayguard/requests · persisted")]
        BR["Ingest Bridge (Go)<br/>dedup on event_id · kill switch"]
        IG --> BR
    end

    subgraph L3["③ Event backbone"]
        direction LR
        K1[("Kafka<br/>notifications.requested<br/>key = account_id")]
        DLQ[("Kafka<br/>notifications.dlq")]
    end

    subgraph L4["④ Durable delivery"]
        direction LR
        TS[["Temporal Server"]]
        DW["Delivery Worker ×2 (Go)<br/>1 workflow per account"]
        TS <--> DW
    end

    TP{{"Toxiproxy<br/>fault injection"}}

    subgraph L5["⑤ Channel adapters"]
        direction LR
        SMS1["SMS primary<br/>(Ruby)"]
        SMS2["SMS secondary<br/>(Ruby)"]
        PUSH["Push / Email<br/>(Node.js)"]
    end

    OR["Oracle (Python)<br/>plays the provider · grades every run"]

    L1 --> IG
    BR --> K1
    K1 --> DW
    DW --> TP --> L5 --> OR
    DW -. "all channels failed" .-> DLQ

    subgraph SIDE["Shared platform"]
        direction TB
        DB[("PostgreSQL<br/>dedup keys · delivery ledger · dead letters · audit")]
        UI["Ops Console (React)<br/>public read-only + private operator"]
        AG["DLQ agent (Gemini)<br/>suggests · human approves"]
        OT["OpenTelemetry → Jaeger"]
    end

    BR --- DB
    DW --- DB
    UI --- DB
    UI -.- AG
    UI -. "approved replay, same event_id" .-> TS
```

### Delivery workflow (per account)

```mermaid
flowchart LR
    A["Next message<br/>in account order"] --> B{"Already sent?<br/>(idempotency key)"}
    B -- yes --> Z["Skip"]
    B -- no --> C["Send via<br/>primary SMS"]
    C -- ok --> D["Record delivered<br/>→ next message"]
    C -- fail --> E["Backoff + jitter<br/>retry"]
    E -- "circuit open" --> F["Failover:<br/>secondary SMS"]
    F -- fail --> G["Fallback:<br/>push / email"]
    G -- fail --> H["Dead-letter queue<br/>+ attempt history"]
    E --> C
    F -- ok --> D
    G -- ok --> D
```

### Reliability harness

The harness is part of the product, not an afterthought. It has three parts:

- **Load generator:** replays realistic banking traffic (deposits, fraud alerts, OTPs) at normal and burst rates.
- **Chaos injector (Toxiproxy + scripts):** kills services, partitions the network, adds latency and takes SMS providers down on a schedule.
- **Invariant checker (the "oracle"):** a fake phone that records every message it receives and checks the guarantees automatically:
  - **No loss:** every event sent was delivered or is in the DLQ.
  - **No duplicates:** each idempotency key was delivered at most once.
  - **Order:** per account, sequence numbers arrive increasing.
  - **Latency:** p99 stays under the target.

  Each test run ends with a pass/fail report plus numbers. This is what we show at the failure-testing review.

### Guardrails

Retries make delivery reliable, but they can also cause harm. These guardrails prevent that:

| Guardrail | What it prevents |
|---|---|
| **Priority lanes:** fraud alerts and OTPs ahead of everything else | A burst of low-priority messages delaying a fraud alert |
| **Message TTL:** an OTP expires after 5 min and is not delivered late | A stale code or outdated alert reaching the customer after it is useless |
| **Per-customer rate limit:** max N messages per minute | Spamming a customer during a retry storm or a buggy producer |
| **Retry budget:** cap on total retries per provider | Retry storms overwhelming a provider that is already struggling |
| **Circuit breaker:** stop calling a failing provider, then probe | Wasted retries and cascading failures |
| **Schema validation at ingest:** malformed events rejected up front | Poison messages clogging the pipeline |
| **PII masking in logs and traces** | Account numbers and phone numbers leaking into observability tools |
| **Kill switch per producer** (Ops Console) | One misbehaving team flooding customers |

Every guardrail has a matching failure test, for example "producer sends 500 alerts for one customer in 10 seconds, so the rate limit holds."

### How the end-to-end guarantee works, hop by hop

| Hop | Failure it must survive | Mechanism |
|---|---|---|
| Producer → Iggy | Producer retry, network blip | Producer-assigned `event_id` and per-account sequence number; at-least-once publish |
| Iggy → Kafka | Bridge crash, re-sends | Dedup on `event_id` (Postgres unique key); Kafka idempotent producer; key = `account_id` for ordering |
| Kafka → Delivery | Worker crash mid-send | Temporal workflow per account; `workflow_id = account_id`; message ID as activity idempotency key |
| Ordering | Message N fails while N+1 is ready | Account workflow delivers strictly in sequence; other accounts are unaffected |
| Delivery → Provider | Provider outage, timeouts | Exponential backoff with jitter, circuit breaker, failover to secondary provider, then push/email |
| Retries exhausted | Message can never succeed | Moved to DLQ with full attempt history; replay from Ops Console reuses the same idempotency key |
| Bursts | 10× event spike (fraud wave) | Iggy buffering, Kafka partitioning, Temporal task-queue rate limits per provider |

### Failure-testing plan (for the Nov 30 review)

| Test | Injected fault | Pass condition (measured) |
|---|---|---|
| T1 Consumer down | Stop SMS adapter for 5 min | Retries queued with backoff; all messages delivered after recovery; 0 lost |
| T2 Crash | `kill -9` delivery worker mid-send | Delivery resumes; 0 duplicates; 0 lost |
| T3 Replay | Re-publish the last 1,000 events | 0 duplicate sends |
| T4 Ordering | Fail message N for one account, then recover | N, N+1, N+2 arrive in order; other accounts unaffected |
| T5 Poison message | Message the provider always rejects | Lands in DLQ after max retries; replay delivers exactly once after fix |
| T6 Provider outage | Primary SMS provider down | Circuit opens; failover to secondary; report failover time |
| T7 Burst | 10× event rate for 2 min | No loss; report peak lag and recovery time |

Reported metrics: end-to-end latency (p50/p99, event → provider ack), loss rate, duplicate rate, ordering violations, recovery time.

---

## Proposed Technology

| Layer | Technology | Why |
|---|---|---|
| Ingest streaming | **Apache Iggy** | Lightweight, low-latency persistent streams for high-rate producer ingest |
| Event backbone | **Apache Kafka** | Durable, partitioned, ordered log shared across services |
| Durable workflows | **Temporal** | Crash-proof retries, timers, backoff, failover and per-account ordering |
| Database | **PostgreSQL on AWS RDS** | Idempotency keys, delivery log, DLQ metadata, audit trail |
| Ingest bridge, delivery worker | **Go** | Strong concurrency; official Iggy and Temporal Go SDKs |
| Core banking producer | **Java (Spring Boot)** | Typical bank core-system language |
| Fraud engine producer | **Python** | Scoring and data logic |
| Auth/OTP producer, SMS adapters | **Ruby** | Shows independent team ownership and cross-language contracts |
| Push/email adapter, Ops Console | **Node.js, TypeScript/React** | Delivery timeline, DLQ view and replay |
| Contracts | **Protobuf / JSON Schema** | One message contract across all languages |
| Observability | **OpenTelemetry, Prometheus, Grafana** | Trace one message across every service and language |
| Deployment | **Docker Compose** (local), **AWS** (demo) | Reproducible dev environment and live demo |
| Chaos testing | Custom harness plus **Toxiproxy** | Scripted crashes, partitions, latency and provider outages |

### Course module mapping

| Module | Where it shows up |
|---|---|
| 2 Communication | Polyglot services over Iggy/Kafka with Protobuf contracts |
| 3 Time & Ordering | Per-account sequence numbers and ordered delivery |
| 4 Replication & Consistency | Kafka replication; Postgres as the source of truth for dedup |
| 5 Distributed Transactions | Idempotency keys; Temporal saga for retry → failover → DLQ |
| 6 Fault Tolerance | Backoff, circuit breakers, failover, DLQ, chaos tests |
| 8 Event-Driven Systems | The entire pipeline |
| 9 Cloud-Native | Containerized services deployed on AWS |
| 10 Observability | OpenTelemetry tracing end to end |

---

## Addendum (updated November 2026)

This section adds the parts of the project that the course grades but the original proposal did not cover: design thinking, the agentic harness, security and OWASP, token economics, deployment, and how the team works. The original proposal above is unchanged.

### Graded Requirements Checklist

What the professor grades, and where each item is covered in this project:

| # | Requirement | How RelayGuard covers it | Section |
|---|---|---|---|
| 1 | Stanford d.school / IDEO design thinking: personas, empathy map, as-is vs. to-be | Four proxy personas (Maya, Jordan, Sam, Linda), Maya's empathy map, HMW questions, as-is vs. to-be, persona → feature → test traceability | [Design Thinking](#design-thinking-stanford-dschool--ideo) |
| 2 | Middleware | Apache Iggy (ingest), Kafka (event log), Temporal (durable workflows), one Protobuf contract | [Middleware](#middleware) |
| 3 | Agentic harness + prompts | DLQ ops agent: read-only tools, versioned prompts, human approval, guardrails | [Agentic Harness](#agentic-harness-dlq-ops-agent) |
| 4 | OWASP | OWASP Top 10 mapped to our controls, plus OWASP LLM risks for the agent | [Security and OWASP](#security-and-owasp) |
| 5 | Token economics | Tokens and cost per DLQ item, daily budget, cost-saving strategies | [Token Economics](#token-economics) |
| 6 | PostgreSQL | Idempotency keys, delivery audit log, DLQ metadata | [Proposed Technology](#proposed-technology) |
| 7 | Live one-node deploy, publicly accessible | Met: ran publicly at `relayguard.duckdns.org` on one AWS EC2 server with k3s, Dec 4–23, 2026 (now retired); see the [recorded demo](https://www.youtube.com/watch?v=THCjTcttdxk) | [Deployment](#deployment) |
| 8 | Failure demo: consumer down → retries + DLQ → recovery | Tests T1 (consumer down) and T5 (poison message → DLQ → replay) | [Failure-testing plan](#failure-testing-plan-for-the-nov-30-review) |

### Design Thinking (Stanford d.school / IDEO)

We followed the five d.school stages before writing code.

> **Note:** we used **proxy personas** built from public banking-alert complaints and our own experience, not live interviews. The assumptions we still need to validate are listed at the end of this section.

#### 1. Empathize: who did we build this for?

| Persona | Role | Core pain |
|---|---|---|
| **Maya** (primary user) | Mobile banking customer | A late, duplicate or missing fraud alert costs her money or trust |
| Jordan | On-call platform engineer | Can't tell a lost message from a delayed one; afraid replay will double-send |
| Sam | Fraud-engine developer (Python) | Every team rewrites retry and dedup logic in its own language |
| Linda | Compliance analyst | No audit trail proving a customer was notified in time |

**Empathy map: Maya**

| Says | Thinks |
|---|---|
| "Why did I get the same fraud text three times?" · "The code expired before it arrived." | No text means nothing happened. Repeated alerts are probably spam. |
| **Does** | **Feels** |
| Replies YES/NO to fraud alerts. Starts ignoring alerts after repeats. Calls the bank when a code never comes. | Anxious when an alert is late, annoyed when it repeats, betrayed when it never comes. |

- **Pain:** a missing or late fraud alert means the money is gone before she can react.
- **Gain:** one alert per event, in order, fast enough to act on.

All four personas feel the same failure differently: the customer loses money or trust, the engineer loses sleep, the developer loses time, and the auditor loses proof.

#### 2. Define: problem statement and "How might we"

**Problem:** a bank alert crosses many teams, languages and providers, and no one guarantees the whole path. Customers get alerts late, twice, out of order or never, and no one can prove which.

- HMW deliver every alert exactly once and in order, even when a provider fails?
- HMW drop a stale one-time code instead of delivering it late?
- HMW let an engineer see and safely replay any failed message?
- HMW let producer teams publish once and stop writing their own retries?

#### 3. Ideate

We brainstormed options for each HMW question and ranked them on an impact/effort 2×2. Chosen: idempotency keys, per-account ordered workflows, a DLQ with safe replay, and the guardrails listed above.

#### 4. Prototype

- Ops Console mockup: message timeline, DLQ, replay, kill switch, agent suggestions
- Platform scaffold: Docker Compose stack, Protobuf contract, database schema

#### 5. Test

Failure tests T1–T7, checked automatically by the oracle. Each test maps back to a persona need (traceability table below).

#### As-is vs. to-be

| As-is | To-be (RelayGuard) |
|---|---|
| Each team writes its own retry logic | One shared contract; the platform owns delivery |
| Duplicates during retry storms | Exactly-once delivery through idempotency keys |
| Lost messages leave no trace | Every message is delivered or in the DLQ, with full history |
| Engineers grep five services to trace one message | One timeline per message in the Ops Console |
| Stale codes still get delivered | Expired messages are dropped by the TTL guardrail |

#### Persona → feature → test

| Need | Feature | Proven by |
|---|---|---|
| Maya: one alert, in order | Idempotency key + per-account workflow | T2, T3, T4 |
| Maya: no stale codes | Message TTL guardrail | T5 |
| Jordan: safe recovery | DLQ + idempotent replay | T1, T5, T6 |
| Sam: publish once | Shared Protobuf contract | Five-language demo |
| Linda: proof of delivery | Postgres audit log | Ops Console timeline |

#### Assumptions to validate

- [ ] Customers prefer a late alert over a duplicate (except OTPs, which are useless late)
- [ ] On-call engineers will trust automated replay if they can see it is idempotent
- [ ] Producer teams will accept one shared Protobuf contract
- [ ] Auditors need attempt-level history, not just the final state

### Middleware

RelayGuard is a message-oriented middleware layer between producer teams and delivery channels:

| Middleware role | Component |
|---|---|
| Ingest buffer for high-rate producers | Apache Iggy |
| Durable, partitioned event log | Apache Kafka |
| Durable workflow orchestration (retries, timers, saga) | Temporal |
| Shared message contract | Protobuf |

### Agentic Harness: DLQ Ops Agent

An LLM-based agent helps the on-call engineer (Jordan) triage the dead-letter queue. It **suggests**; a human **approves**; the platform **enforces**.

```mermaid
flowchart LR
    DLQ[("DLQ items +<br/>attempt history")] --> AG["Ops agent<br/>(LLM + tools)"]
    AG --> P["Proposal:<br/>replay / discard / escalate"]
    P --> H{"Human approves<br/>in Ops Console?"}
    H -- yes --> G["Guardrails check<br/>(TTL, rate limit, replay cap)"]
    G --> R["Idempotent replay<br/>(same event_id)"]
    H -- no --> X["Logged, no action"]
```

- **Read-only context:** the console reads one open DLQ item's metadata and up to 20 recent attempts in a single snapshot. The model receives a masked summary and returns a proposal. The console saves it for review.
- **Prompts:** system and task prompts are stored in `agent/prompts/` and versioned with the code. Each proposal records the prompt version that produced it.
- **Guardrails on the agent:** max replays per run, no replay of expired messages, rate limits still apply, PII masked before anything reaches the model, and every proposal requires human approval.
- **Human-approved replay:** approval and replay queueing commit together. The delivery worker consumes only approved requests and calls Issue B's existing replay workflow. Stable workflow IDs and database row locks make retries after crashes safe; the console shows dispatch status separately from delivery outcome.
- **Evaluation:** a fixed set of DLQ scenarios (expired OTP, poison message, provider outage) with expected actions, run on every prompt change.

### Security and OWASP

| OWASP Top 10 (2021) risk | Where it applies | Control in RelayGuard |
|---|---|---|
| A01 Broken Access Control | Ops Console replay and kill switch | Role-based access; replay and kill switch limited to operators |
| A02 Cryptographic Failures | Service-to-service traffic, PII at rest | TLS in transit; phone and account numbers masked in logs |
| A03 Injection | Event payloads, Ops Console search | Schema validation at ingest; parameterized SQL only |
| A04 Insecure Design | Retry storms, duplicate sends | Idempotency keys, retry budget, rate limits, circuit breaker |
| A05 Security Misconfiguration | Public demo deployment | Only the Ops Console is exposed; Kafka, Postgres and Temporal stay private |
| A07 Identification and Authentication Failures | Producers publishing events | Signed service tokens per producer; kill switch per producer |
| A09 Security Logging and Monitoring Failures | Audit trail | Full delivery and attempt log in Postgres; OpenTelemetry traces |

**LLM-specific risks** ([OWASP Top 10 for LLM Applications 2026](https://genai.owasp.org/top-10-for-llm-applications-2026/))

| Risk | Control |
|---|---|
| LLM01 Prompt injection | Message bodies are excluded. Reason, provider, and error code use closed vocabularies. The console checks the recommended action against the masked snapshot. |
| LLM02 Sensitive information disclosure | The model receives only allowlisted triage fields. |
| LLM03 Excessive agency | Fixed read-only context queries and zero model-callable tools. An operator approves replay through a separate endpoint that enforces expiry and the replay cap. |
| LLM06 Unbounded consumption | Bounded context and output, a request timeout, and atomic UTC daily budget reservations. |
| LLM10 Improper output handling | The console validates the response schema and renders model rationale as text. |

### Token Economics

The ops agent is the only part of RelayGuard that uses an LLM, so token cost scales with DLQ volume, not with total message volume.

The [passing live Gemini run](agent/evals/results/dlq-v2-gemini-2026-11-27.json)
on November 27 used the active `dlq-v2` prompt with `gemini-3.5-flash-lite`.
All four fixed eval cases passed with model responses. These are actual
provider-reported token counts; the $0 cost uses configured free-tier rates.
The [v1 baseline](agent/evals/results/dlq-v1-gemini-2026-11-27.json) passed 3/4;
v2 made expiry precedence explicit to correct that failure.

| Item | Live v2 run measurement |
|---|---|
| Input / output tokens across four items | 2,120 / 112 |
| Average tokens per DLQ item (input + output) | 558 (530 input + 28 output) |
| Cost per 1,000 items at configured free-tier rates | $0 |
| Items evaluated / passing | 4 / 4 |
| Estimated cost of this run | $0; actual billing depends on the Google project tier |
| Default daily token budget | 100,000 tokens |

The console shows the estimated cost of each evaluation and the sum of recorded
evaluations for each DLQ item. The daily UTC budget includes reserved tokens.
Set `AGENT_DAILY_USD_BUDGET` to also cap estimated daily spend at the configured
token prices. If either cap cannot fit a request, the console uses rules-based triage.

The reproducible [offline baseline](agent/evals/economics-baseline.json) records
zero external calls, zero measured tokens and $0 spending; its reservation bounds
are projections, distinct from the live measurements above. Production daily DLQ
volume has not been measured.

The default provider is Gemini (`gemini-3.5-flash-lite`), with $0 input/output
accounting rates for the [Google free tier](https://ai.google.dev/gemini-api/docs/pricing).
Quotas and model availability depend on the Google project. Configure actual rates
if billing is enabled; setting a rate to zero here does not disable provider billing.
Free-tier content may be used to improve Google products; raw bodies and PII remain excluded.
OpenAI is still selectable with `AGENT_PROVIDER=openai` (default `gpt-4.1-mini`,
$0.40 input/$1.60 output per million tokens).
Cost is `(input_tokens × input_rate + output_tokens × output_rate) / 1,000,000`.
Costs exclude taxes, hosting and non-agent traffic.
Generate the baseline with `node agent/evals/economics.js`. Run real prompt evals
with `GEMINI_API_KEY` configured and
`AGENT_EVAL_REPORT=agent/evals/live-results.json node agent/evals/run.js`.
The live command writes provider-reported counts and costs and fails on any
fallback or wrong action. Replace projections with that report after a live run.
The console shows today's UTC token counts, estimated cost and reserved budget.

Implemented controls: at most 20 allowlisted attempts, no raw bodies or identifiers,
1,024 Gemini output tokens per request (including reasoning), a 15-second timeout, no automatic model retries,
and atomic daily budget reservation in PostgreSQL. Unknown usage after an outage
retains the reservation and shows an upper-bound cost; no-key calls cost zero.
Budget exhaustion uses the existing deterministic policy and still requires human
approval. Caching and batching are future optimizations.

### Deployment

- **Status:** retired on Dec 23, 2026, after grading. The EC2 instance is deleted and its Elastic IP released, so `relayguard.duckdns.org` no longer works. The points below describe the deployment as it ran.
- **Live demo:** `relayguard.duckdns.org` on one AWS EC2 server (`m7i-flex.large`, 2 vCPU, 8 GB, Ubuntu 24.04, us-east-2) running k3s. Elastic IP with DuckDNS for the name; Traefik with a Let's Encrypt certificate for HTTPS. Only ports 22 (allow-listed IPs), 80 and 443 are open ([#60][pr60]).
- **What is public:** the Ops Console and the Jaeger UI (`/jaeger`). Kafka, Iggy, Postgres, Temporal, the adapters and the oracle stay inside the cluster.
- **Public console:** no login; `PUBLIC_DEMO=true` makes it read-only (replay, producer controls and agent approval return 403). The only write is the bounded "Send test messages" button: 3 events, then a 30-second cooldown.
- **Operator console:** a second, private copy of the console with operator actions on (replay, kill switch, Ask the AI assistant, approve). It is not in the Ingress; operators reach it over SSH and sign in with the operator token.
- **Worker load sharing:** two delivery-worker replicas share one Kafka consumer group, so partitions are split between them and rebalance if one dies; two Ops Console replicas sit behind one Service. PodDisruptionBudgets keep at least one of each up.
- **Fallback:** the same stack runs locally with Docker Compose ([Run it locally](#run-it-locally)).
- **Steps, secrets and the operator console:** [the k3s deployment runbook](deploy/k3s/README.md). Live demo script: [`docs/demo/run-sheet.md`](docs/demo/run-sheet.md).
- **Cost:** about $2.40 a day (instance, Elastic IP, disk) from AWS credits; stop the instance when it is not needed.

### Course Module Mapping (additions)

| Module | Where it shows up |
|---|---|
| 11 Security | OWASP controls, service tokens, TLS, PII masking |
| 12 Agentic Systems | DLQ ops agent, versioned prompts, human-in-the-loop, token budget |

### How We Work

- **Process:** design thinking first, then work tracked on **GitHub** in this repo (not Jira): one issue per task, and one **milestone per sprint**
- **Lanes** (each lane has a `lane-N` label; shared work uses `team`):
  1. Ingest and producers: Y-Nha
  2. Delivery core: Aaron
  3. Adapters and reliability harness: Pooja
  4. Ops Console, platform and course extras: Katherine
- **Sprints** (GitHub milestones; see the [Sprint Board](https://github.com/orgs/SJSU-CMPE-273-Project/projects/1), [Issues](https://github.com/SJSU-CMPE-273-Project/cmpe-273-project/issues) and [Milestones](https://github.com/SJSU-CMPE-273-Project/cmpe-273-project/milestones)):

  | Sprint | Dates | Goal |
  |---|---|---|
  | Sprint 1 | Nov 10–18 | Happy path end to end; retries, failover, DLQ |
  | Sprint 2 | Nov 19–26 | Agent, security, harness T1–T7, deploy |
  | Sprint 3 | Nov 27–30 | Failure-testing review |
  | Sprint 4 | Dec 1–7 | Final demo: landing page, IEEE report, README |
- **Workflow:** branch per issue (`laneN/<topic>`), PR into `main` that says `Closes #<issue>`, one teammate reviews
- **Shared work:** design thinking, token economics, review slides
- **Milestones:** Nov 4 contract frozen · Nov 11 happy path end to end · Nov 18 guardrails and failover · Nov 23 agent and security · Nov 30 failure-testing review · Dec 7 live demo

Contract bindings, Iggy init, producer ownership and live compatibility checks:
[contract review and runbook](contracts/README.md).
