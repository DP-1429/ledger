"""Builds the web app (repo root, served by GitHub Pages) and the native web bundle (app/web, used by Android and desktop)."""
import hashlib, os, shutil, subprocess
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(HERE)
ESB = os.environ.get("ESBUILD", "/opt/npm-tools/node_modules/esbuild/bin/esbuild")
env = dict(os.environ, NODE_PATH=os.environ.get("NODE_PATH", "/opt/npm-tools/node_modules"))
os.makedirs(os.path.join(HERE, ".out"), exist_ok=True)
subprocess.run([ESB, os.path.join(HERE, "app.jsx"), "--bundle", "--minify", "--format=iife", "--target=es2019", "--loader:.jsx=jsx", "--jsx=transform",
  '--define:process.env.NODE_ENV="production"', "--outfile=" + os.path.join(HERE, ".out", "app.js"), "--log-level=warning"], check=True, env=env)
css = open(os.path.join(HERE, "styles.css")).read()
js = open(os.path.join(HERE, ".out", "app.js")).read().replace("</script", "<\\/script")
tpl = open(os.path.join(HERE, "template.html")).read().replace("/*CSS*/", css).replace("/*JS*/", js)

WEB_HEAD = """<link rel="manifest" href="manifest.webmanifest">
<link rel="icon" type="image/png" sizes="192x192" href="icons/icon-192.png">
<link rel="apple-touch-icon" href="icons/apple-touch-icon.png">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-title" content="Ledger">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Manrope:wght@400;500;600;700;800&display=swap" rel="stylesheet">"""
WEB_POST = """<script>
if ("serviceWorker" in navigator && location.protocol.indexOf("http") === 0) {
  window.addEventListener("load", function () {
    var had = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.register("sw.js").then(function (r) { setInterval(function () { r.update().catch(function () {}); }, 216e5); }).catch(function () {});
    navigator.serviceWorker.addEventListener("controllerchange", function () { if (had) window.dispatchEvent(new Event("ledger-update")); });
  });
}
</script>"""
web = tpl.replace("<!--HEAD-->", WEB_HEAD).replace("<!--PRE-->", "").replace("<!--POST-->", WEB_POST)
# native: fonts and the native bridge are bundled in CI (app/scripts/build-native.mjs); no service worker
NATIVE_HEAD = """<link rel="icon" type="image/png" href="icons/icon-192.png">
<link rel="stylesheet" href="native.css" onerror="this.remove()">"""
NATIVE_PRE = """<script src="native.js" onerror="this.remove()"></script>"""
nat = tpl.replace("<!--HEAD-->", NATIVE_HEAD).replace("<!--PRE-->", NATIVE_PRE).replace("<!--POST-->", "")

v = hashlib.sha1(web.encode()).hexdigest()[:10]
open(os.path.join(ROOT, "index.html"), "w").write(web)
open(os.path.join(ROOT, "sw.js"), "w").write(open(os.path.join(HERE, "sw.template.js")).read().replace("__VERSION__", v))
os.makedirs(os.path.join(ROOT, "app", "web", "icons"), exist_ok=True)
open(os.path.join(ROOT, "app", "web", "index.html"), "w").write(nat)
shutil.copy(os.path.join(ROOT, "icons", "icon-192.png"), os.path.join(ROOT, "app", "web", "icons", "icon-192.png"))
print("web", v, len(web) // 1024, "KB; native", len(nat) // 1024, "KB")
