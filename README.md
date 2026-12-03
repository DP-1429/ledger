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
- Pushing a `v*` tag builds everything and publishes a release.
