// The Ledger desktop app (Electron). Data lives in this computer's app storage.
const { app, BrowserWindow, Menu, shell } = require('electron');
const path = require('path');

if (!app.requestSingleInstanceLock()) { app.quit(); }

let win = null;
const ADD = ['out', 'in', 'transfer'];
const addFrom = (argv) => { const a = (argv || []).find((x) => x.startsWith('--add=')); const t = a && a.slice(6); return ADD.includes(t) ? t : null; };

function createWindow(add) {
  win = new BrowserWindow({
    width: 1280, height: 860, minWidth: 380, minHeight: 600,
    title: 'The Ledger', backgroundColor: '#F1F3F8', autoHideMenuBar: true, show: false,
    icon: path.join(__dirname, 'icon.png'),
    webPreferences: { contextIsolation: true, sandbox: true, spellcheck: false },
  });
  win.loadFile(path.join(__dirname, 'web', 'index.html'), add ? { query: { add } } : undefined);
  win.once('ready-to-show', () => win.show());
  // vault PDFs open in an app window; every other link opens in the browser
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('blob:')) return { action: 'allow', overrideBrowserWindowOptions: { autoHideMenuBar: true, webPreferences: { plugins: true } } };
    if (/^https?:/.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('file:')) { e.preventDefault(); if (/^https?:/.test(url)) shell.openExternal(url); } });
  win.on('closed', () => { win = null; });
}

function quickAdd(type) {
  if (!win) { createWindow(type); return; }
  if (win.isMinimized()) win.restore();
  win.show(); win.focus();
  win.webContents.executeJavaScript(`window.dispatchEvent(new CustomEvent('ledger-add', { detail: ${JSON.stringify(type)} }))`).catch(() => {});
}

app.on('second-instance', (_e, argv) => { const t = addFrom(argv); if (t) quickAdd(t); else if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });

app.whenReady().then(() => {
  if (process.platform === 'darwin') {
    Menu.setApplicationMenu(Menu.buildFromTemplate([{ role: 'appMenu' }, { role: 'editMenu' }, { role: 'viewMenu' }, { role: 'windowMenu' }]));
    app.dock.setMenu(Menu.buildFromTemplate([
      { label: 'Money out', click: () => quickAdd('out') },
      { label: 'Money in', click: () => quickAdd('in') },
      { label: 'Transfer', click: () => quickAdd('transfer') },
    ]));
  } else {
    Menu.setApplicationMenu(null);
  }
  if (process.platform === 'win32') {
    app.setAppUserModelId('com.dp1429.ledger');
    // right-click the taskbar icon for these
    app.setUserTasks([
      { program: process.execPath, arguments: '--add=out', iconPath: process.execPath, iconIndex: 0, title: 'Money out', description: 'Record money out' },
      { program: process.execPath, arguments: '--add=in', iconPath: process.execPath, iconIndex: 0, title: 'Money in', description: 'Record money in' },
      { program: process.execPath, arguments: '--add=transfer', iconPath: process.execPath, iconIndex: 0, title: 'Transfer', description: 'Transfer or pay a card' },
    ]);
  }
  createWindow(addFrom(process.argv));
  app.on('activate', () => { if (!BrowserWindow.getAllWindows().length) createWindow(); });
});

app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
