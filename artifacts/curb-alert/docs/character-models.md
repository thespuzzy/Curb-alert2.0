# Character shapes and accessory fit

The shared `avatar3d.ts` factory supplies the character creator, local player,
remote players, pedestrians, dealers and police. Saved Look values and gameplay
height, camera, movement, collision and interaction rules are unchanged.

## Visible changes

- Connected rounded torso/shoulders, trouser seat, shaped sneakers, seated eyes,
  eyelids, curved brows/smile and fitted hair/facial hair.
- Clothing details follow the actual torso surface rather than guessed offsets.
  Tucked shirts end at the trouser waist; their seat and single belt meet the
  shirt without passing through it. Hoodies/jackets drape over the waist.
- Hat crowns use the head profile, with a high front edge and lower nape.
  Backwards caps reverse the brim without putting the crown's low rear edge
  across the face. Hat-visible hair stays off the forehead. Hoodie hoods stay
  down regardless of headwear.
- Glasses sit ahead of the eyes/nose with arms reaching the ears. Necklaces
  follow the collar/chest. The police badge sits on the shirt rather than
  floating well ahead of it.
- `AvatarParts.backItem` is the selected sack/backpack volume, with its growth
  origin on the body attachment plane. Fixed straps are separate. Selecting
  no back accessory creates no bag.

## Gameplay integration and ownership

The local renderer now uses the same selected back accessory as the creator
and remote characters. `setWornCarryLoad` grows only that bag, preserves its
attachment/straps and updates the existing cart contents. Capacity upgrades
continue to change inventory capacity, not the selected cosmetic bag.

Geometry and materials remain cached shared art. Batching preserves animated
limb and bag pivots. Per-character teardown releases only instance-owned merged
geometry, while collection/cart art is disposed separately, including unused
legacy bag resources. No downloads, model assets, packages or database changes
were introduced. Renderer, avatar and carry modules are mirrored in API legacy
sources as required by migration parity.

## Verification

- The complete 203-test suite and TypeScript check passed.
- After the final waist-intersection correction, all 14 affected avatar-fit,
  carry-art and city-art checks passed again, including a new physical-bounds
  regression across both genders and all three builds. TypeScript passed again.
- Checks cover all saved customization choices, resource ownership, mesh and
  triangle budgets, hat/brow clearance, cap orientation, glasses, selected/absent
  bags, growth after batching, fixed straps, and the shirt/trouser seam.
- Front/rear three-quarter renders were inspected for nine combinations,
  including male/female, all builds and every hat type. The ignored development
  harness renders the actual shared game models; it has no login bypass, API
  requests or player data and is excluded from publishing.
- Signed-in full-world gameplay and physical Android/iPhone frame rates were
  not retested for this purely visual change.
