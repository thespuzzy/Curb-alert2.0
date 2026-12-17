---
name: Merging uploaded game versions
description: How to fold a user-uploaded Curb Alert zip (standalone Next.js repo) into the workspace, and what usually breaks afterwards.
---
The user periodically uploads a new standalone version of the game as a zip. Merge it 3-way (previous upload as base, new upload as theirs, workspace as ours) so workspace-only fixes survive; never copy the upload's Next.js package/config/tsconfig, error page, mobile host or api-zod copy over the workspace.

**Why:** the workspace runs the game on Vite + Express with byte-identical client/server gameplay copies; the upload is the old Next.js layout and lacks workspace fixes.

**How to apply:**
- After merging, mirror the game/server/db/api folders to the API server's legacy copy and register any new API route in the Express adapter.
- If the API typecheck fails on missing generated types, the shared api-zod declarations are stale: rebuild them with `tsc --build` on that lib rather than editing code.
- Upstream rule changes (e.g. lock-pick pins, the separate training yard gating properties) break workspace-only tests that are not in the upload; update those tests to play the new rule honestly or use trusted DB fixtures, never weaken the game rule.
- The older `*-browser.cjs` tests predate the tutorial redesign and the replay protocol; they fail independently of any upload.
