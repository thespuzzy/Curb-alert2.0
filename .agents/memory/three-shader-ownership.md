---
name: Three.js art resource and shader ownership
description: Non-obvious cache and ownership constraints when extending shared game art.
---

Shader wrappers must preserve the wrapped material's custom program-cache key,
including captured choices such as lawn versus sidewalk.

**Why:** Three.js cannot distinguish closure values from the callback's source
text. Two ground treatments can silently share the wrong compiled shader unless
their cache identities distinguish those choices.

**How to apply:** When composing material hooks, retain the previous cache key
and add the wrapper's own identity. Do not replace all materials with a common key.

Shared avatar art must survive an individual game renderer or preview teardown.
Only instance-owned merged geometry should be released on appearance changes.

**Why:** Gameplay, wardrobe previews and quality-setting rebuilds reuse the same
module-level geometry/material caches and can overlap in time.

**How to apply:** Preserve explicit resource ownership when changing batching,
previews or graphics-quality recreation; do not dispose cached art per character.

Instancing alone is not a sufficient mobile performance budget for terrain
decals. Tessellated ground effects must use a bounded nearby subset per quality
tier, rather than drawing every building's patch across the whole city.

**Why:** A single batch can still submit hundreds of thousands of off-screen
vertices; disabling culling for shader-conformed terrain makes that cost easy
to overlook.

**How to apply:** Bound instance buffers as well as light counts, reuse them
when selecting nearby scenery, and test that growing the city does not grow
the submitted detail budget. Preserve explicit disposal of owned instance
buffers when changing graphics quality.
