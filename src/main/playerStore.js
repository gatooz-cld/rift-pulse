// Mémoire locale des parties : l'historique du client ne renvoie que les
// dernières parties, alors Rift Pulse garde tout ce qu'il a vu (fichier JSON
// dans le dossier de l'app) pour des statistiques de plus en plus complètes.
// Contient aussi le détail calculé de chaque partie et l'évolution des LP.
// Un fichier par compte : changer de compte ne mélange ni n'efface rien.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const MAX_GAMES = 500;

class PlayerStore {
  constructor(dir) {
    this.dir = path.join(dir, 'players');
    this.legacyFile = path.join(dir, 'player-store.json'); // version 0.8 (un seul fichier)
    this.file = null;
    this.data = { puuid: null, games: {}, details: {}, lp: [] };
  }

  _fileFor(puuid) {
    return path.join(this.dir, `${crypto.createHash('sha1').update(String(puuid)).digest('hex').slice(0, 16)}.json`);
  }

  _save() {
    if (!this.file) return;
    try {
      fs.mkdirSync(this.dir, { recursive: true });
      fs.writeFileSync(this.file, JSON.stringify(this.data));
    } catch (e) { console.warn('Statistiques non sauvegardées', e.message); }
  }

  // Charge la mémoire du compte connecté (et reprend l'ancien fichier unique)
  setPlayer(puuid) {
    if (!puuid || this.data.puuid === puuid) return;
    this.file = this._fileFor(puuid);
    let data = null;
    try { data = JSON.parse(fs.readFileSync(this.file, 'utf8')); } catch (_) { /* nouveau compte */ }
    if (!data) {
      try {
        const legacy = JSON.parse(fs.readFileSync(this.legacyFile, 'utf8'));
        if (legacy.puuid === puuid) { data = legacy; fs.renameSync(this.legacyFile, `${this.legacyFile}.migre`); }
      } catch (_) { /* pas d'ancien fichier */ }
    }
    this.data = { puuid, games: {}, details: {}, lp: [], ...(data || {}) };
    this._save();
  }

  // Comptes déjà vus sur ce PC (pour information)
  accounts() {
    try { return fs.readdirSync(this.dir).filter((f) => f.endsWith('.json')).length; } catch (_) { return 0; }
  }

  mergeGames(list) {
    let added = 0;
    for (const g of list || []) {
      if (!g || !g.gameId) continue;
      if (!this.data.games[g.gameId]) added++;
      this.data.games[g.gameId] = g;
    }
    const ids = Object.keys(this.data.games).sort((a, b) => this.data.games[b].createdAt - this.data.games[a].createdAt);
    for (const id of ids.slice(MAX_GAMES)) { delete this.data.games[id]; delete this.data.details[id]; }
    if (added) this._save();
    return added;
  }

  games() {
    return Object.values(this.data.games).sort((a, b) => b.createdAt - a.createdAt);
  }

  details() { return this.data.details; }

  setDetails(gameId, d) {
    this.data.details[gameId] = d;
    this._save();
  }

  // Parties de la Faille dont le détail n'a pas encore été lu
  // Parties de la Faille dont le détail n'a pas encore été lu (ou lu avec une
  // ancienne version du calcul : on le relit pour avoir les nouvelles données)
  missingDetails(queues, limit, version = 1) {
    return this.games().filter((g) => {
      if (!queues.includes(g.queueId) || g.remake) return false;
      const d = this.data.details[g.gameId];
      return !d || (d.v || 1) < version;
    }).slice(0, limit);
  }

  addLp(solo) {
    if (!solo || !solo.tier || solo.tier === 'NONE') return;
    const last = this.data.lp[this.data.lp.length - 1];
    const entry = { at: Date.now(), tier: solo.tier, division: solo.division, lp: solo.leaguePoints, wins: solo.wins, losses: solo.losses };
    if (last && last.tier === entry.tier && last.division === entry.division && last.lp === entry.lp && last.wins === entry.wins) return;
    this.data.lp.push(entry);
    this.data.lp = this.data.lp.slice(-300);
    this._save();
  }

  lp() { return this.data.lp; }
}

module.exports = { PlayerStore };
