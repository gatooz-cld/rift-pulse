// Mémoire locale des parties : l'historique du client ne renvoie que les
// dernières parties, alors Rift Pulse garde tout ce qu'il a vu (fichier JSON
// dans le dossier de l'app) pour des statistiques de plus en plus complètes.
// Contient aussi le détail calculé de chaque partie et l'évolution des LP.
const fs = require('fs');
const path = require('path');

const MAX_GAMES = 500;

class PlayerStore {
  constructor(dir) {
    this.file = path.join(dir, 'player-store.json');
    this.data = { puuid: null, games: {}, details: {}, lp: [] };
    try { this.data = { ...this.data, ...JSON.parse(fs.readFileSync(this.file, 'utf8')) }; } catch (_) { /* première fois */ }
  }

  _save() {
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      fs.writeFileSync(this.file, JSON.stringify(this.data));
    } catch (e) { console.warn('Statistiques non sauvegardées', e.message); }
  }

  // Un autre compte s'est connecté : on repart de zéro pour ne pas mélanger
  setPlayer(puuid) {
    if (!puuid || this.data.puuid === puuid) return;
    this.data = { puuid, games: {}, details: {}, lp: [] };
    this._save();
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
  missingDetails(queues, limit) {
    return this.games().filter((g) => queues.includes(g.queueId) && !g.remake && !this.data.details[g.gameId]).slice(0, limit);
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
