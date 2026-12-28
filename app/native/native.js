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
import { LocalNotifications } from '@capacitor/local-notifications';

if (Capacitor.isNativePlatform()) {
  const backHandlers = [];
  const addHandlers = [];
  let pendingAdd = null;
  const cmdHandlers = [];
  let pendingCmd = null;
  const fireCmd = (c) => { if (!c) return; if (cmdHandlers.length) cmdHandlers.forEach((h) => h(c)); else pendingCmd = c; };
  const REM_MIN = 5000, REM_MAX = 5999;
  LocalNotifications.createChannel({ id: 'reminders', name: 'Reminders', description: 'Reminders to log your transactions and check balances', importance: 4, visibility: 1 }).catch(() => {});
  LocalNotifications.registerActionTypes({ types: [
    { id: 'LOG', actions: [{ id: 'out', title: 'Money out' }, { id: 'in', title: 'Money in' }] },
    { id: 'CHECK', actions: [{ id: 'check', title: 'Check balances' }] },
  ] }).catch(() => {});
  LocalNotifications.addListener('localNotificationActionPerformed', (e) => {
    const extra = (e && e.notification && e.notification.extra) || {};
    const a = e && e.actionId;
    if (a === 'out' || a === 'in') fireCmd('add:' + a);
    else if (a === 'check') fireCmd('open:accounts');
    else fireCmd(extra.open || 'add:out');
  });
  const toNotif = (r) => ({
    id: r.id, title: r.title, body: r.body, largeBody: r.body,
    schedule: { at: new Date(r.at), allowWhileIdle: true },
    channelId: 'reminders', smallIcon: 'ic_stat_ledger', iconColor: '#2B45D4',
    actionTypeId: r.kind === 'check' ? 'CHECK' : 'LOG', autoCancel: true,
    extra: { open: r.open || 'add:out' },
  });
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
    onCommand(handler) {
      cmdHandlers.push(handler);
      if (pendingCmd) { const c = pendingCmd; pendingCmd = null; setTimeout(() => handler(c), 300); }
      return () => { const i = cmdHandlers.indexOf(handler); if (i >= 0) cmdHandlers.splice(i, 1); };
    },
    async requestNotify() {
      let p = await LocalNotifications.checkPermissions();
      if (p.display !== 'granted') p = await LocalNotifications.requestPermissions();
      return p.display === 'granted' ? 'granted' : 'denied';
    },
    async setReminders(plan) {
      const pending = await LocalNotifications.getPending().catch(() => ({ notifications: [] }));
      const old = (pending.notifications || []).filter((n) => n.id >= REM_MIN && n.id <= REM_MAX).map((n) => ({ id: n.id }));
      if (old.length) await LocalNotifications.cancel({ notifications: old }).catch(() => {});
      if (!plan || !plan.length) return;
      const p = await LocalNotifications.checkPermissions();
      if (p.display !== 'granted') return;
      await LocalNotifications.schedule({ notifications: plan.map(toNotif) });
    },
    async testNotify(title, body) {
      await LocalNotifications.schedule({ notifications: [toNotif({ id: REM_MAX, at: Date.now() + 2000, title, body, open: 'add:out' })] });
    },
    openUrl(url) { return Browser.open({ url }); },
    setTheme(theme) {
      const dark = theme === 'dark';
      StatusBar.setBackgroundColor({ color: dark ? '#0C1020' : '#F1F3F8' }).catch(() => {});
      StatusBar.setStyle({ style: dark ? Style.Dark : Style.Light }).catch(() => {});
    },
  };
}
