# Curb Alert Mobile

An Expo Android/iPhone host for the **actual existing Three.js game**. No native imitation, copied simulation, alternate database, or separate account system is used.

## Run and configure

- Use the managed `artifacts/curb-alert-mobile: expo` workflow; retain its `create-launch login` step. It supports browser, Android and iOS preview consumers.
- Physical-device development uses Replit's secure Expo development domain through `EXPO_PACKAGER_PROXY_URL`, with no ngrok tunnel. The tunnel provider can prepend a long generated DNS label to Replit's hostname and fail DNS validation. To open Expo Go manually, use `exps://` with the current `REPLIT_EXPO_DEV_DOMAIN`; the domain can change between sessions.
- Keep the Expo proxy URL for Replit-hosted preview mode. Do not combine it with `--tunnel`, which would override the tunnel's advertised address. Never add manual Expo CLI login or remove the guarded managed sign-in step.
- Also run `artifacts/curb-alert: web` and `artifacts/api-server: API Server` for development. The browser artifact still owns `/`; mobile is registered at `/curb-alert-mobile/` and uses Expo's separate development hostname. This avoids taking over the browser game.
- Development's script supplies `EXPO_PUBLIC_GAME_URL=https://$REPLIT_DEV_DOMAIN/` unless explicitly configured. This is **not** a release fallback.
- Release builds require `EXPO_PUBLIC_GAME_URL` in the production environment. The public production endpoint was obtained from deployment metadata, not guessed: `https://mobile-open-world-crime-simulatorzip.replit.app/`. That non-secret production setting has been configured. Never put passwords, session tokens or credentials in an `EXPO_PUBLIC_*` variable.
- Missing, non-HTTPS, credential-bearing, or development release URLs show a visible configuration error. Rebuild after changing public configuration; Expo embeds these values in the bundle.
- The game service must include the mobile lifecycle/readiness bridge from this change before distributing release builds. The previously published game predates this bridge; this branch does **not** publish or modify the running production game. A nonresponsive/older service shows retry rather than silently presenting an unverified host.

## Behavior and boundaries

Native uses `react-native-webview` (SDK-aligned, Expo Go compatible), WKWebView on iOS and Android System WebView. JavaScript, DOM storage, hardware-rendered WebGL and inline audio use the real page. Native device support and hardware-accelerated rendering still need the checks below; native bundle compilation is not proof of those behaviors.

The browser preview uses an iframe of the same game. It is useful for game/input checks, but is **not a native WebView test**.

- Credentials and mute/volume/graphics preferences remain in the game's first-party WebView storage. A player signs in to the same game service with the same account; browser cookies/storage are not automatically copied to native storage.
- Server-backed saves, multiplayer and existing revision-conflict handling are unchanged. No token or save state is passed over the host bridge.
- Only active/inactive lifecycle commands and a versioned readiness signal cross the bridge. Backgrounding clears movement, pauses simulation/audio and starts a normal acknowledged save. Resume retains the same engine and save writer. It does not reload or rebase snapshots. The OS can kill a background app before a save finishes; only server-confirmed progress can be guaranteed.
- Never use the page-destruction beacon for temporary backgrounding: its unknown response intentionally blocks the old writer. Page destruction retains the existing beacon/BFCache safeguards.
- Native navigation stays on the configured exact HTTPS origin. External HTTPS links open through the OS; file, JavaScript, data, intent and insecure URLs are blocked. Every scheme passes through the policy gate; `originWhitelist=["*"]` prevents WebView's default automatic OS-opening of schemes outside a narrower whitelist. It does not authorize arbitrary navigation.
- File access, mixed content, third-party cookies and automatic JavaScript popups are disabled. New-window requests cannot create a second same-origin game.
- Device safe-area padding sizes the whole game viewport, including in landscape. There is no native gesture overlay over the game's multitouch controls. The loading layer is removed after readiness. Android Back offers an exit confirmation instead of navigating a live writer's history.
- iOS inline playback permits autoplay where platform policy allows; existing first-interaction unlock and saved mute/volume are retained. No host soundtrack is added. Background audio is suspended, not reset.
- Keyboard appearance uses the WebView's native input and Android resize behavior. No native form duplicates account UI.
- Network/loading/HTTP/content-process errors have explicit retry states. A transient reconnect failure keeps the device credential; only an actual unauthorized session clears it.

## Visual identity and assets

The loaded game uses `src/app/globals.css` and Tailwind 4's default **ui-sans-serif/system-ui** stack. The sibling `src/index.css` contains unused scaffold colors and an Inter declaration; copying it would introduce a different identity.

Mobile status surfaces use the actual rendered Tailwind tokens converted from OKLCH to sRGB:

| Source token | Mobile value |
| --- | --- |
| zinc-950 background | `#09090b` |
| yellow-300 branding/actions | `#ffdf20` |
| fuchsia-300 subtitle | `#f4a8ff` |
| zinc-900 action text | `#18181b` |
| zinc-800 surfaces | `#27272a` |
| zinc-300 secondary text | `#d4d4d8` |
| zinc-400 muted text | `#9f9fa9` |
| red-500 / red-300 | `#fb2c36` / `#ffa2a2` |
| white / black | `#ffffff` / `#000000` |

Use System on iOS, sans-serif on Android, and the same system stack on web. Status buttons use the game's rounded-2xl treatment. The game's own typography, HUD, character art, maps and controls render unchanged inside the host.

The only file image currently in the source public directory is the old plain-orange `favicon.svg`. It has been **copied**, not symlinked, to `assets/brand/web-favicon.svg` for provenance, not promoted to a new product logo. There is no available standalone logo/photo to substitute. `/images/hero.jpg`, `/icons/icon-192.png`, `/icons/icon-1024.png` and the Apple touch icon referenced by older documentation are missing. The old Android/iOS icon directories are absent too. The unrelated scaffold icon was removed. **There is no production app icon configured; restoring approved existing brand assets remains a release prerequisite.** No stock imagery or AI-generated assets were introduced.

## Verification performed (2026-11-04)

Verified here:

- Android and iOS Metro manifests and development JavaScript bundles return HTTP 200 separately.
- Mobile TypeScript checks and endpoint/navigation/lifecycle policy unit tests pass.
- The existing game/authority suite passes (140 tests), including save, tutorial, character, graphics, camera, driving and audio rules.
- Phone-sized Chromium host checks exercise actual signup/female character creation, non-skippable tutorial completion, live WebGL rendering, simultaneous movement/look touches, background/resume with the **same writer**, first/third-person switching, low/medium/high graphics, map, orientation and returning saved character. Male character creation also passes against the same service; the existing character suite covers both options.
- Recovery checks exercise failed game loading, retry, removal of the loading overlay and token retention across service failures.
- Screenshots check both artifact entry points. Browser screenshots are not native-device evidence.

Useful commands from the workspace:

```sh
pnpm --filter @workspace/curb-alert-mobile run typecheck
pnpm --filter @workspace/curb-alert-mobile test
pnpm --filter @workspace/curb-alert test
node artifacts/curb-alert/tests/mobile-host-browser.cjs
node artifacts/curb-alert/tests/mobile-host-recovery-browser.cjs
```

Use `expo install --check` and `expo-doctor` from the mobile directory before a release. At implementation time Expo's online recommendations included packages still blocked by the workspace's 24-hour release-age protection. The SDK's installed/offline compatibility list passes after aligning React Native to 0.88.1, and `EXPO_OFFLINE=1 pnpm dlx expo-doctor@latest` passes **20/20 checks**. A stale pre-workspace root React installation was moved out of the generated `node_modules` directory; mobile Metro also explicitly resolves its own React version without disabling pnpm's transitive-package lookup. **Do not bypass supply-chain protection** just to satisfy newer online recommendations.

**Not verified:** execution in Android Emulator or iOS Simulator, physical Android/iPhone WKWebView/System WebView WebGL, actual speaker output/autoplay, native keyboard rotation, device Back, OS interruption/process death, signing or store binaries. No native simulator/device control is available in this workspace session. Do not treat successful JavaScript bundles or software WebGL as native runtime/performance evidence.

The browser artifact's existing typecheck also reports an unrelated migrated PostgreSQL type mismatch in `src/db/index.ts` (old root `@types/pg` versus Drizzle's copy). No database/auth migration was performed to hide it.

## Before release: test Android and iOS separately

1. Open the mobile artifact's Android preview and iOS preview; alternatively scan the Expo Go QR code on each platform with a matching SDK. Use the managed preview login flow, not a manual Expo account workaround.
2. Sign into a returning account; verify server progress. Create male and female accounts, finish the required tutorial, close/reopen and verify the saved appearance/tutorial state.
3. Hold left movement and right look while pressing an action; drive with steering, gas, brake and reverse. Open/close Menu and minimap in both orientations; check the notch/home indicator, native keyboard and Android Back.
4. Test first and third person at all three graphics levels. Measure real FPS/temperature/battery on physical phones; software-rendering measurements here are not phone frame rates.
5. Test muted and nonmuted audio plus saved volumes, phone silent mode, background/foreground and interruptions. Confirm gameplay has sound effects but no background music.
6. Disable networking during sign-in and gameplay; recover with retry. Background mid-save, resume, then deliberately test a second signed-in writer: conflicts must require an authoritative reload, never an automatic merge.
7. Force-stop/terminate the app and verify the last server-confirmed save. No app can promise that unsent progress survives OS termination.

## Signing and store builds

**No APK, AAB, IPA, signing certificate or store submission was produced here.** Development bundles are not signed binaries. Account membership, stable native identity, approved brand assets and platform review are user-controlled prerequisites.

Official Replit guidance checked for this implementation:

- https://docs.replit.com/features/artifact-types/building-mobile-apps
- https://docs.replit.com/build/mobile-upload-ios
- https://docs.replit.com/build/mobile-testflight
- https://docs.replit.com/build/mobile-publish-ios

**iOS:** Replit's Expo Launch guided flow handles building, Apple signing and uploading to App Store Connect/TestFlight. Use that flow when ready, with the owner's Apple Developer membership and App Store Connect access. The initial Expo bundle/application identifiers preserve the previous Capacitor identity, `com.curbalert.game`; do not change them casually after signing/release. Then test the signed build with TestFlight before submitting for review. This task does not enroll accounts or initiate publishing.

**Android:** Google Play submission is not currently supported by Replit's guided Expo Launch flow. On an Android build workstation, install the SDK/JDK versions required by this Expo SDK, install this pnpm workspace, set the release game URL and use Expo's supported local Android project generation (`pnpm exec expo prebuild --platform android`). Set the owner's final application ID before the first release. Open the generated Android project in Android Studio and use **Generate Signed Bundle / APK → Android App Bundle**. The owner supplies and securely retains the upload keystore/password; enable Play App Signing and upload the signed AAB through Google Play Console's internal-testing track before production review. Do not commit keystores or credentials. Native generated directories are ignored. This path has not been executed here; do not use the old Capacitor projects as evidence of an Expo release build.

Both stores may require age/content declarations, privacy disclosures and review of this game's mature/drug-related theme. A WebView host or technical build success does not guarantee approval.
