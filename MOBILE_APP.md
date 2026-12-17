# Curb Alert — mobile implementation

**Current implementation:** see [Curb Alert Mobile](artifacts/curb-alert-mobile/README.md)
for the Expo Android/iPhone host, verified checks, missing brand assets, configuration
and current signing guidance. The Capacitor notes below are historical reference,
not proof of working native projects, existing icons or completed store builds.

## Historical Capacitor starter notes

The game ships three ways:

| Option | What it is | How |
| --- | --- | --- |
| **Installable PWA** | Full-screen home-screen app with an icon and splash, works on Android + iOS today | Open the site → *Install app* (Android Chrome) / *Share → Add to Home Screen* (iOS Safari) |
| **Android app (Google Play)** | Native Capacitor project in `android/` | See below |
| **iOS app (App Store)** | Native Capacitor project in `ios/` (Swift Package Manager) | See below |

Curb Alert is online multiplayer (Next.js API + PostgreSQL). The native apps load your deployed game server inside a native WebView with full WebGL, so you never need to resubmit the app to update the game.

## 1. Deploy the server
Deploy this Next.js app anywhere that supports HTTPS (Vercel, Fly, Railway, a VPS, etc.) and give it a `DATABASE_URL`.

## 2. Point the apps at it
```bash
CAP_SERVER_URL=https://your-game.example.com npx cap sync
```

## 3a. Build Android
Requires Android Studio (JDK 17+).
```bash
npx cap open android        # opens Android Studio
# Build → Generate Signed Bundle / APK → Android App Bundle (.aab) → upload to Play Console
```
Command line: `cd android && ./gradlew bundleRelease`

## 3b. Build iOS
Requires a Mac with Xcode 15+ and an Apple Developer account.
```bash
npx cap open ios            # opens Xcode
# Select the "App" target → Signing & Capabilities → choose your team
# Product → Archive → Distribute App → App Store Connect
```

## App identity
- Bundle / application id: `com.curbalert.game` (change it in `capacitor.config.ts`, then re-run `npx cap sync`)
- Icons are already placed in `android/app/src/main/res/mipmap-*` and `ios/App/App/Assets.xcassets/AppIcon.appiconset`
- Source icon: `public/icons/icon-1024.png`

## Store policy note
Apple and Google restrict apps that depict or encourage illegal drug use. A satirical game with this theme may be rejected or rated 17+/Adults Only. The PWA install path has no store review. Consider keeping it as your primary distribution or preparing a toned-down store build.
