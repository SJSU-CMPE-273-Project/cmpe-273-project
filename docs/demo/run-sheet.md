# RelayGuard live demo run sheet (Dec 7)

Exported from the team's live run sheet on Dec 6, 2026. If the two differ, the live doc is newer.

**Updated Dec 7: who presents what.** Y-Nha runs Beats 1–4 (the product, about 4 minutes). Pooja runs Beats 5–8 (what is behind it, about 3 minutes). The demo comes right after Katherine's team slide and before Aaron's use-cases slide. The same script is in the speaker notes of the demo slide in the presentation.

## Before you start

Everything below runs from one laptop: the public site in one browser tab, the operator console in a second tab, one terminal window kept open.

**30 minutes before**

- [ ] **First, let this network through the SSH door.** The server only accepts SSH from approved internet addresses, and the classroom Wi-Fi or hotspot gives you a new one. AWS console: EC2 → Instances → relayguard-273 → **Security** tab → security group → **Edit inbound rules** → **Add rule**: Type **SSH**, Source **My IP** → **Save rules**. Keep the existing SSH rules. Without this, the operator console, `copy-token.sh` and `show.sh` time out (the public site still works).
- [ ] Laptop on power; run `caffeinate -dims` in a spare terminal so the Mac does not sleep and drop the tunnel
- [ ] Run `omz update` once, so the oh-my-zsh prompt does not eat the first letter of your next command
- [ ] Open https://relayguard.duckdns.org and check the top pill says "All systems delivering" or "N messages need attention"
- [ ] In a terminal: `cd ~/Desktop/SJSU/cmpe273/finalproject273-deploy && deploy/k3s/operator-console.sh` and leave that window open
- [ ] Copy the operator token to the clipboard (it never shows on screen): `deploy/k3s/copy-token.sh`. It should say "Token copied (48 characters)". Copy nothing else until you have pasted it
- [ ] Open http://localhost:3001, type your name in **Operator**, paste the token, click **Connect**
- [ ] Check **Needs attention** has the failed messages you plan to use (see "Which failed message to use")
- [ ] Close the terminal that shows the token, and any DevTools Network tab

**5 minutes before**

- [ ] Browser zoom 110 to 125% so the back row can read the numbers
- [ ] Public site tab on screen, scrolled to the top; operator tab ready behind it
- [ ] Phone hotspot ready in case the room Wi-Fi fails
- [ ] Before Dec 7, open the operator console from the classroom network (or the hotspot). If SSH is refused, that network's IP is not allow-listed on port 22: add it to the EC2 security group, or present from the hotspot

## The story and timing

The one line to land: **RelayGuard delivers every notification exactly once and in order, even when a provider fails, and when it cannot, it parks the message safely for a human, with an AI assistant that suggests the fix.**

The whole live demo takes about 7 minutes. Both parts run from the one laptop that has the SSH key and the open operator tunnel; hand over the keyboard at Beat 5.

| # | Who | Beat | Screen | Time |
| --- | --- | --- | --- | --- |
| 1 | Y-Nha | What RelayGuard promises | Public site, top | 1 min |
| 2 | Y-Nha | Real traffic and duplicate protection, one click | Public site, Try it yourself | 1 min |
| 3 | Y-Nha | Nothing is lost: the Needs-attention tray | Public site, then operator console | 0.5 min |
| 4 | Y-Nha | AI assistant and human approval | Operator console | 1.5 min |
| 5 | Pooja | The trace of the message Y-Nha just approved | Tab 4, Jaeger | 45 s |
| 6 | Pooja | What runs where, and how order is kept | Terminal, `show.sh pods` and `show.sh kafka` | 1 min |
| 7 | Pooja | How we know the numbers are true | Terminal, `show.sh oracle` | 30 s |
| 8 | Pooja | The server and its firewall | Tab 3, AWS console | 45 s |

Browser tabs: 1 public site, 2 operator console (localhost:3001), 3 AWS console on EC2 → Instances filtered to `relayguard`, 4 Jaeger Search. Terminals: A runs `operator-console.sh` (leave it alone), B is for `show.sh`, already `cd`'d into the repo and zoomed in.

## Script: what to click and what to say

### Y-Nha: Beats 1–4 (the product)

**Beat 1. What RelayGuard promises (public site, top)**

1. Point at the headline and the relay animation.
2. Say: "A bank's app asks us to notify a customer. The message goes into a safe queue, a worker sends it in order, and if the main SMS provider fails we switch to a backup."
3. Wait for the amber failover scene (every 20 seconds). Say: "That is the failover: main provider down, backup takes over, still delivered once." It is labelled as an illustration; real deliveries are the teal pulses.
4. Point at the three cards: 0 lost, 0 duplicates, 0 out of order. Say: "These come from an independent checker, the Oracle, which plays the provider and counts every message."
5. Be honest about the fourth card: "Our speed target is not met yet. p99 is about 7.6 seconds against a 2-second target, and we know why."

**Beat 2. Real traffic and duplicate protection, one click**

1. Scroll to **Try it yourself** and point at **Delivered** and **Blocked at the door** first, so people know which numbers to watch.
2. Click **Send test messages**. Say: "That sends 3 brand-new notifications through the whole system on AWS, then sends the same 3 again, like a bank app retrying after a timeout."
3. Watch the teal pulses: **Delivered** goes up by 3.
4. Point at the red bounce off the Safe queue and **Blocked at the door** going up by 3. Say: "The repeats have the same message IDs, so RelayGuard refuses them at the door. No customer gets the same text twice."
5. The button shows **Ready again in 30s**; the line under it reads "3 of 3 accepted, 3 repeats sent". Each later click does the same with new messages.

**Beat 3. Nothing is lost**

1. Point at the red badge **N waiting for a human** in the animation and scroll to **Needs attention**.
2. Say: "When every provider fails, we do not drop the message. It waits here, with its full history, until a person decides."
3. Say: "The public site is read-only, so visitors cannot change anything. Operators use a private console."
4. Switch to the operator tab (localhost:3001).

**Beat 4. AI assistant and human approval (operator console)**

1. In **Needs attention**, click **Ask AI** on **d7aecc65** (see next section).
2. Scroll to **AI assistant suggestions**: it should say **Replay**. Say: "Gemini read the failure history. Every provider was briefly down and a deposit never expires, so it suggests sending it again. It costs a fraction of a cent, and there is a daily budget." If it says anything else, read its reason aloud and go to step 4.
3. Click **Approve**. Scroll up: the message leaves Needs attention and **Delivered** goes up by 1. Say: "A human approved it, and it was delivered once."
4. Click **Ask AI** on the permanently refused message. Say: "Here the provider actively refused it, so the AI says escalate, not retry. It never acts on its own; a human approves every action, and it is all in the audit log."
5. Close: "Exactly once, in order, nothing lost, and a human stays in control."
6. Hand over: "Pooja will show you what's behind this. Pooja?"

### Pooja: Beats 5–8 (what is behind it)

**Beat 5. The trace of the message Y-Nha just approved (tab 4, Jaeger)**

1. **Service** `delivery-worker`, **Tags** `relayguard.account_id=lg-park1206-0002` → **Find Traces** → open the top trace. If nothing shows, set **Lookback** to Last 2 days; if still nothing, use Trace 1 in section C below instead.
2. Point at the spans in order: delivery.attempt sms_primary (error) → sms_secondary (error) → push (error) → delivery.dead_letter.
3. Say: "This is the trace of the message Y-Nha just approved. You can see the failover in order: main SMS failed, backup SMS failed, push failed, and only then was it parked for a human. One message, one trace, across services in Go, Ruby and Python. We record the message ID and the provider, never the phone number or the text."

**Beat 6. What runs where, and how order is kept (terminal B)**

1. Run `deploy/k3s/show.sh pods`. Say: "Everything runs on one AWS server under k3s, a lightweight Kubernetes. Producers write to Apache Iggy, a fast message log. A Go bridge moves messages into Kafka and drops any repeated IDs. Two delivery workers run the Temporal workflows, and Postgres keeps the record of every delivery."
2. Run `deploy/k3s/show.sh kafka`. Say: "This is how we keep order. The topic has 6 partitions shared by 2 workers. All of one customer's messages go to the same partition, so they stay in order. Lag 0 means nothing is waiting. If one worker dies, the other takes over its partitions."

**Beat 7. How we know the numbers are true (terminal B)**

1. Run `deploy/k3s/show.sh oracle`. Point at the first three rows before the last line.
2. Say: "The Oracle plays the SMS provider and grades every run: 0 missing, 0 delivered twice, 0 out of order. The only fail is latency, which Y-Nha already mentioned."

**Beat 8. The server and its firewall (tab 3, AWS console)**

1. Click the **relayguard-273** instance. Say: "Here's the server: one EC2 machine in Ohio with a fixed IP address."
2. **Security** tab → **relayguard-273-sg** → **Inbound rules**. Point at the **Port** column only; do not zoom into **Source** (it shows our home IPs). Say: "This is its firewall. Only three ports are open: 80 and 443 for the public website, and 22 for SSH, which only accepts our own addresses. The operator console has no public address at all; I reach it through an encrypted SSH tunnel."
3. Only if time is left: run `deploy/k3s/show.sh deploy` (workloads, disk volumes, HTTPS certificate).
4. Hand over: "That's the live system. Aaron will take you through the design."

Click-by-click detail and fallbacks for Beats 5 and 8 are in "AWS console, security group and Jaeger" below; what each `show.sh` command prints is in "Show the internals".

## Which failed message to use

Five test messages are parked in Needs attention as of Dec 6, 7:30 PM. Use each once; in practice, stop at Ask AI.

| Message ID starts | What happened | Gemini's likely answer | Use it for |
| --- | --- | --- | --- |
| `d7aecc65` | Deposit, made Dec 6 evening: every provider was cut for 20 seconds; never expires | Replay | Beat 4, the Ask AI then Approve moment |
| `f90f4821`, `ec6e163e` | Same outage, one customer (messages 1 and 2) | Replay | Spares. Replay `f90f4821` before `ec6e163e` to keep the order |
| `7cc06af3` | Used up: its Discard suggestion was approved in the Dec 6 run-through, so it is no longer parked | Discard (expired) | Gone, do not use |
| `d06714fe` | Every provider was temporarily unavailable, then email said invalid request | Discard (expired; this is what it said both times on Dec 6) | Spare: shows a Discard instead of a Replay |
| `3740205e` | Every provider permanently refused it | Escalate (already shown in practice) | Beat 4, "the AI does not retry everything" |

Approving a Replay sends the message once. `d06714fe` has expired, so for it the AI suggests Discard: approving removes it without sending. Approving an **Escalate** card only records the decision; it sends nothing. To actually resend, click **Replay**.

## If something goes wrong

Keep talking while you fix it; every problem below has a 30-second fix or a fallback.

| Symptom | Likely cause | What to do |
| --- | --- | --- |
| Operator tab shows **Failed to fetch** | The SSH tunnel closed (terminal closed, Mac slept, server pod restarted) | Run `deploy/k3s/operator-console.sh` again, reload the tab, paste the token, **Connect** |
| **unauthorized** after Connect, or "That token was not accepted" | The clipboard held something else (copying any text after the token replaces it) | Run `deploy/k3s/copy-token.sh` again, then paste straight away |
| Operator tab blank or asks for the token again | Page was reloaded; the token lives only in the open page | Paste the token again, **Connect** |
| Terminal A says **unable to listen on port 3001** | An old tunnel is still running on the server | Rerun `deploy/k3s/operator-console.sh`: it now clears the old one first |
| **Ask AI** card says the source is not "model" | Gemini was slow or down, so the rule-based fallback answered | Say "if the AI provider is down, a rule-based fallback still gives a safe suggestion"; carry on |
| Room Wi-Fi blocks SSH (port 22) | Campus network policy | Switch to the phone hotspot; the public site still works on any network |
| Public site does not load | Wi-Fi, or the server stopped | Try the hotspot; if still down, show the before/after screenshots in PR #61 and the Oracle results in the report |
| A command starts with a missing letter ("udo", "sh -i") | oh-my-zsh update prompt ate the first character | Press Enter on an empty line, then retype the command |

## AWS console, security group and Jaeger (Pooja, Beats 5 and 8)

**In setup (2 minutes):** in browser tab 3, sign in to the AWS console, check the region (top right) says **Ohio (us-east-2)**, open **EC2 → Instances**, type `relayguard` in the search box and leave it there. Open tab 4 at https://relayguard.duckdns.org/jaeger and leave it on Search. That way no password is ever typed on screen.

**A. EC2 instance (about 40 seconds)**

| # | Click | Point at | Say |
| --- | --- | --- | --- |
| A1 | Tab 3 (Instances, filtered to `relayguard`) | The one row **relayguard-273**, state **Running** | "This is our server on AWS. Everything you just saw runs here." |
| A2 | Click the **Instance ID** link (i-…) | **Details**: Instance type m7i-flex.large, Availability Zone us-east-2…, Elastic IP 77.113.109.110 | "One EC2 machine, 2 CPUs and 8 GB, in Ohio, paid from AWS credits, about $2.40 a day. The Elastic IP is a fixed address that never changes, so relayguard.duckdns.org always points here." |
| A3 | Optional: **Monitoring** tab | The CPU graph | "It is mostly idle: the whole system uses about 5 to 10 percent CPU." |

**B. Security group (about 30 seconds)**

| # | Click | Point at | Say |
| --- | --- | --- | --- |
| B1 | **Security** tab (next to Details) | Security groups: relayguard-273-sg | "This is the firewall around the server." |
| B2 | Click **relayguard-273-sg** → **Inbound rules** tab | HTTP 80 and HTTPS 443 from 0.0.0.0/0; SSH 22 from a few /32 addresses | "Only three doors are open. 80 and 443 are the public website, open to everyone. 22 is SSH, our admin login, and it only accepts a few approved addresses: ours. Nobody else on the internet can even try to log in." |
| B3 | Nothing to click | none | "The operator console has no public address at all. I reach it through an encrypted SSH tunnel, which is why the public site is read-only and safe to share." |

If asked about **Outbound rules**: "Outbound is the server calling out, to Gemini, Let's Encrypt for the HTTPS certificate, and DuckDNS. It is AWS's default, allow all outbound."

Careful: the SSH rows show your home and hotspot IPs. Point at the **Port** column, do not zoom into **Source**, and move on. Never click IAM, Billing, Key pairs or **Edit inbound rules** on screen; add the classroom IP before the demo.

**C. Jaeger (Beat 5: C4 first; Trace 1 is the fallback and for Q&A)**

Trace 1, a normal delivery (the message from the Beat 2 click):

| # | Click | Point at | Say |
| --- | --- | --- | --- |
| C1 | Tab 4, Jaeger Search: **Service** `ingest-bridge` → **Find Traces** | The trace list, newest at the top | "Every notification leaves a trace. This one is from the test click a minute ago." |
| C2 | Click the **top trace** | bridge.process → worker.handoff → delivery.attempt sms_primary → POST /send (SMS adapter) → POST /sms (oracle) | "One message, one trace, across five services in Go, Ruby and Python. You can see how long each hop took; this is how we found where our latency goes." |
| C3 | Click the **delivery.attempt** bar → **Tags** | `relayguard.event_id`, `relayguard.provider = sms_primary`, `relayguard.accepted = true` | "Each step records the message ID and which provider took it, but never the phone number or message text." |

Trace 2, a failover (d7aecc65, the message approved in Beat 4):

| # | Click | Point at | Say |
| --- | --- | --- | --- |
| C4 | Search: **Service** `delivery-worker`, **Tags** `relayguard.account_id=lg-park1206-0002` → **Find Traces** → open it | delivery.attempt sms_primary (error) → sms_secondary (error) → push (error) → delivery.dead_letter | "Here every provider was down. The trace shows the failover in order: main SMS, backup SMS, push, and only then it parks the message for a human. That is the message I approved in the console." |

If C4 finds nothing, set **Lookback** to Last 2 days; if still nothing, skip it. Trace 1 alone is enough.

**Order on the day (Dec 7 split):** Beat 4 (Y-Nha) → C4 failover trace → `show.sh pods` → `show.sh kafka` → `show.sh oracle` → A → B → `show.sh deploy` only if time is left. Trace 1 (C1–C3) is the fallback if C4 finds nothing, or for Q&A.

## Show the internals (Beats 6–7, and in Q&A)

`pods`, `kafka` and `oracle` are Beats 6–7; the rest are for when someone asks "how do you know?" or "show me Kafka".

Run these in a **second terminal** (the app's Terminal panel or the Mac Terminal app), not the one running `operator-console.sh`, and not in the Claude chat. First `cd ~/Desktop/SJSU/cmpe273/finalproject273-deploy`, then press Cmd + a few times so the back row can read the text. Nothing secret is printed, so these are safe on screen.

| Command | What it shows | What to say |
| --- | --- | --- |
| `deploy/k3s/show.sh oracle` | The Oracle's five checks for the current run | "This is the independent checker. 0 missing, 0 delivered twice, 0 out of order. Latency is the one that fails: p99 about 7.6 s against 2 s, and we say so." |
| `deploy/k3s/show.sh kafka` | The 6 partitions of `notifications.requested`, which worker (CONSUMER-ID) owns each, and LAG | "Two workers, three partitions each. Messages for one customer always land in the same partition, which keeps them in order. LAG 0 means nothing is waiting. If one worker dies, the other takes over its partitions." |
| `deploy/k3s/show.sh toxiproxy` | The three links from the workers to the providers, and whether each is on | "Every call to a provider goes through here, so our tests can cut any link on command, like a real outage." |
| `deploy/k3s/show.sh pods` | Every pod and its state | "Everything runs on one AWS server under k3s: 2 workers, 2 console pods, Kafka, Iggy, Postgres, Temporal." |
| `deploy/k3s/show.sh deploy` | The cloud deployment: EC2 server, k3s node, workloads (READY = WANTED), storage volumes, HTTPS certificate, disruption budgets, load | "One AWS server running k3s. Stateless services are Deployments, the data stores are StatefulSets on disk volumes, traffic comes in over HTTPS through Traefik, and at least one worker and one console stay up during restarts." |

The Oracle report ends with **OVERALL: FAIL** only because of the latency check. Point at the first three rows first.

If a command hangs or says "Connection refused", the network is blocking SSH: switch to the hotspot (same fix as the operator console).

## Likely questions

| Question | Short answer |
| --- | --- |
| How do you guarantee exactly once? | Each message has an ID. Postgres keeps an idempotency key and a delivery ledger, so a repeat ID is refused at the door and a retry never sends twice. |
| How do you keep order? | Messages for one customer go to the same Kafka partition, and the worker handles one customer's messages one at a time. |
| What if a worker crashes? | Two workers share one Kafka consumer group; the survivor picks up the partitions, and the ledger stops a half-finished message from being sent twice. |
| Who checks your numbers? | The Oracle: an independent service that plays the SMS and email providers and counts every message it receives. |
| Why is p99 latency over target? | Under load, retries and failover add seconds; p99 is about 7.6 s against a 2 s target. It is a known finding, not hidden. |
| Can the AI do something harmful? | No. It only suggests replay, discard or escalate. Nothing happens until a named operator approves, every action goes to the audit log, and there is a daily token budget. |
| What does the AI cost? | About 650 tokens per suggestion with gemini-3.5-flash-lite: well under a cent; the daily budget is 100,000 tokens. |
| Where does it run? | One AWS EC2 server running k3s (lightweight Kubernetes): 2 console pods, 2 workers, Kafka, Iggy, Postgres, Temporal, behind HTTPS. |
| Why is the public site read-only? | So anyone can watch it safely. Operator actions (replay, pausing a sender, Ask AI, approve) can change real data or spend the Gemini budget, so they run on a private console that has no public URL. |
| Why not put the operator console online behind the token? | Then the token would be the only defence: anyone who saw it on a shared screen could act from anywhere, and bots scan public URLs and would start guessing it. Reaching it needs two things: the SSH key on my laptop and the token, and SSH only accepts allow-listed IPs. It is the same split companies use: a public status page, and an admin console reachable only over VPN or SSH. |

## Safety rules and after the demo

**Never on screen:** the operator token, the SSH key file, the Gemini key, or the DevTools Network tab (its request headers include the token). If one shows by accident, say so afterwards so it can be replaced.

**After the demo**

- [ ] Press Ctrl-C in the operator-console terminal to close the tunnel
- [ ] Stop `caffeinate` (Ctrl-C)
- [ ] Tell the team the demo used up the parked test messages, so fresh ones can be created for the report video
- [ ] Decide whether to keep the EC2 server running (about $2.40 a day from AWS credits) or stop it until grading
