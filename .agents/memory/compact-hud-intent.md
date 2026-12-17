---
name: Compact HUD layout
description: The user's requested corner layout and character-attached health bar.
---

Keep the circular minimap upper right, vertical zoom controls beside it, compass top center, and health beneath the character. Place unboxed money, numeric energy and save status to the left of the minimap, not below it.

**Why:** The user's annotated screenshot replaces the earlier top-left minimap layout. They subsequently reported that money was hidden and explicitly asked to move it next to the minimap.

**How to apply:** Preserve this reference layout when adding HUD details. Keep map expansion and zoom usable, and save failures visible. Do not restore the bulky cash/status panel.

Remove the Player status box entirely; leave the bottom-right action buttons where they are.

**Why:** After showing the box overlapping HIT/PUNCH, the user clarified that the action buttons are fine and it is the black box behind them they want removed.

**How to apply:** Do not replace it with a moved or collapsible on-screen status box. Keep inventory and logout available through Menu.

Use one movement joystick whenever the phone is vertical; retain dual joysticks
when horizontal. In vertical mode, movement is directional and the camera follows
automatically. Preserve driving pedals and release held input when rotating.

**Why:** The user asked to go back to a single joystick whenever the phone is vertical.

**How to apply:** Apply this within the shared game so it works in both browser
and native hosts. Do not restore the independent right camera touch zone in
portrait or change the horizontal control scheme as part of portrait adjustments.
