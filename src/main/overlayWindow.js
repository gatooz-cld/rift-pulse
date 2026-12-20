// Fenêtre overlay : transparente, sans bordure, toujours au premier plan.
// Par défaut les clics la traversent (elle ne gêne pas le jeu). En mode
// « déverrouillé » on peut la déplacer et utiliser ses boutons.
const { BrowserWindow, screen } = require('electron');
const path = require('path');

const WIDTH = 290;
const HEIGHT = 640;

class OverlayWindow {
  constructor(settings) {
    this.settings = settings;
    this.win = null;
    this.interactive = false;
    this.wanted = false; // doit être visible (partie en cours + overlay activé)
    this.onInteractiveChange = () => {};
    this.scale = Math.max(0.8, Math.min(1.5, settings.get().overlayScale || 1));
  }

  create() {
    const saved = this.settings.get().overlayBounds;
    const area = screen.getPrimaryDisplay().workArea;
    const bounds = saved && this._onScreen(saved)
      ? saved
      : { x: area.x + area.width - Math.round(WIDTH * this.scale) - 20, y: area.y + 140 };

    this.win = new BrowserWindow({
      ...bounds,
      width: Math.round(WIDTH * this.scale),
      height: Math.round(HEIGHT * this.scale),
      show: false,
      frame: false,
      transparent: true,
      resizable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      focusable: false,
      hasShadow: false,
      fullscreenable: false,
      backgroundColor: '#00000000',
      title: 'Rift Pulse Overlay',
      webPreferences: {
        preload: path.join(__dirname, 'preload.js'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
      },
    });
    this.win.setAlwaysOnTop(true, 'screen-saver');
    this.win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    this.win.setIgnoreMouseEvents(true, { forward: true });
    this.win.loadFile(path.join(__dirname, '..', 'overlay', 'index.html'));
    this.win.webContents.on('did-finish-load', () => this.win && this.win.webContents.setZoomFactor(this.scale));
    this.win.on('moved', () => {
      const [x, y] = this.win.getPosition();
      this.settings.set({ overlayBounds: { x, y } });
    });
    this.win.on('closed', () => { this.win = null; });
  }

  _onScreen(b) {
    return screen.getAllDisplays().some(({ workArea: a }) => b.x >= a.x - 50 && b.y >= a.y - 50
      && b.x + 50 <= a.x + a.width && b.y + 50 <= a.y + a.height);
  }

  send(channel, payload) {
    if (this.win && !this.win.isDestroyed()) this.win.webContents.send(channel, payload);
  }

  // Décide de l'affichage selon l'état de la partie et des réglages
  update(inGame) {
    this.wanted = inGame && this.settings.get().overlayEnabled;
    if (!this.win) return;
    if (this.wanted || this.interactive) {
      if (!this.win.isVisible()) this.win.showInactive();
      this._keepOnTop(true);
    } else {
      this._keepOnTop(false);
      if (this.win.isVisible()) this.win.hide();
    }
  }

  // Quand le jeu prend le focus, Windows peut le remettre devant l'overlay.
  // Pendant la partie, on réaffirme régulièrement le « toujours au premier plan ».
  _keepOnTop(active) {
    if (!active) { clearInterval(this._topTimer); this._topTimer = null; return; }
    if (this._topTimer) return;
    const raise = () => {
      if (!this.win || this.win.isDestroyed() || !this.win.isVisible()) return;
      this.win.setAlwaysOnTop(true, 'screen-saver', 1);
      this.win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
      this.win.moveTop();
    };
    raise();
    this._topTimer = setInterval(raise, 1500);
  }

  setInteractive(value) {
    this.interactive = Boolean(value);
    if (!this.win) return this.interactive;
    this.win.setIgnoreMouseEvents(!this.interactive, { forward: true });
    this.win.setFocusable(this.interactive);
    if (this.interactive) { this.win.show(); this.win.focus(); } else if (!this.wanted) this.win.hide();
    this.send('overlay:interactive', this.interactive);
    this.onInteractiveChange(this.interactive);
    return this.interactive;
  }

  // Taille de l'overlay : zoom du contenu + taille de la fenêtre
  setScale(scale) {
    const sc = Math.max(0.8, Math.min(1.5, Number(scale) || 1));
    if (Math.abs(sc - this.scale) < 0.001 || !this.win) { this.scale = sc; return; }
    this.scale = sc;
    this.win.setResizable(true);
    this.win.setSize(Math.round(WIDTH * sc), Math.round(HEIGHT * sc));
    this.win.setResizable(false);
    this.win.webContents.setZoomFactor(sc);
  }

  resetPosition() {
    const area = screen.getPrimaryDisplay().workArea;
    if (this.win) this.win.setPosition(area.x + area.width - Math.round(WIDTH * this.scale) - 20, area.y + 140);
  }
}

module.exports = { OverlayWindow };
