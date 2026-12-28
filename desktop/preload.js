// Bridge between the app page and the desktop shell (reminders, tray, startup).
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('LedgerDesktop', {
  platform: 'desktop',
  setReminders: (plan) => ipcRenderer.invoke('reminders:set', plan),
  requestNotify: () => ipcRenderer.invoke('notify:permission'),
  testNotify: (title, body) => ipcRenderer.invoke('notify:test', { title, body }),
  getStartup: () => ipcRenderer.invoke('startup:get'),
  setStartup: (on) => ipcRenderer.invoke('startup:set', !!on),
  onCommand: (handler) => {
    const f = (_e, cmd) => handler(cmd);
    ipcRenderer.on('cmd', f);
    return () => ipcRenderer.removeListener('cmd', f);
  },
});
