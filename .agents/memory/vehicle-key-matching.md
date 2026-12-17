---
name: Vehicle key matching
description: Why found car keys are model-specific rather than universal or tied to an individual spawned car.
---

Car keys deliberately match a vehicle model. They are neither universal keys nor
keys tied to one temporary vehicle spawn. The UI should state “matching model keys.”

**Why:** The existing game recreates street vehicles locally when players move
or reconnect. Keys bound to temporary spawn IDs would stop working unexpectedly
after those vehicles disappear. Model matching keeps found keys useful between visits.

**How to apply:** Preserve model-specific matching when adding vehicles or loot.
If the game later gains persistent, shared vehicle identities, revisit this
decision before switching to keys for individual cars.
