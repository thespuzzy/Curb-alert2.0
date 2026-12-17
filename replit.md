# Curb Alert

The existing Three.js multiplayer city game, ported without changing its gameplay or player storage.

## Run & Operate

- Start the managed workflows `artifacts/api-server: API Server` and `artifacts/curb-alert: web`. They supply ports and preview routing. Do not run root `pnpm dev` or build manually.
- Web stays at `/`; API stays at `/api`. The server uses `PORT` (currently 8080); Vite uses its artifact-provided `PORT` and `BASE_PATH`.
- `pnpm --filter @workspace/curb-alert test` — all unit/rule checks, including migration parity.
- The original named test scripts are preserved: use `pnpm --filter @workspace/curb-alert test:saves-api`, `test:friends-api`, `test:trading-api`, `test:trading-browser`, etc.
- Standalone checks: `cd artifacts/curb-alert && node tests/tutorial-browser.cjs` (same convention for other tests).
- `pnpm --filter @workspace/db run push` — schema changes in development only; no reset, replacement, or forced push.
- Required env: `DATABASE_URL` — Postgres connection string

## Stack

- pnpm workspaces, Node.js 24, TypeScript 5.9, React 19.2.6, Three.js 0.186.1
- API: Express 5
- DB: PostgreSQL + Drizzle ORM
- Validation: Zod (`zod/v4`), `drizzle-zod`
- API: original Next Request/Response handlers hosted through an Express transport adapter; `NextResponse.json` maps to Node's native `Response.json`.
- Build: API esbuild ESM; web Vite static output (managed artifact commands).

## Where things live

- `artifacts/curb-alert/src/components/`, `src/lib/game/`: original UI and actual Three.js engine/renderer.
- `artifacts/curb-alert/src/app/globals.css`: original styling (not the unused scaffold `index.css`).
- `artifacts/api-server/src/legacy/`: original API handlers, server helpers and gameplay rules. The transport adapter is `src/routes/legacy.ts`.
- `lib/db/src/schema/schema.ts`: unchanged legacy PostgreSQL schema. Runtime retains the original DB connector and existing `DATABASE_URL`.
- `artifacts/curb-alert/tests/` and `docs/`: original tests and notes. Test results/screenshots go in ignored `generated-artifacts/` beneath the web artifact.
- Root `android/`, `ios/`, `capacitor.config.ts`, `mobile-shell/`, `MOBILE_APP.md`: original starter wrappers and reference notes, not validated native builds.

## Architecture decisions

- Keep the existing fetch/save layer rather than rewrite it to generated hooks: authoritative replay, unload beacons, revisions and trading locks must retain their exact contract.
- The legacy source is copied verbatim on both sides for this port. `migration-parity.test.cjs` guards against divergent client/server gameplay and route copies. Future gameplay edits must keep both copies identical or deliberately extract a shared package.
- Original Next page/layout/API files under the web artifact remain reference/test source, not Vite entry points or active server routes.
- The development database initially lacked `friend_requests`; the unchanged imported schema added only that table/indexes/foreign keys. Existing players and their saved state were retained.
- Post-merge setup installs incrementally with pnpm, with no automatic database reset or forced schema changes.

## Product

Accounts, male/female character customization, required new-character tutorial, deterministic city gameplay, inventory, vehicles, properties, missions, lifetime skills, friends and atomic trading/history. Default third-person and optional first-person camera, floating joysticks, pedals, minimap, Menu and audio are unchanged.

## User preferences

This task preserves the existing web product; native Android/iPhone work is separate.

## Gotchas

- Never rebase a rejected stale gameplay snapshot or reset an incompatible replay runtime. Preserve authoritative asset provenance.
- The original archive did not include the welcome hero image or install icons. Their original references remain; restoration is separate work.
- Nix Chromium supports signed-in browser/WebGL tests here; SwiftShader performance is not representative of phones.
- Legacy docs may show `npm run test:...` and paths relative to the old root: run their matching scripts through `pnpm --filter @workspace/curb-alert`, or run standalone tests from that artifact directory.
- Load-test handlers now resolve the actual API artifact. Load tests remain opt-in and isolated; see `artifacts/curb-alert/docs/save-load.md`.

## Pointers

- See the `pnpm-workspace` skill for workspace structure, TypeScript setup, and package details
