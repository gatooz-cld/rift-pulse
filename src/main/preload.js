const { contextBridge, ipcRenderer } = require('electron');

function subscribe(channel, cb) {
  const listener = (_e, payload) => cb(payload);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

contextBridge.exposeInMainWorld('riftPulse', {
  getState: () => ipcRenderer.invoke('app:get-state'),
  setAlwaysOnTop: (v) => ipcRenderer.invoke('app:set-always-on-top', v),
  setSettings: (patch) => ipcRenderer.invoke('settings:set', patch),
  setAutoStart: (v) => ipcRenderer.invoke('autostart:set', v),
  setBorderless: () => ipcRenderer.invoke('display:borderless'),
  setAutoBorderless: (v) => ipcRenderer.invoke('display:auto', v),
  onDisplayMode: (cb) => subscribe('display:mode', cb),
  onAutoStart: (cb) => subscribe('autostart', cb),
  refreshHistory: () => ipcRenderer.invoke('history:refresh'),
  toggleCamp: (id) => ipcRenderer.invoke('jungle:toggle', id),
  setOverlayInteractive: (v) => ipcRenderer.invoke('overlay:set-interactive', v),
  resetOverlayPosition: () => ipcRenderer.invoke('overlay:reset-position'),
  coach: {
    status: () => ipcRenderer.invoke('coach:status'),
    setKey: (k) => ipcRenderer.invoke('coach:set-key', k),
    deleteKey: () => ipcRenderer.invoke('coach:delete-key'),
    analyzeGame: (gameId) => ipcRenderer.invoke('coach:analyze-game', gameId),
    analyzeTrends: (group) => ipcRenderer.invoke('coach:analyze-trends', group),
    ask: (id, q) => ipcRenderer.invoke('coach:ask', id, q),
    retry: (id) => ipcRenderer.invoke('coach:retry', id),
    view: (id) => ipcRenderer.invoke('coach:view', id),
    remove: (id) => ipcRenderer.invoke('coach:delete', id),
    onEvent: (cb) => subscribe('coach:event', cb),
  },
  openExternal: (url) => ipcRenderer.invoke('app:open-external', url),
  onClientState: (cb) => subscribe('client:state', cb),
  onGameStatus: (cb) => subscribe('game:status', cb),
  onGameData: (cb) => subscribe('game:data', cb),
  onGameTick: (cb) => subscribe('game:tick', cb),
  onSettings: (cb) => subscribe('settings', cb),
  onHistory: (cb) => subscribe('history:updated', cb),
  onChampSelect: (cb) => subscribe('champselect', cb),
  onPlayersInfo: (cb) => subscribe('players:info', cb),
  onJungleTimers: (cb) => subscribe('jungle:timers', cb),
  onOverlayInteractive: (cb) => subscribe('overlay:interactive', cb),
});
