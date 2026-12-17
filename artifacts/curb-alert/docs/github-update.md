# GitHub game update

## Source and import boundary

The user selected the code in `thespuzzy/curb-alert-1.2` and approved importing its
update patches rather than replacing this workspace. That repository contains
`fix-movement-and-camera.zip`. The archive includes both the resulting client
source and three patches based on the earlier `thespuzzy/curb-alert` snapshot.

Imported areas:

- Free movement stick, distance-based right-side swipe look, eased chase camera.
- Smoothed walking and speed-aware steering/pedals, including hold-Brake reverse.
- Procedural character limbs, tents, bins, tree foliage, architectural materials,
  vehicle finishes, outdoor lighting, and quality-tiered postprocessing.
- Matching game-module copies on the API side for migration parity.

The workspace entry points, real API handlers, database/schema, online save
transport, and Expo host were retained. In particular, the archive's standalone
`src/preview/offline-api.ts` adapter and its entry-point import were **not**
imported. The actual game continues using the real server and existing accounts.

The archive's package/version fields are standalone-preview metadata, not an
Expo SDK upgrade or a new database format. No database migration, reset, remote
GitHub overwrite, or publishing operation is part of this import.

## Verification

- `pnpm --filter @workspace/curb-alert test`: 168 passing checks, including
  migration parity and server replay of eased walking and assisted driving.
- `pnpm --filter @workspace/curb-alert typecheck`: passed after declaring the
  PostgreSQL types directly instead of inheriting a different root version.
- Mobile host: all six existing checks and its TypeScript check passed.
- `pnpm --filter @workspace/curb-alert test:saves-api`: passed the real-server
  save/reload, migration, stale-writer rejection, provenance and transfer checks
  using isolated test accounts.
- Both web and API workflows restarted successfully; `/api/healthz` returned OK.

A signed-in 390×844 browser session loaded the updated world and captured a
visible, non-black scene without a startup graphics error. Software WebGL was
too slow for the full touch/save-reload/quality-cycle journey to finish. An
earlier fixture attempt recorded a 409 save response without its body, so that
attempt is inconclusive, not a passing browser persistence check. The separate
real-server save regression suite passed; physical-phone touch and performance
remain unverified.

The API's standalone TypeScript check still reports errors in existing request
body typing and browser-only mirrored modules, plus an unbuilt shared declaration.
The API workflow builds and runs; this is not a claim that the full workspace
TypeScript check passes.

Older standalone browser scripts that expect a continuously turning floating
right joystick or no portrait look zone need to be updated for the new swipe
contract. They are separate from the passing `*.test.cjs` suite.

Physical Android/iPhone rendering speed and native touch/lifecycle behavior have
not been measured by these checks. HIGH adds an ambient-occlusion depth/normal
pass; MEDIUM retains the improved scene materials without that pass.

## Uploaded gameplay expansion

The user then supplied `fix-movement-and-camera_(3)_1796104924711.zip` and chose
**Weapons, custom cars, street events**, not the archive's new mission content.
The approved expansion was merged into the existing game and mirrored API rules:

- Pawn & Chop armories sell six weapons and ammunition; Inventory equips owned
  weapons, and safe storage moves only rounds the character actually owns.
  Equipped weapons render in hand; supported one-handed firearms allow drive-bys.
- Custom Bay is available at Pawn & Chop and owned garages, including Casper's.
  Paint/finish, wheels, spoilers, stripes, underglow, tint, license plates,
  performance upgrades and repairs carry through active cars, garage storage and
  retrieval. Other players receive acknowledged paint, customization and weapon
  appearance from the actual sync endpoint.
- Deterministic cash spills, supply crates, free rides and police crackdowns have
  timed HUD guidance and world markers. Events and their timers persist as part
  of the authoritative runtime; collected rewards cannot reappear after reload.

The archive's extra missions, local-only rival damage/bounties, race payouts and
crew reward grants were excluded. Existing missions, friends and trading remain;
the offline-preview API and entry point remain excluded. The current replay
identity was advanced deliberately, with a provenance-preserving conversion from
the preceding runtime: car identities, heists, existing event state, random
stream and economic balances are not reset. Old clients are told to refresh.
No database/schema migration or production data edit was needed.

Expansion verification:

- Existing 168 unit/rule/parity checks and 17 focused expansion checks passed.
  The new checks cover
  economic replay, old-character defaults, upgrades/repairs, event reloads,
  duplicate-reward prevention, prior-runtime conversion and excluded commands.
- The real-server save suite passed armory/ammo purchases, firing, ammo storage,
  custom-car storage/retrieval/reload and one-time event payout, followed by all
  existing save, property, garage, heist, trade and stale-writer regressions.
  Only exact, generated test-account IDs were cleaned up.
- Custom Bay now owns its pause state for all entry points and waits for its own
  save acknowledgement; a pending or blocked save is displayed rather than
  silently closing as if the purchase were safely saved.
- A signed-in 390×844 browser journey bought a Pearlescent finish through the
  Garage, received a successful save acknowledgement, reloaded, and found the
  finish selected with the correct cash deduction. Opening/closing the bay
  paused/resumed the engine correctly. The journey recorded no JavaScript errors
  or unsuccessful sync responses. The exact generated account was removed.
  This does not validate physical-device performance, every mod-shop entry point,
  or the network-failure display branch.

## Full uploaded game and required accounts

The subsequent `fix-movement-and-camera_(5)_1796116609864.zip` was approved as a
**full update with accounts required**, superseding the earlier limited expansion
scope above. The uploaded static preview's automatic Guest creator, fetch
interceptor, fake peers, browser-only crews and unilateral reward commands are
not shipped.

- Real account registration and sign-in remain on the existing database.
  Passwordless device-owned characters must set a password before playing;
  their identity and saved assets are retained. Invalid sessions cannot create
  replacement guest characters.
- New Street Crews are shared database records with unique names/tags, real
  member accounts, invitation acceptance, open/invite/closed recruitment, roles,
  deposits, treasury perks, kicking and disbanding. Economic mutations use the
  existing acknowledged writer, gameplay replay and row-locked transactions.
  Blocked players and disabled invitations are respected.
- Street Rivals provides actual player handoffs, opt-in shared checkpoint races
  and verified weapon combat. Race results and strike receipts are shared,
  server-owned records. A strike must exist in replay, be recent, face the
  target, pass distance/sight checks and not have been spent on another player.
  Client `playerOp` reward grants and simulated rival driving remain forbidden.
- Multiplayer contracts, armed takedown missions and car-modification missions
  are enabled. Multiplayer contracts count city-wide; existing district progress
  and completed missions are retained.
- Six additional deterministic street events include curb flash drops,
  checkpoint sprints, muggings, wallets, speed traps and dealer drops. Active
  events, checkpoints, event curbs, deadlines and cooldowns survive reconnects.
  Walking cannot complete a vehicle checkpoint, and a despawned mugger cannot
  produce a takedown reward.
- The six orientation lessons retain their required server-backed sequence,
  enriched with safe practice widgets. New characters then get saved,
  non-skippable live training for walking, camera look, scavenging, combat,
  driving and Menu. Rewards are journaled once per completed step. Returning
  established characters are not enrolled again. Reviewing lessons cannot grant
  additional rewards.

The rule identity changed deliberately, with migration from the preceding
release that preserves committed cars, heists, events, balances and RNG.
Database reconciliation added crew and street-session tables only; no player
reset or production-data edit was performed.

### Conflict behavior

Another player's hit, a crew perk unlock or removal can change an existing
character's authoritative state. Their stale writer must refresh rather than
rebase an old economic snapshot. The Street Rivals and Crew screens explain this
reload requirement. This favors preserving inventory and transfer correctness
over seamless real-time combat state reconciliation.

### Verification

- All 195 unit/rule/parity checks passed, including ten new training, event,
  migration and account-entry regression checks.
- `tests/full-update-api.cjs` passed real-account enforcement, passwordless
  recovery without loss, shared invitations/membership/roles, treasury/perks,
  stale and concurrent spending rejection, handoff cooldowns, replay-proven
  combat, duplicate-hit rejection, shared race consent, verified finishes and
  one-time race rewards. Generated account/crew fixtures were removed.
- The existing `test:saves-api` suite passed armory and custom-car persistence,
  old-runtime migration, unknown-format preservation, consumption, transfer,
  property, garage, heist, concealment and monthly-reset regressions.
- Web TypeScript and shared-library code generation checks passed. Web and API
  managed workflows started successfully after the integration.
- A signed-in 390×844 browser journey passed registration/character creation,
  all six orientation lessons, live training visibility without Skip, securing
  a passwordless device-owned character, a $250 crew registration and reload
  persistence with the correct $750 remaining balance and boss membership.
  Exact generated test account and crew rows and the credential file were
  removed afterward. No page exceptions were observed.
- Some SwiftShader game entries observed a save commit whose response took
  longer than the client's request deadline; the subsequent stale request
  correctly received a reload-required conflict. Other low-quality entries and
  the final crew reload had clean sync chains. Real-device reproducibility and
  physical-device frame rate remain unverified. Save-conflict protection was
  not weakened to hide this.
