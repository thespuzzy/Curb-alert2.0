---
name: Mobile hosting boundaries
description: Preserve the online game's identity and single save writer when extending its mobile host.
---

Keep the real online Three.js game inside the mobile host, with the same assets,
accounts, saved progress and multiplayer. Do not replace it with a native imitation.

**Why:** The user explicitly required the Android/iPhone app to preserve the actual
game and its appearance, not become a separate companion or new game.

**How to apply:** Keep simulation/economy authority and credentials in the existing
game. The host bridge should only carry lifecycle/readiness, not gameplay snapshots.

External game-preview archives are not replacements for the online application
entry points. Import their intended game updates, not an offline API adapter.

**Why:** The user approved patch-based integration to keep the real API, database
and Expo host. The supplied source also contained a standalone preview that
intercepts API requests locally; copying its bootstrap would disconnect the
visible game from real player accounts despite looking functional.

**How to apply:** Inspect archive bootstrap code and compare update boundaries.
Retain the working online transport, authentication and mobile bridge unless the
user explicitly asks to replace those systems.

Use an acknowledged normal save on temporary backgrounding, not a destruction beacon.

**Why:** A beacon has no response/revision acknowledgement; the save system deliberately
blocks that writer. Using it when the app will resume freezes gameplay or creates
a stale writer. Background and foreground must retain the same acknowledged writer.

**How to apply:** Pause input/simulation/audio on inactivity without rebuilding the
engine. Reserve unload/beacon behavior for genuine page destruction; preserve conflicts.

Use the loaded web theme as the mobile identity source, not unused scaffold tokens.

**Why:** The unused CSS has an Inter declaration and placeholder colors while the
actual game uses Tailwind system fonts. Tailwind 4's OKLCH palette also differs from
older Tailwind hex tables (especially yellow and fuchsia).

**How to apply:** Inspect loaded CSS and convert current rendered tokens to sRGB for
native surfaces. Verify source assets actually exist before promising install icons.

Browser-host readiness must be recoverable, not a one-shot message.

**Why:** A cached embedded game can announce readiness before its parent listener
is attached, while a slow development load can outlive the host's timeout.

**How to apply:** Support a trusted-parent readiness handshake, keep a timed-out
frame alive for late acknowledgements, and offer direct game navigation when a
browser blocks the embedded preview. Never relax source/origin checks.

Use secure Expo deep links for the hosted development server.

**Why:** The Expo development hostname serves HTTPS but does not accept port-80
HTTP connections; an `exp://` link can fail before the game starts. Chat can also
render custom-scheme links as blocked, independently of Expo connectivity.

**How to apply:** Verify the native manifest and its HTTPS bundle URL, use
`exps://` for manual Expo Go entry, and provide it as copyable text rather than
relying on a clickable chat link. Do not treat browser preview as native validation.

Native Expo previews should use Replit's hosted Expo domain unless an alternate
tunnel is demonstrably needed.

**Why:** Expo's proxy URL override takes precedence over a tunnel URL. Also,
ngrok can prepend a long generated DNS label to a Replit private hostname and
fail the DNS 63-character label limit before Metro is usable.

**How to apply:** For the Replit-hosted path, set
`EXPO_PACKAGER_PROXY_URL=https://$REPLIT_EXPO_DEV_DOMAIN` and do not pass
`--tunnel`; validate both platform manifests and bundles over HTTPS. If a tunnel
is needed for diagnosis, use its explicit provider, omit the proxy override, and
check the generated DNS name. Preserve the non-fatal managed login step and never
infer physical-device success from a curl.
