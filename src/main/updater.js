// Mise à jour automatique de Rift Pulse depuis les Releases GitHub (dépôt public).
// - Vérifie au démarrage puis toutes les 4 heures.
// - Télécharge la nouvelle version en arrière-plan.
// - L'installe quand tu quittes l'app, ou tout de suite si tu cliques
//   « Redémarrer » (jamais pendant une partie).
const EventEmitter = require('events');

const CHECK_EVERY_MS = 4 * 3600 * 1000;

class Updater extends EventEmitter {
  constructor({ app, enabled }) {
    super();
    this.app = app;
    this.enabled = enabled; // seulement dans la version installée
    this.state = { status: enabled ? 'idle' : 'disabled', current: app.getVersion(), version: null, percent: 0, error: null, checkedAt: null };
    this.autoUpdater = null;
  }

  _set(patch) {
    this.state = { ...this.state, ...patch };
    this.emit('state', this.getState());
  }

  getState() { return { ...this.state }; }

  start() {
    if (!this.enabled) return;
    const { autoUpdater } = require('electron-updater');
    this.autoUpdater = autoUpdater;
    autoUpdater.autoDownload = true;
    autoUpdater.autoInstallOnAppQuit = true;
    autoUpdater.allowPrerelease = false;
    autoUpdater.logger = null;
    autoUpdater.on('checking-for-update', () => this._set({ status: 'checking', error: null }));
    autoUpdater.on('update-not-available', () => this._set({ status: 'uptodate', checkedAt: Date.now() }));
    autoUpdater.on('update-available', (info) => this._set({ status: 'downloading', version: info.version, percent: 0, checkedAt: Date.now() }));
    autoUpdater.on('download-progress', (p) => this._set({ status: 'downloading', percent: Math.round(p.percent || 0) }));
    autoUpdater.on('update-downloaded', (info) => {
      this._set({ status: 'ready', version: info.version, percent: 100 });
      this.emit('ready', info.version);
    });
    autoUpdater.on('error', (e) => this._set({ status: 'error', error: this._message(e) }));
    setTimeout(() => this.check(), 15 * 1000);
    this._timer = setInterval(() => this.check(), CHECK_EVERY_MS);
  }

  _message(e) {
    const msg = String((e && e.message) || e || '');
    if (/ENOTFOUND|ECONNREFUSED|ETIMEDOUT|net::/i.test(msg)) return 'Pas de connexion Internet : nouvelle tentative plus tard.';
    return msg.split('\n')[0].slice(0, 200);
  }

  async check() {
    if (!this.autoUpdater || this.state.status === 'downloading' || this.state.status === 'ready') return this.getState();
    try {
      const res = await this.autoUpdater.checkForUpdates();
      // null : mise à jour impossible pour ce type d'installation (ex. version non installée)
      if (!res && (this.state.status === 'idle' || this.state.status === 'checking')) this._set({ status: 'disabled' });
    } catch (e) { this._set({ status: 'error', error: this._message(e) }); }
    return this.getState();
  }

  // Ferme l'app, installe et relance
  installNow() {
    if (this.state.status !== 'ready' || !this.autoUpdater) return false;
    setImmediate(() => this.autoUpdater.quitAndInstall(true, true));
    return true;
  }
}

module.exports = { Updater };
