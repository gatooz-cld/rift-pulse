const { app, BrowserWindow, Tray, Menu, ipcMain, nativeImage } = require('electron');
const path = require('path');
const { ClientWatcher } = require('./clientWatcher');
const { LiveGameWatcher } = require('./liveGame');

const MOCK = process.argv.includes('--mock');
const FORCE_SHOW = process.argv.includes('--show');
const ICON_PATH = path.join(__dirname, '..', '..', 'assets', 'icon.png');

let win = null;
let tray = null;
let quitting = false;
let userHidden = false; // l'utilisateur a fermé la fenêtre pendant cette session client

if (!app.requestSingleInstanceLock()) {
  app.quit();
}

const clientWatcher = new ClientWatcher();
const liveWatcher = new LiveGameWatcher({
  baseUrl: process.env.LIVE_CLIENT_URL || (MOCK ? 'http://127.0.0.1:2999' : 'https://127.0.0.1:2999'),
});

function send(channel, payload) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
}

function createWindow() {
  win = new BrowserWindow({
    width: 1180,
    height: 780,
    minWidth: 900,
    minHeight: 600,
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

  // Fermer = réduire dans la zone de notification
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

function buildTrayMenu() {
  const login = app.getLoginItemSettings();
  const status = clientWatcher.connected
    ? (liveWatcher.status === 'ingame' ? '🟢 En partie' : '🟢 Client connecté')
    : '⚪ En attente du client';
  return Menu.buildFromTemplate([
    { label: `Rift Pulse — ${status}`, enabled: false },
    { type: 'separator' },
    { label: 'Afficher', click: () => { userHidden = false; showWindow(); } },
    {
      label: 'Lancer au démarrage de Windows',
      type: 'checkbox',
      checked: login.openAtLogin,
      click: (item) => app.setLoginItemSettings({ openAtLogin: item.checked, args: ['--hidden'] }),
    },
    { type: 'separator' },
    { label: 'Quitter', click: () => { quitting = true; app.quit(); } },
  ]);
}

function refreshTray() {
  if (tray) tray.setContextMenu(buildTrayMenu());
}

function createTray() {
  const img = nativeImage.createFromPath(ICON_PATH).resize({ width: 16, height: 16 });
  tray = new Tray(img);
  tray.setToolTip('Rift Pulse');
  tray.on('click', () => { userHidden = false; showWindow(); });
  refreshTray();
}

function wireWatchers() {
  clientWatcher.on('connected', (state) => {
    send('client:state', state);
    userHidden = false;
    showWindow(); // le client vient d'être lancé => on s'affiche
    refreshTray();
  });
  clientWatcher.on('phase', ({ phase }) => {
    send('client:state', clientWatcher.getState());
    refreshTray();
    if (phase === 'ChampSelect' && !userHidden) showWindow();
  });
  clientWatcher.on('profile', (state) => send('client:state', state));
  clientWatcher.on('disconnected', () => {
    send('client:state', clientWatcher.getState());
    refreshTray();
    // Client fermé et pas de partie en cours => retour discret dans la zone de notif
    if (liveWatcher.status === 'none' && !FORCE_SHOW && win) win.hide();
  });

  liveWatcher.on('status', ({ status }) => {
    send('game:status', status);
    refreshTray();
    if (status === 'ingame' && !userHidden) showWindow();
  });
  liveWatcher.on('data', (data) => send('game:data', data));

  clientWatcher.start();
  liveWatcher.start();
}

ipcMain.handle('app:get-state', () => ({
  client: clientWatcher.getState(),
  gameStatus: liveWatcher.status,
  gameData: liveWatcher.lastData,
  alwaysOnTop: win ? win.isAlwaysOnTop() : false,
  mock: MOCK,
}));

ipcMain.handle('app:set-always-on-top', (_e, value) => {
  if (win) win.setAlwaysOnTop(Boolean(value), 'screen-saver');
  return win ? win.isAlwaysOnTop() : false;
});

app.on('second-instance', () => { userHidden = false; showWindow(); });
app.on('before-quit', () => { quitting = true; });
app.on('window-all-closed', (e) => e.preventDefault()); // reste dans la zone de notif

app.whenReady().then(() => {
  createWindow();
  createTray();
  wireWatchers();
  if (FORCE_SHOW) win.once('ready-to-show', showWindow);
});
