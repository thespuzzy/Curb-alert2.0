---
name: Three.js shadow compatibility
description: Runtime-versus-type compatibility for shadow modes after Three.js upgrades.
---

Use the supported PCF shadow mode rather than PCFSoftShadowMap.

**Why:** With Three.js 0.186, the old enum still type-checks but the browser reports
that it was removed and silently uses PCFShadowMap. A passing TypeScript check
does not establish runtime support.

**How to apply:** Check browser warnings after renderer/version changes. Do not
reintroduce the deprecated mode to request softer shadows; choose a supported
technique and measure it separately.
