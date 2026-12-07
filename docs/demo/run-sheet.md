# RelayGuard final pitch run sheet (Dec 7, 5:00 p.m.)

Exported from the team's live run sheet on Dec 7, 2026. If the two differ, the live doc is newer.

## The professor's rules for today

- 10–15 minutes per team. **Skip the slide deck**: open with a short business problem, then the **live demo**, then the architecture and **why we made each design choice**.
- Rehearse handoffs so each person's contribution is clear. In Q&A he may ask a specific person: **that person answers first**.
- **The demo must run from a public URL**; localhost does not count.
- Graded on: how compelling the pitch is, how clearly we communicate, how well we justify our distributed-systems design choices, and any **extra security hardening**.
- Nothing to submit today; artifacts are due **December 14**.

So everything is now public over HTTPS:

| Screen | URL | Access |
| --- | --- | --- |
| Public site | https://relayguard.duckdns.org | Open, read-only |
| Iggy (intake queue) | https://iggy.relayguard.duckdns.org | Username `viewer`, password via `deploy/k3s/copy-token.sh iggy`; read-only user |
| Kafka (event log) | https://kafka.relayguard.duckdns.org | Open, read-only mode |
| Temporal (workflows) | https://temporal.relayguard.duckdns.org | Open, write actions disabled; one `AccountWorkflow` per account |
| Postgres (database) | https://postgres.relayguard.duckdns.org | Open, read-only viewer (pgweb) as a SELECT-only database user |
| Operator console | https://operator.relayguard.duckdns.org | Operator token on every request (`deploy/k3s/copy-token.sh`) |
| Jaeger traces | https://relayguard.duckdns.org/jaeger | Open, read-only |

## Pitch plan and handoffs (about 14 minutes)

| Part | Who | Time | Handoff line at the end |
| --- | --- | --- | --- |
| 1. Business problem | Y-Nha | 1 min | "Let us show you instead of telling you. Pooja is driving." |
| 2. Live demo, public side (steps 1–8) | Y-Nha talks, Pooja clicks | 4 min | "When a message is parked, an operator takes over. Pooja?" |
| 3. Live demo, operator side (steps 9–12) | Pooja | 2 min | "Now that you have seen it work, Y-Nha will explain how it is built." |
| 4. Architecture and why we chose it | Y-Nha; Aaron does the Jaeger trace (suggested) | 3 min | "How do we know it holds under failure? Pooja built the test harness." |
| 5. Failure testing | Pooja | 1.5 min | (same speaker) |
| 6. Cloud deployment and security hardening | Pooja | 2.5 min | "That is RelayGuard. We are happy to take questions." |

Katherine (suggested) says step 8, since she built the Ops Console. Confirm all speakers before 5:00. Pooja drives the laptop throughout.

## Before you start (30 minutes before)

You end with 6 browser tabs, in demo order, and 1 terminal.

- [ ] **SSH door** (only for `copy-token.sh` and `show.sh`; the websites work from any network): AWS console → EC2 → relayguard-273 → **Security** → security group → **Edit inbound rules** → **Add rule**: SSH, Source **My IP**, "classroom Dec 7" → **Save rules**
- [ ] Laptop on power; run `caffeinate -dims` in a spare terminal
- [ ] Terminal B: `cd ~/Desktop/SJSU/cmpe273/finalproject273-deploy`, Cmd + a few times, `deploy/k3s/show.sh pods` once
- [ ] **Tab 1** public site; pill says "All systems delivering" or "N messages need attention"; zoom 110–125%
- [ ] **Tab 2** Iggy: `deploy/k3s/copy-token.sh iggy`, open the Iggy URL, user `viewer`, Cmd+V, **Login**, open the **relayguard** stream
- [ ] **Tab 3** Kafka: **Topics**, row `notifications.requested`, column **Number of messages**
- [ ] **Tab 4** operator console: `deploy/k3s/copy-token.sh`, open the operator URL, your name in **Operator**, Cmd+V, **Connect**; check five parked messages incl. `d7aecc65` and `3740205e`; do not Approve. Then copy a harmless word so the token leaves the clipboard
- [ ] **Tab 5** Jaeger on Search; **Tab 6** AWS console, Ohio, EC2 → Instances filtered to `relayguard`
- [ ] `clear` in Terminal B, close DevTools, tab 1 in front at the top

## Part 1: Business problem (Y-Nha, 1 minute)

The one line to land: **RelayGuard delivers every bank notification exactly once and in order, even when a provider fails, and when it cannot, it parks the message safely for a human, with an AI assistant that suggests the fix.**

Say: "When your bank texts you a fraud alert, that message crosses many systems built by different teams in different languages: the ledger, the fraud engine, a notification service, an SMS company. Any of them can fail. Simple retries make it worse: the same fraud alert three times, 'deposit confirmed' before 'deposit pending', or the alert silently lost. A late or missing fraud alert means the money is gone before the customer can react; duplicates teach customers to ignore alerts and cost money per SMS. Each tool guarantees one hop. RelayGuard guarantees the whole path, from the bank's event to the customer's phone, and we prove it with failure tests. Let us show you."

## Parts 2 and 3: Live demo (about 6 minutes)

| # | Screen | Do | Say |
| --- | --- | --- | --- |
| 1 | Tab 1, top | Point at the headline and relay animation | "A bank's app asks us to notify a customer. The message goes into a safe queue, a worker sends it in order, and if the main SMS provider fails we switch to a backup. This is live on AWS at a public URL." |
| 2 | Tab 1 | Wait for the amber failover scene (every 20 s) | "That is the failover: main provider down, backup takes over, still delivered once." |
| 3 | Tab 1, four cards | 0 lost, 0 duplicates, 0 out of order, then latency | "An independent checker, the Oracle, plays the provider and counts every message. Our speed target is not met yet: p99 is about 7.6 s against 2 s, and we will explain why." |
| 4 | Tabs 2 and 3 | Say the Iggy **relayguard** message count and the Kafka **notifications.requested** count aloud | "Messages enter through Apache Iggy, our intake queue, then move to Apache Kafka, our event log. Remember these two numbers." |
| 5 | Tab 1, Try it yourself | Point at **Delivered** and **Blocked at the door**, click **Send test messages** | "This sends 3 new notifications through the whole system, then the same 3 again, like a bank app retrying after a timeout." |
| 6 | Tab 1 | Delivered +3, Blocked at the door +3 | "The repeats have the same message IDs, so RelayGuard refuses them at the door. No customer gets the same text twice." |
| 7 | Tabs 2 and 3 | Refresh: Iggy **+6**, Kafka **+3** | "Iggy received all six, because the bank really sent six. Kafka only got three: our ingest bridge checked each message ID against the database and dropped the repeats before they reached delivery." |
| 8 | Tab 1, Needs attention | Red badge, scroll to **Needs attention** | "When every provider fails, we do not drop the message. It waits here with its full history until a person decides. This public page is read-only; operators sign in to a separate console." |
| 9 | Tab 4 | Point at the URL. **Ask AI** on `d7aecc65` | "This is the operator console, also public, but every request needs an operator token. Gemini reads the failure history and suggests a fix, for a fraction of a cent, within a daily budget." |
| 10 | Tab 4 | Suggestion says **Replay** → **Approve** → leaves Needs attention, Delivered +1. Anything else: read its reason, go to 11 | "Every provider was briefly down, so the AI suggests sending it again. A human approved it, and it was delivered once, with the same message ID, so it can never double-send." |
| 11 | Tab 4 | **Ask AI** on `3740205e` | "Here the provider refused the message, so the AI says escalate, not retry. It never acts on its own; every action is in the audit log." |
| 12 | Tab 4 | Close | "Exactly once, in order, nothing lost, and a human stays in control." |

Measured on Dec 7: one click adds 6 messages to Iggy and 3 to Kafka.

## Part 4: Architecture and why we chose it (Y-Nha, 3 minutes)

One message's path:

1. A bank system publishes the event, with a unique `event_id` and a per-customer sequence number, to **Apache Iggy**.
2. The **ingest bridge** (Go) checks the `event_id` against a **Postgres** unique key ("blocked at the door") and forwards new events to **Kafka**, keyed by account, so one customer's messages stay on one partition, in order.
3. Two **delivery workers** (Go) share Kafka's six partitions. Each customer gets one **Temporal** workflow that delivers in order with retries, a circuit breaker and failover: main SMS, backup SMS, push/email.
4. If every channel fails, the message goes to the **dead-letter queue** with its history, for the operator and the AI assistant.

Why we chose what we use (say 4–5 rows; keep the rest for Q&A):

| Choice | Why | Not picked, and why |
| --- | --- | --- |
| Idempotency key, end to end | Networks are at-least-once; a key every hop checks turns "maybe twice" into "effectively once" | Broker-only "exactly once": covers one hop, not the provider call |
| Per-customer ordering | Customers care about their own order; others run in parallel, so it scales | Global ordering: one slow message blocks everyone |
| Apache Iggy for intake | Light, fast persistent streams; absorbs bursts from many producer teams; decouples them from the core bus | Producers straight to Kafka: heavier clients in every language. Cost accepted: one extra hop |
| Apache Kafka event log | Durable, partitioned, ordered per key; consumer groups share load and take over if a worker dies; replayable | RabbitMQ: deletes after ack, no per-key order with competing consumers. SQS FIFO: AWS-only, limits |
| Temporal workflows | Retries, timers and failover survive crashes (T2) | Retry loop in code: a crash drops or repeats. Kafka retry topics: break order |
| PostgreSQL | Unique constraint = atomic, durable duplicate check; ACID ledger and audit | Redis: not durable by default, no transactions with the ledger |
| Circuit breaker, failover, DLQ | Stop hammering a failing provider, keep delivering, never drop silently | Retry forever (storms) or give up (lost alerts) |
| Bulkhead + 429 | A slow provider gets at most 8 calls; overflow refused in 0.17 s (T8) | Unlimited calls: everything hangs |
| Protobuf, six languages | Real banks have many stacks; one contract, safe evolution | Free-form JSON: fields drift |
| Toxiproxy + Oracle | Repeatable faults; independent grader at the "phone" | Manual tests, trusting our own logs |
| OpenTelemetry + Jaeger | Vendor-neutral, one trace across four languages; free, self-hosted | Per-service logs; Instana trial only |
| Gemini, human approves | Faster triage; cheap, strict JSON; a human stays accountable | Fully automatic AI actions |
| k3s on one EC2 server | Real Kubernetes for about $2.40 a day; same manifests scale to EKS | EKS (~$73/month control plane), ECS (AWS-specific), Lambda (our consumers run all the time) |

**Jaeger trace (Aaron, suggested, 1 minute).** Tab 5: Service `ingest-bridge` → **Find Traces** → newest (the step 5 click): bridge.process → worker.handoff → delivery.attempt sms_primary → POST /send → POST /sms. Say: "One message, one trace, across five services in Go, Ruby and Python. The provider call takes milliseconds; the time is spent queueing in the bridge and our Temporal dev server, which is why p99 misses 2 seconds." Click **delivery.attempt** → **Tags**: "Message ID and provider, never the phone number or text." Failover trace for `d7aecc65`: Service `delivery-worker`, Tags `relayguard.account_id=lg-park1206-0002`, Lookback **Last 2 days**.

## Part 5: Failure testing (Pooja, 1.5 minutes)

Say: "We break it on purpose. A load generator plays the bank. Toxiproxy sits on the wires to the providers and cuts or slows them on command. The Oracle plays the SMS company and the phone, and grades every run: nothing lost, no duplicates, in order, fast enough, nothing late. Nine tests."

| Test | What we break | Result (Dec 3) |
| --- | --- | --- |
| T0 | Nothing, steady load | Correct, but p99 too slow: **FAIL** |
| T1 | Main SMS adapter stopped 5 min | Cleared 42 s after restart: PASS |
| T2 | `kill -9` the worker mid-send | 0 lost, 0 duplicates: PASS |
| T3 | Re-send 1,000 with the same IDs | 2,000 sends → 1,000 deliveries: PASS |
| T4 | Message N fails twice | In order: PASS |
| T5 | Poison message | Parked, replay once, second replay refused: PASS |
| T6 | Toxiproxy cuts main SMS 45 s | Failover 0.44 s, 0 lost: PASS |
| T7 | 10× burst 2 min | 3,484 of 25,200 in the window: **FAIL** |
| T8 | Provider hangs | Overflow refused in 0.17 s: PASS |

Say: "Seven of nine pass. Every correctness check passes in every test. The two failures are throughput: the bridge forwards about 30 messages a second and our Temporal dev server about 10. The fix is batching the bridge and a production Temporal cluster."

## Part 6: Cloud deployment and security hardening (Pooja, 2.5 minutes)

| # | Click (tab 6) | Point at | Say |
| --- | --- | --- | --- |
| A1 | Instances, filtered to `relayguard` | relayguard-273, Running | "This is our server on AWS. Everything you just saw runs here." |
| A2 | Instance ID | m7i-flex.large, us-east-2, Elastic IP | "One EC2 machine, 2 CPUs and 8 GB, in Ohio, about $2.40 a day. The Elastic IP never changes, so our domain and its subdomains always point here." |
| B1 | Security → relayguard-273-sg → Inbound rules | 80/443 from anywhere; 22 from a few /32 | "Only three doors. 80 and 443 are the website; 22 is SSH and only accepts our own addresses." |
| B2 | Nothing | | "Kafka, Iggy, Postgres and Temporal have no door of their own. The only way in is HTTPS through one front door, Traefik, and each public page has its own protection." |

Careful: the SSH rows show home and hotspot IPs. Point at **Port**, do not zoom into **Source**. Never click IAM, Billing, Key pairs or Edit inbound rules on screen.

Security hardening (say it; it is graded):

| Layer | What we did |
| --- | --- |
| Network | Only 80/443 public, SSH from allow-listed IPs; data stores, adapters and the Oracle cluster-internal only |
| Transport | HTTPS everywhere, auto-renewing Let's Encrypt certificates, HTTP redirected to HTTPS |
| Public site | Read-only (replay, kill switch, approval return 403); test button limited to 3 messages per 30 s |
| Operator console | Operator token on every request, reads included; 20 replays a day cap; every action audited by name |
| Data viewers | Kafka UI read-only mode; Iggy `viewer` user with read-only permissions; Temporal UI with write actions disabled; Postgres viewer as a SELECT-only role (read-only transactions, 5 s query timeout) plus pgweb read-only mode |
| Containers | Console pods non-root with read-only file system; privilege escalation blocked, Linux capabilities dropped |
| Secrets | Kubernetes secrets on the server, never in Git; scripts copy them to the clipboard without printing |
| Privacy | Traces and the AI never see phone numbers or message text |
| AI | Suggests only, strict schema, rules override (expired → discard), no tools, daily budget, rule-based fallback |

Honest limit: "One server, so not highly available yet. Next: more nodes, replicated Kafka, a managed database; in production the operator console would also sit behind single sign-on or a VPN."

Optional: `deploy/k3s/show.sh deploy` (node, 15 Deployments + 4 StatefulSets ready, volumes, certificate, load).

## Which failed message to use

Five test messages are parked as of Dec 7 morning. Use each once; in practice, stop at Ask AI.

| Message ID starts | What happened | Gemini's likely answer | Use it for |
| --- | --- | --- | --- |
| `d7aecc65` | Deposit, Dec 6 evening: every provider cut for 20 seconds; never expires | Replay | Steps 9–10 |
| `f90f4821`, `ec6e163e` | Same outage, one customer (messages 1 and 2) | Replay | Spares; replay `f90f4821` first |
| `d06714fe` | Providers unavailable, then email said invalid request | Discard (expired) | Spare: shows a Discard |
| `3740205e` | Every provider permanently refused it | Escalate | Step 11 |

Approving a Replay sends the message once. Approving Discard removes it without sending. Approving Escalate only records the decision.

## If something goes wrong

| Symptom | Likely cause | What to do |
| --- | --- | --- |
| Operator tab: **unauthorized** or empty | Page reloaded or clipboard held something else | `deploy/k3s/copy-token.sh`, paste, **Connect** |
| Iggy page back at sign-in | Session expired | `deploy/k3s/copy-token.sh iggy`, sign in as `viewer` |
| Kafka count did not change | Not refreshed yet, or the click is still cooling down | Refresh after 5–10 s; Iggy updates first |
| **Ask AI** source is not "model" | Gemini slow or down; rule-based fallback answered | "If the AI provider is down, a rule-based fallback still gives a safe suggestion" |
| `copy-token.sh` / `show.sh` hang | Network blocks SSH | Hotspot, or add the room's IP; the websites still work |
| Public site does not load | Wi-Fi | Hotspot |
| Last resort for the operator console | operator.* unreachable | `deploy/k3s/operator-console.sh` → http://localhost:3001 (localhost does not meet the rules; say so) |

## Q&A

If the professor names a person, that person answers first.

| Topic | Answers first |
| --- | --- |
| Producers, Iggy, ingest bridge, Kafka, Temporal workflow, DLQ agent and prompts | Y-Nha |
| Adapters, Oracle, Toxiproxy, T0–T8, tracing setup, AWS, security, Kafka/Iggy/Temporal/Postgres viewers | Pooja |
| Ops Console screens and design | Katherine |
| Jaeger traces and verification, Instana | Aaron |

| Question | Short answer |
| --- | --- |
| How do you guarantee exactly once? | At-least-once delivery plus one `event_id` checked at every hop: Postgres unique key at the door, the same key in the delivery ledger and on replay. Show Iggy +6 vs Kafka +3. |
| How do you keep order? | Kafka key = account, so one customer's messages share a partition; one Temporal workflow per account delivers them in sequence. |
| What if a worker crashes? | The other worker takes the partitions; Temporal resumes the workflow; the idempotency key stops a double send (T2). |
| Why both Iggy and Kafka? | Iggy is a light intake buffer for many producers; Kafka is the durable partitioned backbone with consumer groups. |
| Why is p99 over target? | Queueing in the bridge (~30/s) and the Temporal dev server (~10/s), not the provider call. Fix: batching and production Temporal. |
| Can the AI do something harmful? | No: suggests only, strict schema, rules override, no tools, a named human approves, audited, daily budget. |
| Why is the operator console public now? | The course requires a public URL. It still needs the operator token on every request and is audited; the public site stays read-only. In production it would also sit behind SSO or a VPN. |
| How would it scale? | More nodes, more workers up to the partition count, batched bridge, production Temporal, replicated Kafka, RDS Multi-AZ. Guarantees come from keys, not one machine. |
| Is it highly available? | Not yet: one server. Inside it, 2 workers and 2 console pods with disruption budgets. |

Show-me commands (Terminal B; nothing secret is printed): `deploy/k3s/show.sh oracle` (the Oracle's checks; OVERALL FAIL is only latency), `show.sh kafka` (two workers, three partitions each, LAG 0; or Kafka tab → Consumers), `show.sh toxiproxy` (three links, all on), `show.sh pods`, `show.sh deploy`.

## Safety rules and after the demo

**Never on screen:** the operator token, the Iggy password (do not click the eye icon), the SSH key file, the Gemini key, AWS IAM/Billing/Key pairs, or the DevTools Network tab.

- [ ] Stop `caffeinate` (Ctrl-C)
- [ ] Remove the "classroom Dec 7" SSH rule
- [ ] Tell the team the parked messages were used, so fresh ones can be made for the report video
- [ ] Artifacts due December 14; decide whether to keep the EC2 server running (about $2.40 a day) until grading
