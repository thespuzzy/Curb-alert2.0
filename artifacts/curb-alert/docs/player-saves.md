## Server-verified gameplay

Snapshots are consistency checks, not authority to grant cash, inventory,
upgrades, lab product, mission rewards, or vehicles. The browser journals
movement frames and a fixed vocabulary of gameplay commands. Under the player
row lock, the server resumes its saved simulation, replays those inputs using
the same engine and random stream, and compares the resulting state with the
snapshot. Only the replay result is committed.

- Loot tables, chances, prices, capacity, penalties and mission rewards are
  shared with the existing engine; there is no alternative server reward table.
- Commands refer to server world IDs, never arbitrary item rewards, vehicle
  objects, dealer prices or heist loot quantities. Targets are resolved by the
  server. Trades require real source assets and transfers conserve their source.
- Active simulation time is bounded by elapsed server time with a small saved
  jitter allowance (at most five minutes of catch-up). A request is limited to
  20,000 inputs. A frame is charged at least 1/240 second, so zero-duration frames
  cannot provide unlimited spawn rolls. Longer unsaved sessions must remain
  within these limits; they are not automatically rebased after rejection.
- The server-owned random stream, world entities, heist, active vehicle and
  cooldown runtime are saved alongside the revision in JSONB. They are never
  imported from snapshot fields. Reads of older saves bootstrap this runtime
  without deleting or revaluing existing assets.
- Property actions replay pending gameplay first, then check affordability and
  deduct from that verified balance in the same transaction. The browser pauses
  gameplay commands until a property response arrives, preventing a pending
  deduction from changing the meaning of later inputs.
- `422 INVALID_GAMEPLAY` rejects the entire write, including any pending property
  mutation. The browser stops saving and requires a reload, just as with a stale
  revision. This is deliberately not a retry with a new revision.
- Test scenes that need cash, items or a different location must use a trusted
  database fixture before loading the session. Editing browser state is now a
  tampering test, not a valid way to set up persistence tests.

# Player save conflict policy

- Each player has a monotonically increasing save revision stored as server-only
  `_saveVersion` metadata in the existing state JSONB. Legacy saves start at zero;
  reading them does not rewrite progress or require a schema migration.
- Login/register/join return `saveVersion` separately from gameplay state.
  Sync and every property action must submit that exact version. Missing, invalid
  or stale versions get HTTP 409 `SAVE_CONFLICT` and cannot change any saved field.
  Old cached clients must reload; unversioned writes are not accepted even on
  legacy saves.
- The version comparison, snapshot update, position and revision increment share
  a player row lock. Property purchases, lab construction, collection timestamps,
  deductions and product credits share the same transaction. A season reset
  increments the revision under that lock too.
- The browser serializes sync/property operations and coalesces timer/interaction
  syncs. A property response applies its cash/product delta before the next
  snapshot is captured. No gameplay rates, prices, capacity or rewards change.
- Conflicts stop that tab's writes and simulation and require a reload. They
  never automatically resubmit a stale snapshot with the newer revision. The
  first transaction accepted at a revision wins; uncommitted changes in the
  losing tab are discarded on reload rather than merged or duplicated.
- Pagehide sends a versioned best-effort beacon only when the queue is idle.
  If a request is pending, its last acknowledged snapshot takes precedence;
  unsaved changes after that snapshot may be lost on exit. Duplicate/stale
  beacons cannot overwrite newer saves. A BFCache restore reloads the session
  because a beacon has no acknowledgement.
- The HUD keeps save/connection failures visible while the one-second sync loop
  retries. HTTP errors (including non-JSON error pages), invalid revisions and
  requests exceeding ten seconds are failures, not acknowledgements. An outage
  produces one warning and a successful retry produces one recovery notification.
- Expired authentication keeps the running game visible with a not-saving warning
  rather than silently discarding local progress. Intentional logout pauses play,
  waits for sync, and saves again if changes postdate an in-flight snapshot.
  If acknowledgement is still missing, players must confirm possible progress
  loss or cancel logout and keep retrying. Tab conflicts still require reload;
  no automatic revision rebasing or local draft recovery is performed.

Checks (running development server and database required for API/browser tests):

```
npm run test:saves
npm run test:replay-compatibility
npm run test:replay-compatibility-browser
npm run test:saves-api
npm run test:saves-browser
npm run test:trash-browser
```

For bounded concurrent-player save/property traffic, stale-revision checks and
sampled database lock waits, see [the development-only load test](save-load.md).
It uses an isolated temporary schema; never run it against a production database.

## Gameplay update compatibility

Save revisions and gameplay compatibility versions serve different purposes.
Revisions serialize writes; compatibility IDs describe what those writes mean.
`src/lib/game/replay-version.ts` defines:

- **Protocol**: bump when changing input vocabulary or encoding.
- **Rules**: bump for any deterministic gameplay change: engine behavior, loot,
  prices, world generation/IDs, timing, random algorithm or random-call order.
  Rendering-only changes that do not affect replay need no bump.
- **Runtime**: bump when changing persisted runtime fields, meanings or shape.

Session simulation metadata contains the protocol/rules pair and runtime version.
Every sync, property request and unload beacon sends the browser bundle's
protocol/rules pair separately from the player snapshot. Both must match the
server before inputs are interpreted. Missing, older, newer and malformed
versions return `409 CLIENT_REFRESH_REQUIRED`. This is a compatibility check,
not proof of authority: matching versions still require server-owned replay and
snapshot comparison. No submitted `_simulation`, random seed or runtime is used.

There are two safe historical migrations today:

1. Saves without `_simulation` bootstrap a deterministic world from the server's
   player ID and timestamp, retaining all economic state and the existing revision.
2. Complete unversioned runtimes from the identical pre-versioning engine gain
   explicit current IDs without changing the RNG stream, clock/allowances,
   dynamic vehicles and active references, heist/loot flags or cooldowns.

Migration is a pure read. Login/join do not rewrite state, timestamps or revisions.
Only the next verified transaction persists the migrated runtime with its normal
single revision increment. Simultaneous tabs retain the normal first-write-wins
policy; migration never rebases or merges their snapshots.

Unknown versions (including versions from a newer server after a rollback),
partial version tags and incomplete runtime shapes return
`409 SAVE_RUNTIME_INCOMPATIBLE` on session reads and writes. They are not reset,
reseeded or allowed to use the client's replacement runtime. The saved economic
state, position, revision and property data stay untouched. Refresh reconnects to
the current server; if the error persists, a compatible server or an explicit
server-side migration is needed. Refreshing alone cannot convert an unknown save.
The browser retains its device token on this error.

For future updates, add a deliberate migration for each supported old
rules/runtime combination before changing IDs. It must preserve asset provenance
and dynamic references, or block that format until it can be handled safely.
Do not relabel an old runtime as compatible just to get past the check, and do not
drop active heists/vehicles or reset the random stream as a fallback.

When a running client is rejected, its save queue freezes, gameplay pauses, no
inputs/revision are acknowledged, property deltas are not applied, and queued
requests and unload beacons are suppressed. The existing reload dialog displays
the server's compatibility reason. Reload obtains the last committed session;
uncommitted old-build inputs are deliberately not merged or retried.
