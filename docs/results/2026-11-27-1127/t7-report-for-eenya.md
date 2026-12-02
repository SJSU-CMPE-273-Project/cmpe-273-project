@ynguyen0 I reran T7 on `lane2/dlq` @ `dfb466a` (local merge `af2436e`, same settings as Nov 25: 30s@20 → 120s@200 → 30s@20, 25,200 events, target iggy). Unit tests pass for me too (race, Go 1.25). End to end it's still a **FAIL**, and the main reason this time is that the **worker crashed twice during the run**.

**Worker crashes**
- 19:31:01 and 19:39:27 UTC: `ERROR delivery worker stopped reason=dependency_or_handoff_failure`, then compose restarted it (RestartCount 2).
- Just before each one: `Activity error ... lg-08e6c2-0046 ... context already done: context canceled` (probably just a side effect of the shutdown).
- `main.go:37` logs only the generic reason, so I can't see the real error. My guess: a `Submit` / `SignalWithStartWorkflow` call that now runs up to 64 at once hits the 15s timeout or a Temporal error, `handoffBatch` returns it, and `run` exits. Could you log the wrapped error (`"err", err`) there? Retrying a failed handoff instead of exiting the process would also stop one slow signal from restarting everything.
- Each restart throws away the uncommitted batch and the worker rejoins the group, so a lot of the burst time goes to restarts.

**Numbers**
| | Nov 25 (`835823e`) | Nov 27 (`dfb466a`) |
|---|---|---|
| Delivered when the 180s window closed | 4,893 | 2,132 |
| Accounts with deliveries | 50 | 26 |
| Duplicates / order violations / late | 0 / 0 / 0 | 0 / 0 / 0 |
| ~17 min after start | — | 7,641 delivered, 1,870 expired, 15,689 missing |

Good news: no duplicates and order held, even across 2 crashes. Kafka lag dropped to ~0 at times, so reading from Kafka is faster now. But deliveries didn't speed up, and only 26 of the 50 accounts got anything, so something downstream of the handoff (Temporal workflows/activities) is now the limit, or the crashes hide it.

I agree with your idea of reporting drain time instead of requiring it within 180s. We need the worker to stay up through the burst first, though.

Raw output: `docs/results/2026-11-27-1127/T7.txt`.
