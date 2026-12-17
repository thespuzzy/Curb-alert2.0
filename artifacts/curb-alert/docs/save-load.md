# Development save-load test

`npm run test:saves-load` exercises the **actual** exported POST handlers in
`src/app/api/sync/route.ts` and `src/app/api/property/route.ts`, their gameplay
replay, Drizzle transactions, row locks, and PostgreSQL persistence. It also
reloads through the real join handler. No route, database, or engine is mocked.
It does not send traffic to a published app.

## Safe invocation

Run only in this project's Replit **editor workspace**, with its normal
development `DATABASE_URL`. Never substitute a production connection string.
No URL/database/schema overrides are supported.

```sh
# Pure safety checks: no database or server needed
npm run test:saves-load-safety

# Default: 8 players, 30 seconds, one periodic save/player/second
NODE_ENV=development SAVE_LOAD_CONFIRM=isolated-development-only \
  npm run test:saves-load

# Short smoke run
NODE_ENV=development SAVE_LOAD_CONFIRM=isolated-development-only \
  npm run test:saves-load -- --players=2 --seconds=5

# Sustained, modest multiplayer load
NODE_ENV=development SAVE_LOAD_CONFIRM=isolated-development-only \
  npm run test:saves-load -- --players=30 --seconds=30
```

The Next.js workflow need not run: handlers receive real Web `Request` objects
in a standalone Node process. There is no browser sign-in or test-only HTTP
backdoor. Measurements include request parsing, replay, pool queueing, database
work, response generation and JSON decoding; **not** HTTP/network, Next.js
middleware/routing, multi-instance pools, rendering or device performance.

### Safeguards and bounds

- Requires explicit `NODE_ENV=development`, the confirmation phrase above,
  an editor development domain, and no `REPLIT_DEPLOYMENT` flag. These are
  mistake-prevention checks, not protection against someone deliberately
  replacing the workspace's database secret. `REPLIT_ENVIRONMENT` is not used
  as a deployment indicator: it can say `production` inside an editor.
- A fresh cryptographically random `save_load_<24 hex characters>` schema is
  created, containing empty copies of the three application tables. No public
  account/property rows are read, updated, deleted, or copied. Serial defaults
  are replaced with schema-local identity sequences before any insertion, so
  test inserts do not advance the application's sequences.
- All handler queries use a dedicated real pool with `search_path` set to that
  schema **without a public fallback**. The harness asserts pool identity and
  active schema before importing handlers. Fixtures have random session tokens
  and exist only in that schema.
- Uses at most 10 handler connections (matching the app's default pool size)
  plus 2 observer/setup connections. Statements time out at 5s, lock acquisition
  at 3s, client queries at 8s and connection acquisition at 5s.
- Bounds: **2–60 players**, **5–120 seconds**, **1000–5000ms** save interval.
  Only integer `--players`, `--seconds`, and `--interval` arguments are accepted.
  The 60-player ceiling matches the sync response's nearby-player limit;
  it is not a promised production concurrency limit.
- The timed workload stops after its finite tick count, with a duration+90s
  overall stop budget for setup, requests and verification. Interruptions stop
  new requests; outstanding workers are drained before cleanup.
- Cleanup drops **only the exact schema created by this process**. There is no
  prefix-wide deletion, account-name matching, truncation or cascade against
  application tables. Creation never uses `IF NOT EXISTS`, so a collision
  cannot grant ownership of an existing schema. Cleanup is verified by querying
  the namespace catalog. Successful and assertion-failed runs both clean up.

Avoid running alongside other benchmarks, schema pushes, or heavy editor work.
The database and CPU are shared development resources even though data is
isolated. Start at 8 players; try 30 next. At the default cadence those represent
8 and 30 primary sync requests/second, before property traffic, deliberate stale
requests and verification reads. Every fifth tick adds a racing property request
and a serialized collection; every third adds two stale requests. Each tick has
at least one join/readback, so this is deliberately heavier than timer saves alone.

For a fixed player count, 30–120 seconds is useful for detecting sustained
contention; 5 seconds is only a smoke test. The generator includes 60 idle-engine
frames per elapsed second in each save journal, conservative cash/item
transfers, and a real garage deposit. It is **not** a worst-case heist, traffic,
combat, large-inventory, slow-client or long-unsaved-session benchmark.

## Assertions

- Seeded cash, inventory and an existing garage vehicle are unique to each
  fixture. A stopped active vehicle is seeded through privileged DB runtime
  metadata, then deposited using the ordinary journaled garage command.
  No client snapshot is trusted to grant assets.
- Two different players race to purchase one building: exactly one deed and
  one deduction. Each player also buys a separate property and installs a lab,
  checking exact costs and revisions. Lab fixtures are aged only in the
  isolated schema to exercise bounded real product collection.
- Players submit staggered periodic syncs concurrently. Every fifth tick races
  sync against `collect` or `collectAll` at the same revision: exactly one
  commit, and the loser must return `409 SAVE_CONFLICT`.
- Deliberately stale **both sync and property** requests must return
  `409 SAVE_CONFLICT`; readback must show no revision or state mutation.
  There is no automatic rebasing of rejected gameplay.
- After every committed operation and rejected batch, join and direct SQL
  reads check the entire expected gameplay snapshot and revision. Independent
  final accounting checks cash minus purchases/labs, exact transferred cash
  and copper, conserved inventory, original and newly deposited garage assets,
  and all collected product. Any unexpected HTTP status, lost write,
  double deduction/credit, missing garage deposit, season change or missing
  cleanup fails the run.

## Measurements and interpretation

JSON reports are written under ignored
`generated-artifacts/save-load/save_load_<run id>.json` and printed to stdout.
They contain no tokens or connection strings.

- `latency` / `statuses`: all handler calls, including setup, readbacks and the
  lock probe, grouped by route and HTTP status.
- `load.latency` / `load.statuses`: timed periodic workload only. Compare
  successful syncs and property calls separately from deliberately rejected
  requests. Latencies include pool waiting, not just SQL execution.
- Each latency group has count, p50, p95, p99 and maximum in milliseconds.
  `load.scheduleLag` measures how late ticks actually started relative to
  their intended schedule. Large lag indicates generator/handler saturation;
  low latency alone does not establish capacity if saves are falling behind.
- `lockWaits`: an observer polls `pg_stat_activity` about every 25ms, filtered
  to this run's handler pool, counting `wait_event_type='Lock'`. A calibration
  transaction holds one test player's row while a real sync queues, releases
  it immediately once the observer sees a wait (within 2s), and asserts that
  the sync subsequently commits. This proves the observer works. No permissions
  or missing observations are silently treated as zero contention.
- `waitingSamples` is the sum of waiting connections across samples, **not**
  the number of blocked queries. `maxWaitingConnections` is peak sampled
  occupancy. `episodes` approximates contiguous observed per-backend waits
  from first observation until the first nonwaiting sample. These measurements
  are coarse, subject to polling/query/event-loop delays, and miss short waits;
  they are **not exact lock-acquisition timings**. They include the artificial
  calibration wait, so a nonzero count does not by itself indicate contention
  in normal traffic. Pool waits are reflected in latency, not PostgreSQL locks.
- `passed` and `cleanup` must both be true. This test reports measurements,
  rather than asserting an arbitrary machine-independent latency threshold.
  Compare reports on equivalent hardware; do not infer a production player
  limit from a development pass.

### Verified development sample

Sequential 30-second runs in this workspace, with 1000ms cadence and the
10-connection handler pool, produced the following timed-workload measurements:

| Players | Successful syncs | Sync p95 / p99 | Successful property calls | Property p95 | Tick-start lag p95 |
| --- | ---: | ---: | ---: | ---: | ---: |
| 8 | 219 | 26.1 / 36.8ms | 69 | 17.8ms | 0.4ms |
| 30 | 813 | 257.2 / 416.3ms | 267 | 160.9ms | 16.6ms |

Sync success counts exclude ticks whose racing property action won instead.
Both runs completed every invariant and cleanup check. The observer saw a peak
of 1 and 4 waiting database connections respectively, including calibration and
deliberate same-player races. Approximate maximum observed wait episodes were
29.9ms and 226.8ms; those are sampled occupancy measurements, not exact SQL lock
timers. The 30-player run's maximum tick-start lag was 137.4ms. These results
support using **8–30 players as useful development test sizes**, not a release
capacity guarantee. The optional 60-player ceiling was not capacity-qualified.

A separate two-player run interrupted with SIGTERM during active traffic
exited unsuccessfully as expected and verified removal of its temporary schema.
The pure safety tests, TypeScript check, existing save-queue tests, and lint
checks for the new test files also passed.

## Interrupted or failed runs

Ctrl-C/SIGTERM requests graceful cleanup and exits unsuccessfully. Do not use
`kill -9`: forced termination, a database outage or machine shutdown can prevent
any cleanup code from running. A failed run writes a report when possible;
inspect its `cleanup` result and rerun after resolving the failure.

If a forced termination leaves a schema behind, inspect the database namespace
catalog and identify the **exact** run-owned schema from that run's output or
process context. Remove only that verified schema using the development database
tools. Never bulk-drop a prefix, delete public accounts, or point this harness at
production to clean anything up. Reports are local generated artifacts and should
not be committed or published.
