---
name: World generation stability
description: Rules for adding buildings/shops or random content without shifting saved world identities or replay RNG.
---
- New building types layered onto the generated city must not consume the world RNG (e.g. pick a name from the block coordinates). Every extra roll shifts all later buildings' layout, price and identity, which breaks saved property ownership by building ID.
- Converting an existing building to a new kind changes its identity too; before shipping, check the `properties` table in dev and production for owners of the converted building IDs.
- Anything created inside the replayed simulation (bots, their looks, events) must draw from the seeded game RNG, never global `Math.random`, or server replay rejects/differs.

**Why:** an imported update added gun/mechanic shops that rerolled the city and gave bots unseeded looks; both broke building identity and replay parity.
**How to apply:** whenever adding world content or randomised simulation entities, run the balance-controls building hash and replay-compatibility tests and update the hash only after confirming no owned building changed.
