// Mode d'affichage du jeu. En « Plein écran » (exclusif), Windows ne laisse
// AUCUNE fenêtre s'afficher par-dessus le jeu : l'overlay reste derrière.
// Il faut le mode « Fenêtré sans bordure ».
//
// WindowMode (section [General] des réglages du jeu) :
//   0 = Plein écran, 1 = Fenêtré, 2 = Fenêtré sans bordure
const fs = require('fs');
const path = require('path');

const BORDERLESS = 2;
const MODE_LABELS = { 0: 'Plein écran', 1: 'Fenêtré', 2: 'Fenêtré sans bordure' };

// Modifie (ou ajoute) WindowMode dans le texte d'un game.cfg
function patchGameCfg(text, mode) {
  const lines = String(text || '').split(/\r?\n/);
  const eol = /\r\n/.test(text) ? '\r\n' : '\n';
  let section = null;
  let generalAt = -1;
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/^\s*\[(.+?)\]\s*$/);
    if (m) { section = m[1]; if (section.toLowerCase() === 'general') generalAt = i; continue; }
    if (section && section.toLowerCase() === 'general' && /^\s*WindowMode\s*=/i.test(lines[i])) {
      lines[i] = `WindowMode=${mode}`;
      return lines.join(eol);
    }
  }
  if (generalAt >= 0) lines.splice(generalAt + 1, 0, `WindowMode=${mode}`);
  else lines.unshift('[General]', `WindowMode=${mode}`);
  return lines.join(eol);
}

function readCfgMode(text) {
  let section = null;
  for (const line of String(text || '').split(/\r?\n/)) {
    const m = line.match(/^\s*\[(.+?)\]\s*$/);
    if (m) { section = m[1].toLowerCase(); continue; }
    const v = section === 'general' && line.match(/^\s*WindowMode\s*=\s*(\d+)/i);
    if (v) return Number(v[1]);
  }
  return null;
}

class DisplayMode {
  constructor(watcher) {
    this.watcher = watcher;
  }

  _cfgPath() {
    const dir = this.watcher.creds && this.watcher.creds.installDir;
    return dir ? path.join(dir, 'Config', 'game.cfg') : null;
  }

  // Lit le mode actuel (API du client, sinon fichier game.cfg)
  async get() {
    try {
      const s = await this.watcher.request('/lol-game-settings/v1/game-settings');
      const mode = s && s.General && s.General.WindowMode;
      if (mode != null) return Number(mode);
    } catch (_) { /* on tente le fichier */ }
    const cfg = this._cfgPath();
    if (cfg && fs.existsSync(cfg)) return readCfgMode(fs.readFileSync(cfg, 'utf8'));
    return null;
  }

  // Applique un mode (API du client, et fichier game.cfg en secours)
  async set(mode) {
    let ok = false;
    try {
      await this.watcher.request('/lol-game-settings/v1/game-settings', 5000, {
        method: 'PATCH', body: { General: { WindowMode: mode } },
      });
      // Le client sauvegarde ses réglages sur disque et dans le cloud Riot
      await this.watcher.request('/lol-game-settings/v1/save', 5000, { method: 'POST' }).catch(() => {});
      ok = true;
    } catch (_) { /* on tente le fichier */ }
    const cfg = this._cfgPath();
    if (cfg && fs.existsSync(cfg)) {
      try {
        const text = fs.readFileSync(cfg, 'utf8');
        if (!fs.existsSync(`${cfg}.riftpulse.bak`)) fs.writeFileSync(`${cfg}.riftpulse.bak`, text);
        fs.writeFileSync(cfg, patchGameCfg(text, mode));
        ok = true;
      } catch (_) { /* fichier en lecture seule ou jeu en cours */ }
    }
    return ok;
  }
}

module.exports = { DisplayMode, patchGameCfg, readCfgMode, BORDERLESS, MODE_LABELS };
