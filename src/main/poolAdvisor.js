// Champions conseillés en sélection : selon ton poste, ton adversaire de lane
// (connu ou deviné), la méta OP.GG, tes résultats et ton style de jeu.
const EventEmitter = require('events');
const Playstyle = require('../shared/playstyle');
const { POSITION_TO_OPGG, guessLaneOpponent, sameChampion } = require('./opgg');

class PoolAdvisor extends EventEmitter {
  constructor({ watcher, opgg, builds, getProfile }) {
    super();
    this.watcher = watcher;
    this.opgg = opgg;
    this.builds = builds; // BuildAdvisor : liste des champions + choix d'adversaire partagé
    this.getProfile = getProfile;
    this.reset();
  }

  reset() {
    this.state = { status: 'idle', list: [], position: null, opponentName: null, opponentGuessed: false, style: null, error: null, hovered: null };
    this.lastKey = null;
  }

  getState() { return JSON.parse(JSON.stringify(this.state)); }
  _emit() { this.emit('state', this.getState()); }

  // Méta OP.GG d'un poste -> ids de champions
  async metaFor(opggPosition, champs) {
    const meta = await this.opgg.laneMeta(opggPosition);
    const list = Object.values(champs);
    return meta.map((m) => {
      const c = list.find((x) => sameChampion(m.name, x.alias) || sameChampion(m.name, x.name));
      return c ? { championId: c.id, tier: m.tier, winRate: m.winRate, roleRate: m.roleRate, games: m.games } : null;
    }).filter(Boolean);
  }

  championsForScoring(champs) {
    const out = {};
    for (const c of Object.values(champs)) out[c.id] = { name: c.name, roles: c.roles || [] };
    return out;
  }

  // Conseils pour un poste, sans adversaire (page Statistiques)
  async forPosition(position) {
    const champs = await this.builds._championMap();
    const opggPos = POSITION_TO_OPGG[position];
    let meta = [];
    try { meta = await this.metaFor(opggPos, champs); } catch (_) { /* hors ligne : tes champions seulement */ }
    return Playstyle.recommendPool({ position, profile: this.getProfile(), champions: this.championsForScoring(champs), meta, limit: 6 });
  }

  async update(cs) {
    if (!cs) return this.getState();
    const me = cs.myTeam.find((p) => p.isMe);
    if (!me) return this.getState();
    if (me.locked) {
      if (this.state.status !== 'locked') { this.state.status = 'locked'; this._emit(); }
      return this.getState();
    }
    let champs;
    try { champs = await this.builds._championMap(); } catch (_) { return this.getState(); }
    const position = me.position || this.builds.settings.get().lastPoolPosition || 'MIDDLE';
    const opggPos = POSITION_TO_OPGG[position] || 'mid';
    const enemies = cs.theirTeam.filter((p) => p.championId && champs[p.championId])
      .map((p) => ({ ...champs[p.championId], position: POSITION_TO_OPGG[p.position] || null }));
    // Bannis, et champions pris ou survolés par les autres joueurs
    const excluded = new Set([
      ...(cs.bans || []),
      ...cs.theirTeam.map((p) => p.championId).filter(Boolean),
      ...cs.myTeam.filter((p) => !p.isMe).map((p) => p.championId).filter(Boolean),
    ]);

    // Adversaire : choix manuel partagé avec la build, sinon poste connu, sinon deviné
    let opponent = null;
    let guessed = false;
    const chosen = this.builds.override.opponentId;
    if (chosen === 0) opponent = null;
    else if (chosen) opponent = enemies.find((e) => e.id === chosen) || null;
    else {
      opponent = enemies.find((e) => e.position === opggPos) || null;
      if (!opponent && enemies.length) {
        try { opponent = guessLaneOpponent(enemies, await this.opgg.laneMeta(opggPos)); guessed = Boolean(opponent); } catch (_) { /* méta indisponible */ }
      }
    }

    const profile = this.getProfile();
    const key = [position, opponent ? opponent.id : '-', [...excluded].sort().join(','), profile.games || 0].join('|');
    if (key === this.lastKey) return this.getState();
    this.lastKey = key;
    this.state = { ...this.state, status: 'loading', position, opponentName: opponent ? opponent.name : null, opponentGuessed: guessed, style: profile.style ? profile.style.label : null, error: null };
    this._emit();
    try {
      let meta = [];
      let vs = null;
      try { meta = await this.metaFor(opggPos, champs); } catch (_) { /* tes champions seulement */ }
      if (opponent) { try { vs = await this.opgg.vsOpponent({ opponentAlias: opponent.alias, position: opggPos }); } catch (_) { /* sans match-up */ } }
      if (this.lastKey !== key) return this.getState();
      const list = Playstyle.recommendPool({
        position, profile, champions: this.championsForScoring(champs), meta, vsOpponent: vs,
        opponentName: opponent ? opponent.name : null, excluded, limit: 6,
      });
      this.state = { ...this.state, status: 'ready', list, hasMatchup: Boolean(vs) };
    } catch (e) {
      this.state = { ...this.state, status: 'error', error: e.message || String(e) };
    }
    this._emit();
    return this.getState();
  }

  // Survole un champion dans la sélection (sans le verrouiller)
  async hover(championId) {
    const s = await this.watcher.request('/lol-champ-select/v1/session');
    const actions = (s.actions || []).flat();
    const mine = actions.find((a) => a.actorCellId === s.localPlayerCellId && a.type === 'pick' && !a.completed);
    if (!mine) throw new Error('ce n\'est pas (ou plus) le moment de choisir ton champion');
    await this.watcher.request(`/lol-champ-select/v1/session/actions/${mine.id}`, 5000, { method: 'PATCH', body: { championId } });
    this.state.hovered = championId;
    this._emit();
    return this.getState();
  }
}

module.exports = { PoolAdvisor };
