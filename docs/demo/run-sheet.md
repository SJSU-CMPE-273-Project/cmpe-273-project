# RelayGuard final pitch run sheet (Dec 7, 5:00 p.m.)

> **Retired Dec 23, 2026.** The AWS server behind `relayguard.duckdns.org` was deleted and its IP address released after grading, so the live links and SSH commands in this document no longer work. See the [recorded demo](https://www.youtube.com/watch?v=THCjTcttdxk).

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
| Iggy (intake queue) | https://iggy.relayguard.duckdns.org | Username `viewer`, password from the saved logins note (or `deploy/k3s/copy-token.sh iggy`); read-only user |
| Kafka (event log) | https://kafka.relayguard.duckdns.org | Open, read-only mode |
| Temporal (workflows) | https://temporal.relayguard.duckdns.org | Open, write actions disabled; one `AccountWorkflow` per account |
| Postgres (database) | https://postgres.relayguard.duckdns.org | Open, read-only viewer (pgweb) as a SELECT-only database user |
| Operator console | https://operator.relayguard.duckdns.org | Operator token on every request, from the saved logins note (or `deploy/k3s/copy-token.sh`) |
| Jaeger traces | https://relayguard.duckdns.org/jaeger | Open, read-only |


Because every screen is a public URL, the demo runs from any laptop with a browser and the saved logins note; no SSH key or tunnel is needed. The SSH door is only for the optional `show.sh` commands.

## Who presents what (merged Dec 7)

The team's Dec 7 split, now on public URLs. The demo comes right after Katherine's team slide and before Aaron's use-cases slide; the same script is in the speaker notes of the demo slide. (The professor asked to skip the slide deck: if the team drops the slides, Y-Nha opens with the business problem below and Aaron gives the design part without slides.)

| Part | Who | Time | Handoff line at the end |
| --- | --- | --- | --- |
| Team slide | Katherine | | "Here is RelayGuard, live. Y-Nha?" |
| Business problem (one breath, opens Beat 1) | Y-Nha | 30 s | |
| Beats 1–4: the product | Y-Nha | about 4 min | "Pooja will show you what's behind this. Pooja?" |
| Beats 5–8: what is behind it | Pooja | about 4 min | "That's the live system. Aaron will take you through the design." |
| Design: use cases and why we chose each piece | Aaron | about 3 min | "That is RelayGuard. We are happy to take questions." |

Hand over the keyboard at Beat 5 (or Pooja drives throughout and Y-Nha talks). Confirm the speakers before 5:00.

## Before you start (30 minutes before)

You end with 8 browser tabs, in demo order. A terminal is optional.

- [ ] Laptop on power; run `caffeinate -dims` in a spare terminal
- [ ] **Tab 1** public site; pill says "All systems delivering" or "N messages need attention"; zoom 110–125%
- [ ] **Tab 2** Iggy: user `viewer`, password from the note (or let the browser fill it), **Login**, open the **relayguard** stream
- [ ] **Tab 3** Kafka: **Topics**, row `notifications.requested`, column **Number of messages**
- [ ] **Tab 4** operator console: your name in **Operator**, token from the note, **Connect**; check five parked messages incl. `d7aecc65` and `3740205e`; do not Approve. Clear the clipboard after pasting
- [ ] **Tab 5** Jaeger on Search
- [ ] **Tab 6** Temporal: Workflows list, namespace `relayguard`
- [ ] **Tab 7** Postgres: table list on the left
- [ ] **Tab 8** AWS console, Ohio, EC2 → Instances filtered to `relayguard`
- [ ] Optional, for `show.sh`: add the room's IP as an SSH rule ("classroom Dec 7"), then in Terminal B `cd ~/Desktop/SJSU/cmpe273/finalproject273-deploy`, Cmd + a few times, `deploy/k3s/show.sh pods` once
- [ ] Close DevTools, tab 1 in front at the top

## Script: what to click and what to say

The one line to land: **RelayGuard delivers every bank notification exactly once and in order, even when a provider fails, and when it cannot, it parks the message safely for a human, with an AI assistant that suggests the fix.**

### Y-Nha: Beats 1–4 (the product)

**Opening, the business problem (30 seconds).** "When your bank texts you a fraud alert, that message crosses many systems built by different teams: the ledger, the fraud engine, a notification service, an SMS company. Any of them can fail, and simple retries make it worse: the same alert three times, 'deposit confirmed' before 'deposit pending', or the alert silently lost. Each tool guarantees one hop. RelayGuard guarantees the whole path, and we prove it. Let us show you, live on AWS at a public URL."

**Beat 1. What RelayGuard promises (tab 1, top)**

1. Point at the headline and the relay animation. Say: "A bank's app asks us to notify a customer. The message goes into a safe queue, a worker sends it in order, and if the main SMS provider fails we switch to a backup."
2. Wait for the amber failover scene (every 20 seconds). Say: "That is the failover: main provider down, backup takes over, still delivered once." It is labelled as an illustration; real deliveries are the teal pulses.
3. Point at the three cards: 0 lost, 0 duplicates, 0 out of order. Say: "These come from an independent checker, the Oracle, which plays the provider and counts every message."
4. Be honest about the fourth card: "Our speed target is not met yet. p99 is about 7.6 seconds against a 2-second target, and we know why."

**Beat 2. Real traffic and duplicate protection, one click (tabs 1, 2, 3)**

1. Tabs 2 and 3: say the Iggy **relayguard** message count and the Kafka **notifications.requested** count aloud. Say: "Messages enter through Apache Iggy, our intake queue, then move to Apache Kafka, our event log. Remember these two numbers."
2. Tab 1, **Try it yourself**: point at **Delivered** and **Blocked at the door**, click **Send test messages**. Say: "That sends 3 brand-new notifications through the whole system, then the same 3 again, like a bank app retrying after a timeout."
3. **Delivered** goes up by 3, **Blocked at the door** goes up by 3. Say: "The repeats have the same message IDs, so RelayGuard refuses them at the door. No customer gets the same text twice."
4. Refresh tabs 2 and 3: Iggy **+6**, Kafka **+3**. Say: "Iggy received all six, because the bank really sent six. Kafka only got three: our ingest bridge checked each message ID against the database and dropped the repeats before they reached delivery." (Measured Dec 7.)

**Beat 3. Nothing is lost (tab 1)**

1. Point at the red badge **N waiting for a human** and scroll to **Needs attention**.
2. Say: "When every provider fails, we do not drop the message. It waits here, with its full history, until a person decides."
3. Say: "This public page is read-only. Operators use a separate console that is also public but needs an operator token on every request."
4. Switch to tab 4 (operator.relayguard.duckdns.org).

**Beat 4. AI assistant and human approval (tab 4)**

1. In **Needs attention**, click **Ask AI** on **d7aecc65** (see "Which failed message to use").
2. **AI assistant suggestions** should say **Replay**. Say: "Gemini read the failure history. Every provider was briefly down and a deposit never expires, so it suggests sending it again. It costs a fraction of a cent, and there is a daily budget." If it says anything else, read its reason aloud and go to step 4.
3. Click **Approve**. The message leaves Needs attention and **Delivered** goes up by 1. Say: "A human approved it, and it was delivered once, with the same message ID, so it can never double-send."
4. Click **Ask AI** on **3740205e**. Say: "Here the provider actively refused it, so the AI says escalate, not retry. It never acts on its own; a human approves every action, and it is all in the audit log."
5. Close: "Exactly once, in order, nothing lost, and a human stays in control."
6. Hand over: "Pooja will show you what's behind this. Pooja?"

### Pooja: Beats 5–8 (what is behind it)

**Beat 5. The trace of the message Y-Nha just approved (tab 5, Jaeger)**

1. **Service** `delivery-worker`, **Tags** `relayguard.account_id=lg-park1206-0002` → **Find Traces** → open the top trace. If nothing shows, set **Lookback** to Last 2 days; if still nothing, use the normal trace: **Service** `ingest-bridge` → newest (the Beat 2 click).
2. Point at the spans in order: delivery.attempt sms_primary (error) → sms_secondary (error) → push (error) → delivery.dead_letter.
3. Say: "This is the trace of the message Y-Nha just approved. You can see the failover in order: main SMS failed, backup SMS failed, push failed, and only then was it parked for a human. One message, one trace, across services in Go, Ruby and Python. We record the message ID and the provider, never the phone number or the text."

**Beat 6. What runs where, and how order is kept (tabs 3, 6, 7)**

1. Tab 6, Temporal. Say: "Everything runs on one AWS server under k3s, a lightweight Kubernetes. Each customer account gets one Temporal workflow, like this `AccountWorkflow`. It delivers that customer's messages strictly in order, and if a worker crashes, Temporal resumes it exactly where it stopped." Click one workflow to show its event history if time allows.
2. Tab 3, Kafka → **Consumers**. Say: "The topic has 6 partitions shared by 2 workers. All of one customer's messages go to the same partition, so they stay in order. Lag 0 means nothing is waiting. If one worker dies, the other takes over its partitions."
3. Tab 7, Postgres → `ops_audit` (sort newest first). Say: "And this is the database: here is the approval Y-Nha just made, with her name, recorded in the audit log. Every message ID that came in is in `ingested_events`, which is what blocks repeats."
4. If asked: these pages are read-only. Kafka UI is in read-only mode, Temporal UI has write actions disabled, and Postgres is a SELECT-only user.

**Beat 7. How we know the numbers are true**

1. Optional, needs the SSH rule: Terminal B `deploy/k3s/show.sh oracle`, point at the first three rows. Without SSH, point back at the cards on tab 1.
2. Say: "The Oracle plays the SMS provider and grades every run: 0 missing, 0 delivered twice, 0 out of order. We also break the system on purpose with nine failure tests: Toxiproxy cuts or slows the providers, we kill workers mid-send, we resend a thousand duplicates. Seven of nine pass, and every correctness check passes in every test. The two failures are throughput, which is the latency Y-Nha mentioned."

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

**Beat 8. The server, its firewall and security hardening (tab 8, AWS console)**

1. Click the **relayguard-273** instance. Say: "Here's the server: one EC2 machine in Ohio, 2 CPUs and 8 GB, about $2.40 a day, with a fixed IP address, so our domain and every subdomain always point here."
2. **Security** tab → **relayguard-273-sg** → **Inbound rules**. Point at the **Port** column only; do not zoom into **Source** (it shows our home IPs). Say: "This is its firewall. Only three ports are open: 80 and 443 for the websites, and 22 for SSH, which only accepts our own addresses. Kafka, Iggy, Postgres and Temporal have no door of their own; the only way in is HTTPS through one front door, Traefik."
3. Say: "Every screen you saw is public, as the course requires, but each one is locked down: the public site is read-only, the operator console needs a token on every request and audits every action, and the Kafka, Iggy, Temporal and Postgres viewers are read-only. HTTPS everywhere, secrets never in Git, containers without extra privileges, and no phone numbers or message text in traces or in what the AI sees."
4. Honest limit: "It is one server, so not highly available yet; in production the operator console would also sit behind single sign-on or a VPN."
5. Only if time is left: `deploy/k3s/show.sh deploy` (15 Deployments + 4 StatefulSets ready, volumes, certificate, load).
6. Hand over: "That's the live system. Aaron will take you through the design."

Never click IAM, Billing, Key pairs or Edit inbound rules on screen.

Security hardening, for the slide or Q&A (it is graded):

| Layer | What we did |
| --- | --- |
| Network | Only 80/443 public, SSH from allow-listed IPs; data stores, adapters and the Oracle cluster-internal only |
| Transport | HTTPS everywhere, auto-renewing Let's Encrypt certificates, HTTP redirected to HTTPS |
| Public site | Read-only (replay, kill switch, approval return 403); test button limited to 3 messages per 30 s |
| Operator console | Operator token on every request, reads included; 20 replays a day cap; every action audited by name |
| Data viewers | Kafka UI read-only mode; Iggy `viewer` user with read-only permissions; Temporal UI with write actions disabled; Postgres viewer as a SELECT-only role (read-only transactions, 5 s query timeout) plus pgweb read-only mode |
| Containers | Console pods non-root with read-only file system; privilege escalation blocked; Linux capabilities dropped where the image allows |
| Secrets | Kubernetes secrets on the server, never in Git; scripts copy them to the clipboard without printing |
| Privacy | Traces and the AI never see phone numbers or message text |
| AI | Suggests only, strict schema, rules override (expired → discard), no tools, daily budget, rule-based fallback |

### Aaron: design and why we chose each piece (about 3 minutes)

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


## Which failed message to use

Five test messages are parked as of Dec 7 morning. Use each once; in practice, stop at Ask AI.

| Message ID starts | What happened | Gemini's likely answer | Use it for |
| --- | --- | --- | --- |
| `d7aecc65` | Deposit, Dec 6 evening: every provider cut for 20 seconds; never expires | Replay | Beat 4, steps 1–3; Beat 5 trace |
| `f90f4821`, `ec6e163e` | Same outage, one customer (messages 1 and 2) | Replay | Spares; replay `f90f4821` first |
| `d06714fe` | Providers unavailable, then email said invalid request | Discard (expired) | Spare: shows a Discard |
| `3740205e` | Every provider permanently refused it | Escalate | Beat 4, step 4 |

Approving a Replay sends the message once. Approving Discard removes it without sending. Approving Escalate only records the decision.

## If something goes wrong

| Symptom | Likely cause | What to do |
| --- | --- | --- |
| Operator tab: **unauthorized** or empty | Page reloaded (the token lives only in the page) | Paste the token from the note again, **Connect** |
| Iggy page back at sign-in | Session expired | Sign in as `viewer` with the password from the note |
| Kafka count did not change | Not refreshed yet, or the click is still cooling down | Refresh after 5–10 s; Iggy updates first |
| **Ask AI** source is not "model" | Gemini slow or down; rule-based fallback answered | "If the AI provider is down, a rule-based fallback still gives a safe suggestion" |
| `show.sh` hangs | Network blocks SSH | Skip it: every beat has a browser alternative; or hotspot / add the room's IP |
| This laptop fails | | Any teammate's laptop: open the URLs, use the logins note; no SSH key needed |
| Public site does not load | Wi-Fi | Hotspot |
| Last resort for the operator console | operator.* unreachable | `deploy/k3s/operator-console.sh` → http://localhost:3001 (localhost does not meet the rules; say so) |

## Q&A

If the professor names a person, that person answers first.

| Topic | Answers first |
| --- | --- |
| Producers, Iggy, ingest bridge, Kafka, Temporal workflow, DLQ agent and prompts, the product demo | Y-Nha |
| Adapters, Oracle, Toxiproxy, T0–T8, tracing setup, AWS, security, Kafka/Iggy/Temporal/Postgres viewers | Pooja |
| Ops Console screens and design | Katherine |
| Use cases, design choices, Jaeger traces and verification, Instana | Aaron |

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

**Never on screen:** the operator token, the Iggy password (do not click the eye icon), the logins note, the SSH key file, the Gemini key, AWS IAM/Billing/Key pairs, or the DevTools Network tab.

- [ ] Stop `caffeinate` (Ctrl-C)
- [ ] Remove the "classroom Dec 7" SSH rule, if you added one
- [ ] Rotate the operator token and the Iggy viewer password (they were shared in notes)
- [ ] Tell the team the parked messages were used, so fresh ones can be made for the report video
- [ ] Artifacts due December 14; decide whether to keep the EC2 server running (about $2.40 a day) until grading
