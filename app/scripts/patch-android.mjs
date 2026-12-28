// Runs in CI after `npx cap add android`: adds the widget, shortcuts, deep links,
// icons, splash and release signing to the generated Android project.
import fs from 'fs';
import path from 'path';

const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'));
const APP_ID = 'com.dp1429.ledger';
const MAIN = 'android/app/src/main';
const fail = (msg) => { console.error('patch-android: ' + msg); process.exit(1); };
const must = (cond, msg) => { if (!cond) fail(msg); };
const read = (p) => fs.readFileSync(p, 'utf8');
const write = (p, s) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, s); };
const copyDir = (from, to) => {
  for (const e of fs.readdirSync(from, { withFileTypes: true })) {
    const a = path.join(from, e.name), b = path.join(to, e.name);
    if (e.isDirectory()) copyDir(a, b); else { fs.mkdirSync(to, { recursive: true }); fs.copyFileSync(a, b); }
  }
};
const walk = (dir, out = []) => { for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const p = path.join(dir, e.name); if (e.isDirectory()) walk(p, out); else out.push(p); } return out; };

must(fs.existsSync(MAIN + '/AndroidManifest.xml'), 'android project not found; run `npx cap add android` first');

// 1. resources: icons, widget, shortcuts, splash, strings. Old splash images go.
for (const f of walk(MAIN + '/res')) if (path.basename(f) === 'splash.png') fs.unlinkSync(f);
copyDir('android-res/res', MAIN + '/res');

// 2. widget code, next to MainActivity
const javaDir = path.join(MAIN, 'java', ...APP_ID.split('.'));
must(fs.existsSync(path.join(javaDir, 'MainActivity.java')), 'MainActivity.java not where expected: ' + javaDir);
fs.copyFileSync('android-res/java/QuickAddWidget.java', path.join(javaDir, 'QuickAddWidget.java'));

// 3. manifest: deep link + shortcuts on MainActivity, widget receiver
let m = read(MAIN + '/AndroidManifest.xml');
const launcher = /(<category\s+android:name="android\.intent\.category\.LAUNCHER"\s*\/>\s*<\/intent-filter>)/;
must(launcher.test(m), 'launcher intent-filter not found in manifest');
m = m.replace(launcher, `$1

            <intent-filter>
                <action android:name="android.intent.action.VIEW" />
                <category android:name="android.intent.category.DEFAULT" />
                <category android:name="android.intent.category.BROWSABLE" />
                <data android:scheme="ledger" android:host="add" />
            </intent-filter>

            <meta-data android:name="android.app.shortcuts" android:resource="@xml/shortcuts" />`);
must(m.includes('</application>'), 'no </application> in manifest');
// notifications: permission prompt (Android 13+) and on-time delivery for reminders
for (const perm of ['android.permission.POST_NOTIFICATIONS', 'android.permission.SCHEDULE_EXACT_ALARM', 'android.permission.USE_EXACT_ALARM', 'android.permission.RECEIVE_BOOT_COMPLETED']) {
  if (!m.includes(`"${perm}"`)) m = m.replace('</manifest>', `    <uses-permission android:name="${perm}" />\n</manifest>`);
}
m = m.replace('</application>', `
        <receiver
            android:name=".QuickAddWidget"
            android:exported="false"
            android:label="@string/widget_label">
            <intent-filter>
                <action android:name="android.appwidget.action.APPWIDGET_UPDATE" />
            </intent-filter>
            <meta-data
                android:name="android.appwidget.provider"
                android:resource="@xml/widget_quick_info" />
        </receiver>
    </application>`);
write(MAIN + '/AndroidManifest.xml', m);

// 4. app/build.gradle: version and release signing
const GRADLE = 'android/app/build.gradle';
let g = read(GRADLE);
const [maj, min, pat] = pkg.version.split('.').map(Number);
must(/versionCode\s+\d+/.test(g) && /versionName\s+"[^"]*"/.test(g), 'versionCode/versionName not found');
g = g.replace(/versionCode\s+\d+/, `versionCode ${maj * 10000 + min * 100 + pat}`).replace(/versionName\s+"[^"]*"/, `versionName "${pkg.version}"`);
const bt = /buildTypes\s*\{\s*release\s*\{/;
must(bt.test(g), 'buildTypes.release not found');
g = g.replace(bt, `signingConfigs {
        release {
            storeFile file(System.getenv("LEDGER_KEYSTORE") ?: "ledger-release.jks")
            storePassword System.getenv("LEDGER_KS_PASS")
            keyAlias "ledger"
            keyPassword System.getenv("LEDGER_KS_PASS")
        }
    }
    buildTypes {
        release {
            signingConfig signingConfigs.release`);
write(GRADLE, g);

console.log(`patch-android: done (version ${pkg.version})`);
