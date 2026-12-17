---
name: Replit development detection
description: Avoid interpreting REPLIT_ENVIRONMENT as proof that editor code is a published deployment.
---

Do not use `REPLIT_ENVIRONMENT=production` alone to identify a published app.
It has been observed in this project's editor shell while the app workflow was
not started.

**Why:** Replit's documented deployment indicator is `REPLIT_DEPLOYMENT=1`;
`REPLIT_DEV_DOMAIN` is available in the editor and absent in published apps.
A guard based on the other variable incorrectly blocked development-only checks.

**How to apply:** For development-only tools, require explicit development
opt-in and an editor domain, reject a deployment flag, and independently isolate
all test data. Never treat those checks as permission to substitute a production
database connection.
