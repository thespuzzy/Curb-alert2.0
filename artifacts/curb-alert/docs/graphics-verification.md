# Cartoon graphics verification

## Scope

Original procedural art was extended across shared player/NPC/remote avatars,
wardrobe previews, cars, bicycles, architecture, street props, trees, curb loot,
lighting and the four illustrated interior types. The visual target is clean
cartoon 3D, not photorealism or a copy of Goal Battle's characters. World layout,
collision data, saved appearance identifiers and gameplay rules remain unchanged.

Environment-only shader cutaways expose the player through tall obstructions;
characters, vehicles, loot, route lines and map overlays are not cut away.
Spatial batching and shared static avatar-part batching offset added detail.

## Repeatable checks

Final results: type checking, 16 unit tests, the complete gameplay/browser suite,
the graphics capture run, and the production build passed. After the portrait
interior reframing and supported-shadow-mode cleanup, the focused art browser
suite passed again with shader/geometry warnings treated as failures. The
restarted preview and health endpoint both returned HTTP 200.

- `npm run typecheck`
- `npm run test:art` — all saved body/hair/facial/clothing/accessory choices build
  bounded articulated avatars, plus cutaway composition, instance attributes and
  preserved limb pivots.
- `npm run test:navigation`
- `npm run test:vehicles`
- `npm run test:game-browser` — temporary account, password login, mobile/desktop/
  landscape layouts, map expansion/zoom/panning, home routing, friends, bicycle
  riding, tiered theft tools, matching keys and persistent garage retrieval;
  then wardrobe save/login persistence, representative facades, four interiors,
  real loot/exit, and camera/quality cycling.
- `ART_ONLY=1 npm run test:game-browser` scopes the latter art checks for faster
  iteration, without replaying the earlier gameplay cases.
- `npm run test:graphics-browser` — controlled day/night scenes and frame samples.
- `GRAPHICS_CHARACTER_ONLY=1 npm run test:graphics-browser` updates the character
  capture without replacing performance measurements.
- `npm run build` — stop development server first, then restart it after build.

Browser tests create and delete only their own temporary users. They require
the Nix Chromium binary for software WebGL; no authentication bypass is used.
The managed preview screenshot verifies the public login route. Signed-in
screens are verified separately by the real-login Playwright tests.

## Container performance comparison

390×844, device scale factor 1, medium quality, Nix Chromium with SwiftShader.
Each scene samples 24 animation-frame intervals after setup. Numbers are rounded.

| Scene | Before median / p95 ms | After median / p95 ms | Before → after FPS |
|---|---:|---:|---:|
| Suburbs, day | 650 / 1,217 | 417 / 800 | 1.73 → 2.50 |
| Downtown, day | 700 / 1,400 | 400 / 817 | 1.60 → 2.45 |
| Downtown, night | 667 / 1,267 | 383 / 683 | 1.70 → 2.93 |
| Industrial, day | 683 / 1,350 | 383 / 733 | 1.56 → 2.75 |

These software-rendered results show a relative improvement in this container,
**not Android/iPhone FPS or a release-performance guarantee**. Real devices,
thermal behavior, native lifecycle and touch operation remain unverified.
The final beanie-fit adjustment changes transforms only, not mesh/shader counts.

The controlled `before` run includes early facial/clothing edits, while city
art, lighting and vehicles were still original. It is not a pristine old-avatar
baseline. Separate earlier gameplay images are retained for historical context,
but have different day/night phases and are not controlled lighting comparisons.

## Evidence

Ignored, reproducible output folders:

- `generated-artifacts/graphics/before/` and `after/`: four scene images,
  character preview and `performance.json`.
- `generated-artifacts/graphics/original-gameplay/`: earlier city/bicycle captures.
- `generated-artifacts/game-checks/`: portrait, desktop and landscape gameplay,
  maps, garage/bicycle/theft tools, saved wardrobe, facade and interior captures.

The imported welcome photo and install icons are still missing. Their known
404s are excluded from browser-error assertions; JavaScript and WebGL errors
are not. In-game missing interior JPG references were replaced with original
SVG room artwork. No store build or deployment was performed.
