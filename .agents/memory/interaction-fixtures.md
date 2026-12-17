---
name: Interaction fixtures
description: Why browser scene fixtures must confirm the intended target before interacting.
---
Browser fixtures beside a building should assert the resolved interaction target
before triggering an action.

**Why:** A pawn-shop purchase fixture positioned outside its door instead selected
a nearby dumpster and collected loot. Being near a door does not establish which
action the game will resolve, and incidental collection can invalidate later
inventory assertions.

**How to apply:** Choose a valid scene position where the intended door is the
resolved target, then assert that target before interacting. Do not bypass target
selection or relax replay validation to make a commerce test pass.
