---
name: Browser graphics testing in Nix
description: How to run signed-in mobile browser/WebGL checks reliably in this Replit environment.
---

The Chromium downloaded by Playwright may fail at launch here because a Nix
shared library is absent, even after the browser download succeeds. Use the
Nix Chromium package as Playwright's executable instead.

**Why:** The downloaded headless binary failed on `libglib-2.0.so.0`; the
Nix-provided executable launched successfully with WebGL software rendering.

**How to apply:** When testing mobile rendering or signed-in game flows, run
Playwright against Nix Chromium. Keep the browser download cache and any
screenshots out of Git and deployment artifacts.

Headless Chromium here can start Web Audio even with a restrictive autoplay
flag. Do not treat a headless autoplay-policy flag as proof of mobile blocking.

**Why:** Restrictive flags and disabling automation exemptions still produced a
running context before interaction.

**How to apply:** Verify permitted autoplay with real audio output; verify
blocked/retry handling with controlled unit tests, and leave real phone policy
validation to physical-device checks.

The Nix Chromium test browser can show missing-glyph boxes for emoji while the
managed preview screenshot browser renders those same icons correctly.

**Why:** The two browser environments have different font availability; this was
observed on the same unmodified controls and login page.

**How to apply:** Do not remove or redesign controls solely because the Nix test
screenshot contains emoji boxes. Compare with the managed preview and verify
actual target-device rendering separately.

Software WebGL renderer initialization can take seconds. An animation frame's
timestamp can predate a `performance.now()` sampled during that initialization,
so the first computed frame delta can be negative.

**Why:** Reload/reconnect browser checks exposed negative simulation time without
any browser exception; this can invalidate tests that wait for positive game time.

**How to apply:** Keep simulation deltas nonnegative and use Low graphics for
functional browser tests. Reserve higher graphics settings for rendering checks.
Input journals must record the normalized delta, not the raw frame timestamp
difference: otherwise the server can reject a frame that local physics safely
treated as zero.

Multi-tab headless Chromium checks can throttle a background game's timers even
when Playwright interacts with its controls.

**Why:** A save-retry check intermittently observed no periodic retries while the
other tab held foreground focus; explicitly foregrounding the playing tab and
disabling background timer throttling made the check reliable.

**How to apply:** Bring the game tab to front before asserting timed retries.
Use Chromium's background-throttling flags when both tabs must keep their timers
running; do not infer broken retry logic from a background-tab timing assertion.

For isolated purchase checks, prefer normal password login over clicking the
first auto-resume welcome response. Keep full browser reconnect testing separate
from transaction-rule tests, and do not treat a page close as an acknowledged save.

**Why:** Development auto-join responses can arrive twice, and a pagehide beacon
can still commit after a replacement document fetched its session. Commerce
browser checks encountered intermittent save conflicts across these lifecycle
transitions, despite successful individual transactions and API persistence checks.

**How to apply:** Use stable session/revision fixtures for API assertions. For
browser lifecycle checks, capture the actual conflicting responses and old/new
writers; never work around a conflict by rebasing a rejected snapshot.

Opening two simultaneous SwiftShader game worlds can stall the browser main
thread longer than the application's request deadline during shader startup.

**Why:** A committed save response can go unacknowledged during the stall; the
next attempt correctly reports a stale-save conflict. That is different from a
trade or persistence defect and should not be fixed by weakening app safeguards.

**How to apply:** In multi-player browser harnesses only, allow longer request
deadlines and reduce rendering of scenes covered by paused social panels.
Continue testing real API concurrency separately at normal deadlines.

Test canvas pointer interactions and HUD layout independently of software WebGL
and save lifecycles when diagnosing UI behavior.

**Why:** A real phone reported an update-depth error during map panning, while
full-game headless checks also encountered unrelated slow graphics and save
conflicts. The same full-game failures can obscure otherwise working HUD and
joystick changes.

**How to apply:** Exercise the actual component under React StrictMode with
touch drag, stationary pointer events and periodic parent renders. Keep
canvas-only view changes separate from React commits; a redraw effect should
not synchronously schedule another render.

Do not use the final `renderer.info.render` snapshot as a whole-world rendering
budget when postprocessing is enabled.

**Why:** EffectComposer's fullscreen passes reset the renderer counters, so the
last reported draw/triangle counts can describe only the final screen pass.
Comparing those numbers to a direct-render quality tier gives false results.

**How to apply:** Collect counters across all passes explicitly for rendering
budgets; keep batching assertions separate from physical-device performance
measurements.

Standalone browser component harnesses do not necessarily use the application's
JSX compilation settings, even when the real application works correctly.

**Why:** After the workspace port, a directly bundled character-preview fixture
failed with "React is not defined" while the same component worked in the actual
game. The harness inherited different JSX settings from its working directory.

**How to apply:** Keep isolated harness compilation consistent with the host's
automatic JSX runtime. Inspect fixture runtime errors before treating a missing
control in an isolated document as a gameplay regression.

Do not require a continuously running game to have no unsaved changes in order
to prove that autosaving or a transactional overlay succeeded.

**Why:** A signed-in purchase/reload check observed fresh clock and energy changes
immediately after each acknowledged save. Waiting for a permanently clean state
misclassified an unpaused, successfully saving game as broken.

**How to apply:** Confirm the captured transaction's acknowledgement, persisted
assets and absence of a blocked writer. A paused purchase dialog can wait for a
clean acknowledgement; after it closes, allow ordinary new gameplay changes.

The hosted browser tester starts the game on HIGH graphics, and a single
SwiftShader game then stalls the page for longer than the 10s save deadline,
which ends in a SAVE_CONFLICT "Reload required" screen. Even on Low, a
single game stalls for 6–10s in this environment.

**Why:** In December 2026, a phone-size hosted test hit repeated single-tab
conflicts on HIGH. A local Nix Chromium run on Low (with `tweaker_quality`
preset in localStorage before load) saved cleanly, with 21 of 21 saves returning 200.

**How to apply:** Preset `localStorage.tweaker_quality = "low"` before the game
loads in any browser test. Do not treat a HIGH-graphics conflict in the test
browser as a phone bug unless it reproduces on Low or on a device.
