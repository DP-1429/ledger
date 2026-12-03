# The Ledger

A private, offline personal finance app: bank accounts, credit card bill cycles, spending by category, budgets, EMIs, lending, investments with live mutual fund NAVs, a purchase planner, and an encrypted vault for notes and documents.

All data stays on the device that uses it. Nothing is sent anywhere, except NAV lookups to the public mfapi.in service and a check for new app versions on GitHub.

## Get the app

Download from **[Releases](../../releases/latest)**:

- **Android:** `The-Ledger-x.y.z.apk`
- **Windows:** `The-Ledger-Setup-x.y.z.exe`
- **Mac:** `The-Ledger-x.y.z-mac.dmg`

There's also a web version at the GitHub Pages address for this repo.

## How it's built

- `src/` holds the app (one React file and its styles). `python3 src/build.py` builds the web app (repo root) and the bundle for the native apps (`app/web`).
- `app/` holds the Android wrapper (Capacitor). GitHub Actions generates the Android project, adds the home-screen widget and shortcuts (`app/scripts/patch-android.mjs`), and signs the APK with the `LEDGER_SIGNING` secret.
- `desktop/` holds the Windows and Mac wrapper (Electron).
- Pushing to the `release` branch builds everything and publishes a release for the version in `app/package.json`.

## Build it yourself in Android Studio

You need Node.js 20 and Android Studio (with its bundled JDK 17).

```bash
git clone https://github.com/DP-1429/ledger
cd ledger/app
npm install
node scripts/build-native.mjs     # fonts + native bridge into web/
npx cap add android               # creates app/android
node scripts/patch-android.mjs    # widget, shortcuts, icons, signing
npx cap sync android
npx cap open android              # opens the project in Android Studio
```

In Android Studio, press **Run** with your phone connected (USB debugging on) to install a debug build. For a release APK, set `LEDGER_KEYSTORE` (path to the keystore) and `LEDGER_KS_PASS` (its password) and run **Build → Build App Bundle(s) / APK(s) → Build APK(s)**, or `./gradlew assembleRelease` in `app/android`. Use the same key as the GitHub builds, or Android will refuse to update over an installed copy.
