---
name: Game audio intent
description: The user's scope for gameplay sound effects and menu-only music.
---

Use sound effects in gameplay, but keep background music in menus rather than during street gameplay.

**Why:** The user asked for “Sound effects and music in the menus.”

**How to apply:** Preserve the menu-only music scope when adding future audio. Do not introduce an in-game background soundtrack unless the user requests it.

Start audio automatically where browser policy permits, with the first normal interaction as the fallback rather than requiring Audio settings.

**Why:** The user requested “Have audio play automatically.”

**How to apply:** Attempt startup on load and on return to the app; retain gesture unlocking for mobile autoplay restrictions. Respect saved mute and volume choices.
