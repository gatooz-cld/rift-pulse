const { app, BrowserWindow, Tray, Menu, ipcMain, nativeImage, globalShortcut } = require('electron');
const path = require('path');
const { ClientWatcher } = require('./clientWatcher');
const { LiveGameWatcher } = require('./liveGame');
const { LcuData } = require('./lcuData');
const { Settings } = require('./settings');
const { OverlayWindow } = require('./overlayWindow');
const { DisplayMode, BORDERLESS, MODE_LABELS } = require('./displayMode');
const { JUNGLE_CAMPS } = require('../shared/objectives');
const { historyRates } = require('../shared/benchmarks');

const MOCK = process.argv.includes('--mock');
const FORCE_SHOW = process.argv.includes('--show');
// Lancé par Windows au démarrage de la session : on reste discret dans la zone de notification
const STARTED_HIDDEN = process.argv.includes('--hidden');
const LOGIN_ARGS = ['--hidden'];

const getAutoStart = () => app.getLoginItemSettings({ args: LOGIN_ARGS }).openAtLogin;
function setAutoStart(enabled) {
  app.setLoginItemSettings({ openAtLogin: Boolean(enabled), args: LOGIN_ARGS });
  refreshTray();
  return getAutoStart();
}
const ICON_PATH = path.join(__dirname, '..', '..', 'assets', 'icon.png');

const HOTKEYS = {
  toggleOverlay: 'CommandOrControl+Shift+H',
  unlockOverlay: 'CommandOrControl+Shift+L',
  camp: (n) => `CommandOrControl+Shift+${n}`,
};

let win = null;
let tray = null;
let quitting = false;
let userHidden = false;

if (!app.requestSingleInstanceLock()) app.quit();

const settings = new Settings(app.getPath('userData'));
const overlay = new OverlayWindow(settings);
const clientWatcher = new ClientWatcher({ mockUrl: MOCK ? (process.env.MOCK_LCU_URL || 'http://127.0.0.1:2998') : null });
const liveWatcher = new LiveGameWatcher({
  baseUrl: process.env.LIVE_CLIENT_URL || (MOCK ? 'http://127.0.0.1:2999' : 'https://127.0.0.1:2999'),
});
const lcu = new LcuData(clientWatcher);
const display = new DisplayMode(clientWatcher);

// État partagé entre les fenêtres
const shared = {
  history: { games: [], rates: historyRates([]), loadedAt: null, error: null },
  champSelect: null,
  playersInfo: {},
  display: { mode: null, label: null, changed: false, error: null }, // mode d'affichage du jeu
  jungleTimers: {}, // campId -> { diedAt: gameTime }
};

function broadcast(channel, payload) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
  overlay.send(channel, payload);
}

// ---------- Fenêtre principale ----------
function createWindow() {
  win = new BrowserWindow({
    width: 1220,
    height: 820,
    minWidth: 940,
    minHeight: 620,
    show: false,
    backgroundColor: '#0a0f17',
    title: 'Rift Pulse',
    icon: ICON_PATH,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
  win.on('close', (e) => {
    if (!quitting) {
      e.preventDefault();
      win.hide();
      userHidden = true;
    }
  });
}

function showWindow() {
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

// ---------- Zone de notification ----------
function buildTrayMenu() {
  const s = settings.get();
  const status = clientWatcher.connected
    ? (liveWatcher.status === 'ingame' ? '🟢 En partie' : '🟢 Client connecté')
    : '⚪ En attente du client';
  return Menu.buildFromTemplate([
    { label: `Rift Pulse — ${status}`, enabled: false },
    { type: 'separator' },
    { label: 'Afficher', click: () => { userHidden = false; showWindow(); } },
    {
      label: 'Overlay en jeu', type: 'checkbox', checked: s.overlayEnabled, accelerator: HOTKEYS.toggleOverlay,
      click: (item) => settings.set({ overlayEnabled: item.checked }),
    },
    { label: overlay.interactive ? 'Verrouiller l\'overlay' : 'Déverrouiller / déplacer l\'overlay', accelerator: HOTKEYS.unlockOverlay, click: () => overlay.setInteractive(!overlay.interactive) },
    { label: 'Remettre l\'overlay à sa place', click: () => overlay.resetPosition() },
    { type: 'separator' },
    {
      label: 'Lancer au démarrage de Windows', type: 'checkbox', checked: getAutoStart(),
      click: (item) => { setAutoStart(item.checked); broadcast('autostart', getAutoStart()); },
    },
    { type: 'separator' },
    { label: 'Quitter', click: () => { quitting = true; app.quit(); } },
  ]);
}

function refreshTray() {
  if (tray) tray.setContextMenu(buildTrayMenu());
}

function createTray() {
  tray = new Tray(nativeImage.createFromPath(ICON_PATH).resize({ width: 16, height: 16 }));
  tray.setToolTip('Rift Pulse');
  tray.on('click', () => { userHidden = false; showWindow(); });
  refreshTray();
}

// ---------- Données du client ----------
async function refreshHistory() {
  if (!clientWatcher.connected) return shared.history;
  try {
    const games = await lcu.history(50);
    shared.history = { games, rates: historyRates(games), loadedAt: Date.now(), error: null };
  } catch (e) {
    shared.history = { ...shared.history, error: e.message };
  }
  broadcast('history:updated', shared.history);
  return shared.history;
}

let champSelectTimer = null;
function startChampSelectPolling() {
  if (champSelectTimer) return;
  const poll = async () => {
    try {
      shared.champSelect = await lcu.champSelect();
      broadcast('champselect', shared.champSelect);
    } catch (_) { /* session pas encore prête */ }
    champSelectTimer = setTimeout(poll, 2000);
  };
  poll();
}
function stopChampSelectPolling() {
  clearTimeout(champSelectTimer);
  champSelectTimer = null;
  if (shared.champSelect) {
    shared.champSelect = null;
    broadcast('champselect', null);
  }
}

let loadingPlayers = false;
async function loadPlayersInfo() {
  if (!clientWatcher.connected || loadingPlayers) return;
  loadingPlayers = true;
  try {
    shared.playersInfo = await lcu.loadGamePlayers(liveWatcher.lastData);
    broadcast('players:info', shared.playersInfo);
  } catch (_) { /* rangs indisponibles */ }
  loadingPlayers = false;
}

// ---------- Timers de jungle ----------
function currentGameTime() {
  const d = liveWatcher.lastData;
  return d && d.gameData ? d.gameData.gameTime : null;
}

function toggleCamp(id) {
  const camp = JUNGLE_CAMPS.find((c) => c.id === id);
  const t = currentGameTime();
  if (!camp || t == null) return shared.jungleTimers;
  const running = shared.jungleTimers[id] && shared.jungleTimers[id].diedAt + camp.respawn > t;
  shared.jungleTimers = { ...shared.jungleTimers };
  if (running) delete shared.jungleTimers[id];
  else shared.jungleTimers[id] = { diedAt: t };
  broadcast('jungle:timers', shared.jungleTimers);
  return shared.jungleTimers;
}

function registerHotkeys() {
  const reg = (acc, fn) => { try { if (!globalShortcut.register(acc, fn)) console.warn('Raccourci déjà pris :', acc); } catch (e) { console.warn(e.message); } };
  reg(HOTKEYS.toggleOverlay, () => settings.set({ overlayEnabled: !settings.get().overlayEnabled }));
  reg(HOTKEYS.unlockOverlay, () => overlay.setInteractive(!overlay.interactive));
  for (const c of JUNGLE_CAMPS) reg(HOTKEYS.camp(c.hotkey), () => toggleCamp(c.id));
}

// ---------- Mode d'affichage du jeu (nécessaire pour voir l'overlay) ----------
function setDisplayState(patch) {
  shared.display = { ...shared.display, ...patch };
  shared.display.label = MODE_LABELS[shared.display.mode] || null;
  broadcast('display:mode', shared.display);
}

async function checkDisplayMode() {
  if (!clientWatcher.connected) return shared.display;
  const mode = await display.get().catch(() => null);
  setDisplayState({ mode, error: null });
  const s = settings.get();
  if (mode != null && mode !== BORDERLESS && s.autoBorderless) {
    return applyBorderless(mode);
  }
  return shared.display;
}

async function applyBorderless(previous = shared.display.mode) {
  const ok = await display.set(BORDERLESS);
  if (ok) {
    if (previous != null && previous !== BORDERLESS) settings.set({ previousWindowMode: previous });
    setDisplayState({ mode: BORDERLESS, changed: true, error: null });
  } else {
    setDisplayState({ error: 'Impossible de modifier le mode d\'affichage automatiquement.' });
  }
  return shared.display;
}

async function restoreWindowMode() {
  const prev = settings.get().previousWindowMode;
  if (prev == null) return shared.display;
  if (await display.set(prev)) setDisplayState({ mode: prev, changed: false, error: null });
  return shared.display;
}

// ---------- Branchements ----------
function wireWatchers() {
  clientWatcher.on('connected', (state) => {
    broadcast('client:state', state);
    userHidden = false;
    showWindow();
    refreshTray();
    refreshHistory();
    checkDisplayMode();
  });
  clientWatcher.on('phase', ({ phase, previous }) => {
    broadcast('client:state', clientWatcher.getState());
    refreshTray();
    if (phase === 'ChampSelect') {
      startChampSelectPolling();
      if (!userHidden) showWindow();
    } else stopChampSelectPolling();
    if (phase === 'InProgress' || phase === 'GameStart') loadPlayersInfo();
    if (phase === 'EndOfGame' || (previous === 'InProgress' && phase !== 'InProgress')) setTimeout(refreshHistory, 3000);
  });
  clientWatcher.on('profile', (state) => broadcast('client:state', state));
  clientWatcher.on('disconnected', () => {
    broadcast('client:state', clientWatcher.getState());
    stopChampSelectPolling();
    refreshTray();
    if (liveWatcher.status === 'none' && !FORCE_SHOW && win) win.hide();
  });

  liveWatcher.on('status', ({ status }) => {
    broadcast('game:status', status);
    refreshTray();
    overlay.update(status === 'ingame');
    if (status === 'ingame') {
      if (!userHidden) showWindow();
      loadPlayersInfo();
    }
    if (status === 'none') {
      shared.jungleTimers = {};
      shared.playersInfo = {};
      lcu.resetGame();
      broadcast('jungle:timers', shared.jungleTimers);
      broadcast('players:info', shared.playersInfo);
    }
  });
  liveWatcher.on('data', (data) => {
    broadcast('game:data', data);
    // Rangs pas encore chargés (client connecté après le début de la partie)
    if (clientWatcher.connected && !Object.keys(shared.playersInfo).length && !loadingPlayers && Math.floor(data.gameData.gameTime) % 15 === 0) loadPlayersInfo();
  });

  settings.on('change', (s) => {
    broadcast('settings', s);
    overlay.update(liveWatcher.status === 'ingame');
    refreshTray();
  });
  overlay.onInteractiveChange = refreshTray;

  clientWatcher.start();
  liveWatcher.start();
}

// ---------- IPC ----------
ipcMain.handle('app:get-state', () => ({
  client: clientWatcher.getState(),
  gameStatus: liveWatcher.status,
  gameData: liveWatcher.lastData,
  alwaysOnTop: win ? win.isAlwaysOnTop() : false,
  mock: MOCK,
  settings: settings.get(),
  history: shared.history,
  champSelect: shared.champSelect,
  playersInfo: shared.playersInfo,
  jungleTimers: shared.jungleTimers,
  overlayInteractive: overlay.interactive,
  autoStart: getAutoStart(),
  display: shared.display,
  packaged: app.isPackaged,
  hotkeys: { toggleOverlay: HOTKEYS.toggleOverlay, unlockOverlay: HOTKEYS.unlockOverlay, camps: JUNGLE_CAMPS.map((c) => ({ id: c.id, label: c.label, key: HOTKEYS.camp(c.hotkey) })) },
}));
ipcMain.handle('app:set-always-on-top', (_e, value) => {
  if (win) win.setAlwaysOnTop(Boolean(value), 'screen-saver');
  return win ? win.isAlwaysOnTop() : false;
});
ipcMain.handle('autostart:set', (_e, v) => setAutoStart(v));
ipcMain.handle('display:borderless', () => applyBorderless());
ipcMain.handle('display:auto', async (_e, enabled) => {
  settings.set({ autoBorderless: Boolean(enabled) });
  return enabled ? checkDisplayMode() : restoreWindowMode();
});
ipcMain.handle('settings:set', (_e, patch) => settings.set(patch || {}));
ipcMain.handle('history:refresh', () => refreshHistory());
ipcMain.handle('jungle:toggle', (_e, id) => toggleCamp(id));
ipcMain.handle('overlay:set-interactive', (_e, v) => overlay.setInteractive(v));
ipcMain.handle('overlay:reset-position', () => overlay.resetPosition());

// Double-clic sur l'icône alors que l'app tourne déjà : on affiche la fenêtre
app.on('second-instance', () => { userHidden = false; showWindow(); });
app.on('before-quit', () => { quitting = true; });
app.on('will-quit', () => globalShortcut.unregisterAll());
app.on('window-all-closed', (e) => e.preventDefault());

app.whenReady().then(() => {
  createWindow();
  overlay.create();
  createTray();
  registerHotkeys();
  wireWatchers();
  // Version installée, premier lancement : démarrage automatique avec Windows activé
  if (app.isPackaged && !settings.get().autoStartConfigured) {
    setAutoStart(true);
    settings.set({ autoStartConfigured: true });
  }
  // Ouvert à la main (icône du Bureau) : on montre la fenêtre.
  // Ouvert par Windows au démarrage : on attend le client League en silence.
  if (FORCE_SHOW || !STARTED_HIDDEN) win.once('ready-to-show', showWindow);
});
