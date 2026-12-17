---
name: Gameplay authority and balance
description: Why gameplay uses shared deterministic replay rather than snapshot allowances or separate server reward rules.
---

Keep economic authority in deterministic replay of the shared game rules, not
per-field maximums, reward allowances, or client-reported event counters.

**Why:** Valuable changes include nonlinear mission rewards, random loot,
consumption, death penalties, trades and vehicle/storage transfers. Bounds or
total-value checks can authorize fabricated rewards or duplicate assets, and
separate server reward tables can silently change balance. Replaying shared rules
retains immediate local play while verifying the provenance of changes.

**How to apply:** Any new reward path needs a replayable player intent, never an
arbitrary grant command. Keep cosmetic randomness out of gameplay's random stream.
Persistence tests must seed privileged scenes through trusted database fixtures;
client-side state edits should be used only to verify rejection.

Include consumption and destruction in the protocol, not just rewards or trades.
Check UI callbacks as well as engine methods when tracing state changes.

**Why:** An unjournaled legitimate removal or healing action is indistinguishable
from snapshot tampering and can stop all subsequent saving, even though it creates
no economic value. Likewise, ignored modal input must be filtered before it enters
the journal, rather than relying only on the server to reject it.

Keep camera-relative input mapping outside the shared gameplay rules. Journal
the resulting ordinary world-space input, not the camera orientation.

**Why:** The user requested third-person movement and swipe-to-look, which are
presentation controls. Requiring replay migrations for camera-only changes
would unnecessarily block existing saved games.

**How to apply:** Keep new view modes and camera gestures compatible with the
existing input protocol unless they actually introduce new gameplay rules.

When replay rejects a consumption without enough owned items, filter failed
local consumption attempts before journaling them, not just in the UI.

**Why:** A legitimate failed attempt (empty stack or full health) must not leave
an unverifiable event that prevents subsequent valid progress from saving.
Strict server-side rejection still needs to catch forged or duplicate removals.

**How to apply:** Keep rejected local attempts side-effect-free, and test that
their journal remains unchanged while fabricated replay intents fail closed.
