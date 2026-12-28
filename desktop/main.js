// The Ledger desktop app (Electron). Data lives in this computer's app storage.
const { app, BrowserWindow, Menu, Tray, Notification, ipcMain, powerMonitor, nativeImage, shell } = require('electron');
const path = require('path');

if (!app.requestSingleInstanceLock()) { app.quit(); }

const isMac = process.platform === 'darwin';
let win = null, tray = null, quitting = false;
let plan = [], timers = [];
const ADD = ['out', 'in', 'transfer'];
const cmdFrom = (argv) => {
  const a = (argv || []).find((x) => x.startsWith('--add=')); const t = a && a.slice(6);
  return ADD.includes(t) ? 'add:' + t : null;
};
const startHidden = process.argv.includes('--hidden') || (isMac && app.getLoginItemSettings().wasOpenedAsHidden);

function createWindow(cmd, hidden) {
  win = new BrowserWindow({
    width: 1280, height: 860, minWidth: 380, minHeight: 600,
    title: 'The Ledger', backgroundColor: '#F1F3F8', autoHideMenuBar: true, show: false,
    icon: path.join(__dirname, 'icon.png'),
    webPreferences: { contextIsolation: true, sandbox: true, spellcheck: false, preload: path.join(__dirname, 'preload.js') },
  });
  win.loadFile(path.join(__dirname, 'web', 'index.html'), cmd ? { query: { cmd } } : undefined);
  win.once('ready-to-show', () => { if (!hidden) win.show(); });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('blob:')) return { action: 'allow', overrideBrowserWindowOptions: { autoHideMenuBar: true, webPreferences: { plugins: true } } };
    if (/^https?:/.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('file:')) { e.preventDefault(); if (/^https?:/.test(url)) shell.openExternal(url); } });
  // with reminders on, closing the window keeps the app in the tray so they still arrive
  win.on('close', (e) => { if (!quitting && !isMac && plan.length) { e.preventDefault(); win.hide(); } });
  win.on('closed', () => { win = null; });
}

function command(cmd) {
  if (!win) { createWindow(cmd); return; }
  if (win.isMinimized()) win.restore();
  win.show(); win.focus();
  if (cmd) win.webContents.send('cmd', cmd);
}

function notify(r) {
  if (!Notification.isSupported()) return;
  const n = new Notification({ title: r.title, body: r.body, icon: path.join(__dirname, 'icon.png') });
  n.on('click', () => command(r.open || 'add:out'));
  n.show();
}

function schedule() {
  timers.forEach(clearTimeout); timers = [];
  const now = Date.now();
  for (const r of plan) {
    const ms = r.at - now;
    if (ms <= 0 || ms > 2147000000) continue;
    timers.push(setTimeout(() => notify(r), ms));
  }
  updateTray();
}

function updateTray() {
  if (isMac) return;
  if (!plan.length) { if (tray) { tray.destroy(); tray = null; } return; }
  if (tray) return;
  tray = new Tray(nativeImage.createFromPath(path.join(__dirname, 'tray.png')).resize({ width: 16, height: 16 }));
  tray.setToolTip('The Ledger');
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Open The Ledger', click: () => command(null) },
    { label: 'Money out', click: () => command('add:out') },
    { label: 'Money in', click: () => command('add:in') },
    { type: 'separator' },
    { label: 'Quit', click: () => { quitting = true; app.quit(); } },
  ]));
  tray.on('click', () => command(null));
}

ipcMain.handle('reminders:set', (_e, list) => { plan = Array.isArray(list) ? list.filter((r) => r && typeof r.at === 'number') : []; schedule(); return true; });
ipcMain.handle('notify:permission', () => (Notification.isSupported() ? 'granted' : 'denied'));
ipcMain.handle('notify:test', (_e, r) => { notify({ ...r, open: 'add:out' }); return true; });
ipcMain.handle('startup:get', () => app.getLoginItemSettings().openAtLogin);
ipcMain.handle('startup:set', (_e, on) => { app.setLoginItemSettings({ openAtLogin: on, openAsHidden: true, args: ['--hidden'] }); return on; });

app.on('second-instance', (_e, argv) => command(cmdFrom(argv)));
app.on('before-quit', () => { quitting = true; });

app.whenReady().then(() => {
  if (isMac) {
    Menu.setApplicationMenu(Menu.buildFromTemplate([{ role: 'appMenu' }, { role: 'editMenu' }, { role: 'viewMenu' }, { role: 'windowMenu' }]));
    app.dock.setMenu(Menu.buildFromTemplate([
      { label: 'Money out', click: () => command('add:out') },
      { label: 'Money in', click: () => command('add:in') },
      { label: 'Transfer', click: () => command('add:transfer') },
    ]));
  } else {
    Menu.setApplicationMenu(null);
  }
  if (process.platform === 'win32') {
    app.setAppUserModelId('com.dp1429.ledger');
    app.setUserTasks([
      { program: process.execPath, arguments: '--add=out', iconPath: process.execPath, iconIndex: 0, title: 'Money out', description: 'Record money out' },
      { program: process.execPath, arguments: '--add=in', iconPath: process.execPath, iconIndex: 0, title: 'Money in', description: 'Record money in' },
      { program: process.execPath, arguments: '--add=transfer', iconPath: process.execPath, iconIndex: 0, title: 'Transfer', description: 'Transfer or pay a card' },
    ]);
  }
  powerMonitor.on('resume', schedule);
  createWindow(cmdFrom(process.argv), startHidden);
  app.on('activate', () => { if (!win) createWindow(); else win.show(); });
});

app.on('window-all-closed', () => { if (!isMac && !plan.length) app.quit(); });
