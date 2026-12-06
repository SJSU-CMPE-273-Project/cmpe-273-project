# Results: failure tests T0–T8

For the report's Results section (issue #17). Every number comes from an oracle report in this folder; the **Run** column links the file. The oracle checks five things on every run: no loss, no duplicates, per-account order, latency, and no late delivery (TTL).

**How a test is graded.** T0 is graded on every check, including latency (p99 ≤ 2 s at normal load). The fault tests T1–T7 are graded on loss, duplicates, order and TTL. Their latency is reported but not graded, because the 2 s SLO is for normal load; each fault test has its own recovery target instead (for example drain ≤ 120 s after T1, failover p99 ≤ 30 s in T6).

**Path.** *End to end* = load generator → Iggy → ingest bridge → Kafka → delivery worker (Temporal) → Toxiproxy → adapters → oracle. *Adapter level* = load generator → Toxiproxy → adapter → oracle, with no worker in the loop. It tests the adapters, back pressure and provider idempotency only.

## Table 1. Results per test (latest end-to-end run unless noted)

Latest full run: **Dec 3 on `main` @ `b1195fd`**, on a fresh stack (empty volumes) after a warm-up run. T0 and T1 come from a rerun the same evening, because the laptop went to sleep during the first T0/T1 (see [Dec 3 notes](README.md#dec-3-full-t0t8-on-main)). T2–T8 ran with no sleep.

| Test | Fault injected | Events | Lost | Duplicates | Order violations | p50 | p99 | Recovery | Verdict | Run |
|---|---|---:|---:|---:|---:|---:|---:|---|---|---|
| T0 | None, 20/s for 60 s (end to end) | 1,200 | 0 | 0 | 0 | 2,031 ms | 61,879 ms | n/a | **FAIL** (latency) | [Dec 3](2026-12-03-2003-t0t1/T0.txt) |
| T0 | None, 20/s for 60 s (adapter level) | 1,200 | 0 | 0 | 0 | 7 ms | 67 ms | n/a | PASS | [Nov 16](2026-11-16-1848/T0.txt) |
| T1 | SMS primary adapter stopped for 300 s, 5/s | 1,800 | 0 (4 expired) | 0 | 0 | 191 ms | 272,587 ms | Drained 42.3 s after restart (target ≤ 120 s) | PASS | [Dec 3](2026-12-03-2003-t0t1/T1.txt) |
| T2 | `kill -9` delivery worker mid-send, 20/s | 1,200 | 0 | 0 | 0 | 41,130 ms | 80,376 ms | All accounted for 71 s after restart (91 s after the kill) | PASS | [Dec 3](2026-12-03-1448-main/T2.txt) |
| T3 | Replay the last 1,000 events (same event_ids), 100/s | 1,000 | 0 | 0 | 0 | 30,426 ms | 46,602 ms | 1,000 provider calls for 2,000 sends: every replay skipped | PASS | [Dec 3](2026-12-03-1448-main/T3.txt) |
| T4 | Message N fails twice; N+1, N+2 must wait | 3 | 0 | 0 | 0 | 4,359 ms | 4,371 ms | Delivered order 1 2 3 | PASS | [Dec 3](2026-12-03-1448-main/T4.txt) |
| T5 | Poison message → DLQ → fix → replay once | 5 | 0 | 0 | 0 | 2,032 ms | 4,007 ms | Poison 0× before fix, 1× after replay; second replay refused | PASS | [Dec 3](2026-12-03-1448-main/T5.txt) |
| T6 | Primary SMS provider outage 45 s, 10/s | 900 | 0 | 0 | 0 | 651 ms | 3,406 ms | Failover 0.44 s; outage p99 3.4 s (target ≤ 30 s) | PASS | [Dec 3](2026-12-03-1448-main/T6.txt) |
| T7 | 10× burst: 20/s, then 200/s for 120 s (end to end) | 25,200 | **21,706 missing** (10 expired) | 0 | 0 | 154,014 ms | 291,729 ms | Did not drain in the test window | **FAIL** (loss) | [Dec 3](2026-12-03-1448-main/T7.txt) |
| T7 | Same burst (adapter level) | 25,200 | 0 | 0 | 0 | 21 ms | 12,462 ms | 131 × 429 back pressure, backlog peak 2,049, drained | PASS | [Nov 16](2026-11-16-1848/T7.txt) |
| T8 | Slow provider (hangs 5 s), bulkhead of 8, 20 requests (adapter level) | 20 | n/a | n/a | n/a | n/a | n/a | 12 × 429 at once (slowest 0.170 s); `/health` 200 in 12 ms | PASS | [Dec 3](2026-12-03-1448-main/T8.txt) |

**Across all graded runs: 0 duplicate deliveries and 0 order violations.** The only loss is T7 end to end: the burst did not drain inside the test window (issue #50). The Dec 3 run repeats the Nov 25/27 results: same tests pass, same two fail.

## Table 2. T6 repeated (same code, three runs, `c75405e`)

The first T6 run of the day failed on p99 (308 s), right after T2 and on a freshly rebuilt stack. Repeating it on a warm stack:

| Run | Failover | p50 | p99 (target ≤ 30 s) | Lost / dup / order | Verdict |
|---|---:|---:|---:|---|---|
| 1 (first after rebuild) | 2.07 s | 1,896 ms | 28,138 ms | 0 / 0 / 0 | PASS |
| 2 | 0.45 s | 287 ms | 2,562 ms | 0 / 0 / 0 | PASS |
| 3 | 0.49 s | 385 ms | 2,357 ms | 0 / 0 / 0 | PASS |

The same comparison against the Nov 25 worker gave p99 4.1 s, 7.5 s and 1.7 s, all PASS ([summary.tsv](2026-11-27-1442-t6ab3/summary.tsv)). So the slow first run comes from a cold stack, not a code regression. For the demo: warm the stack up first, and don't run T6 straight after T2.

## Table 3. T7 burst over time (end to end)

| Date | Commit | Delivered | Missing | Duplicates | p99 | Verdict |
|---|---|---:|---:|---:|---:|---|
| Nov 25 | `f548e16` | 4,893 | 20,291 | 0 | 299,933 ms | FAIL |
| Nov 27 11:27 | `af2436e` (batched Kafka commits) | 2,132 | 23,030 | 0 | 319,116 ms | FAIL |
| Nov 27 12:50 | `c75405e` (transient-handoff retry) | 1,037 | 24,092 | 0 | 343,626 ms | FAIL |
| Dec 3 | `b1195fd` (`main`, fresh stack) | 3,484 | 21,706 | 0 | 291,729 ms | FAIL |

The two Nov 27 fixes did not raise throughput: Nov 25 delivered the most. The Nov 27 12:50 run came straight after T2, T5 and T6 on the same stack, so it isn't a clean comparison. The Dec 3 run on `main` (fresh stack, after T0–T6) delivered 3,484, between the two.

**Where the burst gets stuck (Dec 3).** Two places, both well under the 200/s burst:
- **Ingest bridge (Iggy → Kafka):** it forwarded about 1,600–1,980 records a minute (27–33/s) for the whole burst, from its own logs. Most of the burst was still waiting in Iggy when the test window closed.
- **Delivery (Temporal):** the worker delivered 3,484 in about 6 minutes (about 10/s). Its Kafka lag peaked at only 128, because it commits a record once Temporal has it; the rest waits in Temporal.

So the backlog is on both sides of Kafka, not in it.

Even under overload, nothing was delivered twice and every account stayed in order. The worker stays correct but too slow: on Nov 27 its logs showed Temporal timeouts (`context deadline exceeded`) with the dev Temporal server (SQLite, `start-dev`) at about one CPU core. Tracked in #50.

## What the numbers say

1. **Correctness held everywhere.** Every run had 0 duplicates and 0 out-of-order deliveries, through crashes (T2), replays (T3), outages (T1, T6) and overload (T7). This is the project's main claim: idempotency on `event_id` plus one Temporal workflow per account.
2. **Recovery is within targets.** Drain 42.3 s after a 5-minute adapter outage (target 120 s). Failover in under 0.5 s on a warm stack. The poison message is replayed exactly once.
3. **Latency at normal load misses the SLO end to end.** On Dec 3, T0 end to end had p50 2.0 s but p99 61.9 s against a 2 s target (a first Dec 3 run gave 53.9 s; Nov 25 gave p50 4.5 s, p99 10.6 s). The adapters alone give p99 67 ms. The extra time is in the Iggy → Kafka → Temporal path on a laptop-sized dev Temporal.
4. **Throughput under a 10× burst is the open problem.** End to end the system moves about 10 events/s under a burst; the ingest bridge tops out near 30/s and delivery near 10/s (#50).

## Not yet covered

- T8 runs only at adapter level: it tests the adapter's bulkhead, which has no end-to-end form.
- **Cold start:** start the stack well before a live demo and send it some traffic first. On Nov 27 the first T6 after a rebuild was much slower than warm runs (Table 2).
- **Laptop sleep:** long runs must keep the machine awake (`caffeinate` on macOS). A 15-minute sleep on Dec 3 looked exactly like a 15-minute system stall.
