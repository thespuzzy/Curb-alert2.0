---
name: Replay compatibility tradeoff
description: Why incompatible runtime must fail closed instead of dropping transient state.
---

Treat persisted gameplay runtime as part of asset provenance, not disposable
world decoration. Do not recover an unknown runtime by resetting its heist,
vehicle references or random stream.

**Why:** A retrieved vehicle may no longer exist in the garage; heist loot may
already have been credited. Dropping the runtime can lose vehicles or regenerate
loot. Blocking until a compatible server or explicit migration is available is
safer than apparently successful recovery that changes earned progress.

**How to apply:** For future gameplay updates, preserve the exact historical
rules identity of unversioned saves. A compatibility-ID bump is not itself a
migration. Supporting an old format requires a deliberate provenance-preserving
conversion; never relabel it using whatever IDs happen to be current.
