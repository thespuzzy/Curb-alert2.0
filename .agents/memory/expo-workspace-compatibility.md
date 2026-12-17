---
name: Expo workspace compatibility
description: How to interpret Expo checks when upstream recommendations outrun the workspace's package release-age protection.
---

Do not bypass the workspace's npm package release-age protection just to match
Expo's newest online compatibility recommendations.

**Why:** The online SDK matrix can recommend package patches still younger than
the enforced release-age window, while the installed SDK's own bundled-module
matrix accepts the mature versions. This can make an automatic online fix fail
without indicating that the currently installed SDK bundle is incompatible.

**How to apply:** Compare the installed SDK's bundled-module requirements using
offline diagnostics, align what is safely installable, and report the newer
online recommendation separately. Recheck online before a signed release once
the versions have matured. Passing these checks does not replace native runtime tests.
