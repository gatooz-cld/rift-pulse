const { contextBridge, ipcRenderer } = require('electron');

function subscribe(channel, cb) {
  const listener = (_e, payload) => cb(payload);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

contextBridge.exposeInMainWorld('riftPulse', {
  getState: () => ipcRenderer.invoke('app:get-state'),
  setAlwaysOnTop: (v) => ipcRenderer.invoke('app:set-always-on-top', v),
  onClientState: (cb) => subscribe('client:state', cb),
  onGameStatus: (cb) => subscribe('game:status', cb),
  onGameData: (cb) => subscribe('game:data', cb),
});
