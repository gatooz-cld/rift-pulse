const { contextBridge, ipcRenderer } = require('electron');

function subscribe(channel, cb) {
  const listener = (_e, payload) => cb(payload);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

// Erreurs des fenêtres -> journal de l'app
window.addEventListener('error', (e) => ipcRenderer.send('log:renderer', 'error', `${e.message} (${(e.filename || '').split('/').pop()}:${e.lineno})`));
window.addEventListener('unhandledrejection', (e) => ipcRenderer.send('log:renderer', 'error', `Promesse : ${e.reason && e.reason.message ? e.reason.message : e.reason}`));

contextBridge.exposeInMainWorld('riftPulse', {
  exportLog: () => ipcRenderer.invoke('log:export'),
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
  update: {
    check: () => ipcRenderer.invoke('update:check'),
    install: () => ipcRenderer.invoke('update:install'),
    onState: (cb) => subscribe('update:state', cb),
  },
  stats: {
    get: () => ipcRenderer.invoke('stats:get'),
    poolForPosition: (pos) => ipcRenderer.invoke('stats:pool-for-position', pos),
    onUpdated: (cb) => subscribe('stats:updated', cb),
  },
  pool: {
    hover: (id) => ipcRenderer.invoke('pool:hover', id),
    hoverBan: (id) => ipcRenderer.invoke('pool:hover-ban', id),
    onState: (cb) => subscribe('pool', cb),
  },
  builds: {
    apply: (opts) => ipcRenderer.invoke('builds:apply', opts),
    selectPage: (i) => ipcRenderer.invoke('builds:select-page', i),
    override: (o) => ipcRenderer.invoke('builds:override', o),
    onState: (cb) => subscribe('builds', cb),
  },
  coach: {
    list: () => ipcRenderer.invoke('coach:list'),
    exportGame: (gameId) => ipcRenderer.invoke('coach:export-game', gameId),
    exportTrends: (group) => ipcRenderer.invoke('coach:export-trends', group),
    read: (name) => ipcRenderer.invoke('coach:read', name),
    copy: (name) => ipcRenderer.invoke('coach:copy', name),
    copyMessage: () => ipcRenderer.invoke('coach:copy-message'),
    show: (name) => ipcRenderer.invoke('coach:show', name),
    openFolder: () => ipcRenderer.invoke('coach:open-folder'),
    remove: (name) => ipcRenderer.invoke('coach:delete', name),
    openClaude: () => ipcRenderer.invoke('coach:open-claude'),
  },
  openExternal: (url) => ipcRenderer.invoke('app:open-external', url),
  onOpggPlayers: (cb) => subscribe('players:opgg', cb),
  onHotkeys: (cb) => subscribe('hotkeys', cb),
  translator: {
    status: () => ipcRenderer.invoke('translator:status'),
    reset: () => ipcRenderer.invoke('translator:reset'),
  },
  lane: {
    advice: (q) => ipcRenderer.invoke('lane:advice', q),
    champions: () => ipcRenderer.invoke('lane:champions'),
    onAdvice: (cb) => subscribe('lane:advice', cb),
  },
  project: {
    status: () => ipcRenderer.invoke('project:status'),
    generate: () => ipcRenderer.invoke('project:generate'),
    copyInstructions: () => ipcRenderer.invoke('project:copy-instructions'),
    showProfile: () => ipcRenderer.invoke('project:show-profile'),
  },
  readClipboard: () => ipcRenderer.invoke('clipboard:read'),
  clips: {
    status: () => ipcRenderer.invoke('clips:status'),
    forGame: (id) => ipcRenderer.invoke('clips:for-game', id),
    set: (patch) => ipcRenderer.invoke('clips:set', patch),
    play: (dir, file) => ipcRenderer.invoke('clips:play', dir, file),
    show: (dir, file) => ipcRenderer.invoke('clips:show', dir, file),
    openFolder: () => ipcRenderer.invoke('clips:open-folder'),
    onStatus: (cb) => subscribe('clips:status', cb),
    onNew: (cb) => subscribe('clips:new', cb),
  },
  recap: {
    forGame: (id) => ipcRenderer.invoke('recap:for-game', id),
    dismiss: () => ipcRenderer.invoke('recap:dismiss'),
    onNew: (cb) => subscribe('recap', cb),
    onOpen: (cb) => subscribe('recap:open', cb),
  },
  onClientState: (cb) => subscribe('client:state', cb),
  onGameStatus: (cb) => subscribe('game:status', cb),
  onGameData: (cb) => subscribe('game:data', cb),
  onGameTick: (cb) => subscribe('game:tick', cb),
  onSettings: (cb) => subscribe('settings', cb),
  onHistory: (cb) => subscribe('history:updated', cb),
  onChampSelect: (cb) => subscribe('champselect', cb),
  onPlayersInfo: (cb) => subscribe('players:info', cb),
  onJungleTimers: (cb) => subscribe('jungle:timers', cb),
  onReminder: (cb) => subscribe('overlay:reminder', cb),
  onOverlayInteractive: (cb) => subscribe('overlay:interactive', cb),
});
