---
name: Gameplay camera views
description: First-person option now permitted alongside the default third-person camera.
---

The user now wants a first-person option alongside third person, including while using vehicles. Third person remains the default; do not restore overhead gameplay cameras.

**Why:** The user's newer request for “an option to go first person” supersedes their earlier third-person-only requirement.

**How to apply:** Keep the separate overhead navigation maps. Offer view switching in Menu and remember the new perspective preference; old local camera preferences must not re-enable overhead gameplay. On foot, first-person backward movement must not flip the view. Driving follows vehicle turns until deliberate camera input.

First-person proportions must use the scaled in-world character, not creator-model dimensions.

**Why:** An eye height taken from the unscaled model made the player feel oversized relative to buildings. The user specifically asked to correct that feeling.

**How to apply:** Keep the walking camera at the rendered avatar's eye level, with a matching saddle lift on bicycles. When changing avatar scale, review camera and doorway proportions together; do not enlarge the whole city to compensate for a misplaced camera.

The camera follows behind the player by default. The right camera joystick floats at the initial touch anywhere in open space on the right half and disappears when released. The left joystick moves only forward/backward on foot and steers in vehicles. Do not show a Follow player/recenter button.

**Why:** After requesting a right joystick, the user asked to remove Follow player and have the right joystick act like the left on its half, disappearing when not in use and working all over the right side.

**How to apply:** Keep camera and movement/steering touches independent, and leave map/menu/action/pedal touches outside camera control. Holding the right stick turns continuously; release/cancel/background/menu interruption stops the turn and hides the stick. Small drags inside the deadzone should not enable free look. While following, do not feed the camera's turn back into a held walking gesture; otherwise sideways/backward input can make the player circle or reverse.

The on-foot left joystick must ignore horizontal dragging; the right joystick controls looking.

**Why:** The user explicitly requested left-stick forward/backward-only movement, describing an Xbox controller.

**How to apply:** Constrain both walking input and its thumb visual vertically. Keep vehicle steering and keyboard controls unchanged.

Vehicle input must be relative to vehicle heading rather than map north or the camera's eased heading.

**Why:** Map-relative input feels reversed after turning with a trailing camera. Using an eased camera heading can feed camera lag back into steering while holding forward.

**How to apply:** Convert keyboard and joystick axes before authoritative input recording; keep walking relative to the displayed camera. Do not invert correctly projected walking axes to compensate for a driving issue.
