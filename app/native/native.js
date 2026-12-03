/* Native bridge for the Android app. Bundled in CI with the Capacitor plugins,
   loaded before the app, and exposed as window.LedgerNative. */
import '@fontsource/manrope/400.css';
import '@fontsource/manrope/500.css';
import '@fontsource/manrope/600.css';
import '@fontsource/manrope/700.css';
import '@fontsource/manrope/800.css';
import { Capacitor } from '@capacitor/core';
import { App } from '@capacitor/app';
import { Filesystem, Directory } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { Browser } from '@capacitor/browser';
import { StatusBar, Style } from '@capacitor/status-bar';

if (Capacitor.isNativePlatform()) {
  const backHandlers = [];
  const addHandlers = [];
  let pendingAdd = null;
  const parseAdd = (url) => { const m = /^ledger:\/\/add\/(out|in|transfer)/.exec(url || ''); return m ? m[1] : null; };
  const fireAdd = (type) => {
    if (!type) return;
    if (addHandlers.length) addHandlers.forEach((h) => h(type)); else pendingAdd = type;
  };
  const blobToBase64 = (blob) => new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1] || '');
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
  const writeTemp = async (name, blob) => {
    const safe = String(name).replace(/[^\w.\- ]+/g, '_');
    const res = await Filesystem.writeFile({ path: safe, data: await blobToBase64(blob), directory: Directory.Cache });
    return res.uri;
  };

  App.addListener('appUrlOpen', (e) => fireAdd(parseAdd(e && e.url)));
  App.getLaunchUrl().then((r) => fireAdd(parseAdd(r && r.url))).catch(() => {});
  App.addListener('backButton', () => {
    for (let i = backHandlers.length - 1; i >= 0; i--) { if (backHandlers[i]()) return; }
    App.minimizeApp();
  });

  window.LedgerNative = {
    platform: 'android',
    onBack(handler) {
      backHandlers.push(handler);
      return () => { const i = backHandlers.indexOf(handler); if (i >= 0) backHandlers.splice(i, 1); };
    },
    onAdd(handler) {
      addHandlers.push(handler);
      if (pendingAdd) { const t = pendingAdd; pendingAdd = null; setTimeout(() => handler(t), 250); }
      return () => { const i = addHandlers.indexOf(handler); if (i >= 0) addHandlers.splice(i, 1); };
    },
    async saveAndShare(name, blob) {
      const uri = await writeTemp(name, blob);
      await Share.share({ title: name, files: [uri], dialogTitle: 'Save or send ' + name });
    },
    async openFile(name, blob) {
      const uri = await writeTemp(name, blob);
      await Share.share({ title: name, files: [uri], dialogTitle: 'Open with' });
    },
    openUrl(url) { return Browser.open({ url }); },
    setTheme(theme) {
      const dark = theme === 'dark';
      StatusBar.setBackgroundColor({ color: dark ? '#0C1020' : '#F1F3F8' }).catch(() => {});
      StatusBar.setStyle({ style: dark ? Style.Dark : Style.Light }).catch(() => {});
    },
  };
}
