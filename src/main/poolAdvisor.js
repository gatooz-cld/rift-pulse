// Champions conseillés en sélection : selon ton poste, ton adversaire de lane
// (connu ou deviné), la méta OP.GG, tes résultats et ton style de jeu.
// Aussi : bans conseillés et duo bot lane (synergies OP.GG).
const EventEmitter = require('events');
const Playstyle = require('../shared/playstyle');
const { POSITION_TO_OPGG, guessLaneOpponent, sameChampion } = require('./opgg');

class PoolAdvisor extends EventEmitter {
  constructor({ watcher, opgg, builds, getProfile, getHistory = () => ({ games: [], details: {} }) }) {
    super();
    this.getHistory = getHistory;
    this.watcher = watcher;
    this.opgg = opgg;
    this.builds = builds; // BuildAdvisor : liste des champions + choix d'adversaire partagé
    this.getProfile = getProfile;
    this.reset();
  }

  reset() {
    this.state = { status: 'idle', list: [], position: null, opponentName: null, opponentGuessed: false, style: null, error: null, hovered: null, bans: null, duo: null };
    this.lastKey = null;
    this.lastBanKey = null;
    this.lastDuoKey = null;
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
    let champs;
    try { champs = await this.builds._championMap(); } catch (_) { return this.getState(); }
    await this._updateBans(cs, me, champs).catch((e) => console.warn('Bans conseillés', e.message));
    await this._updateDuo(cs, me, champs).catch((e) => console.warn('Duo bot', e.message));
    if (me.locked) {
      if (this.state.status !== 'locked') { this.state.status = 'locked'; this._emit(); }
      return this.getState();
    }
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
      // Ton bilan personnel contre cet adversaire, champion par champion
      const pairs = {};
      if (opponent) {
        const { games, details } = this.getHistory();
        for (const c of profile.champions || []) pairs[c.championId] = Playstyle.pairRecord(games, details, c.championId, opponent.id);
      }
      const list = Playstyle.recommendPool({
        position, profile, champions: this.championsForScoring(champs), meta, vsOpponent: vs,
        opponentName: opponent ? opponent.name : null, excluded, limit: 6, pairs, bonus: (this.state.duo && this.state.duo.bonus) || {},
      });
      this.state = { ...this.state, status: 'ready', list, hasMatchup: Boolean(vs) };
    } catch (e) {
      this.state = { ...this.state, status: 'error', error: e.message || String(e) };
    }
    this._emit();
    return this.getState();
  }

  // ---------- Bans conseillés ----------
  // Les champions qui battent le mieux TES champions à ce poste (OP.GG), et
  // les champions forts et souvent bannis à ce poste ce patch.
  async _updateBans(cs, me, champs) {
    const position = me.position || this.builds.settings.get().lastPoolPosition || 'MIDDLE';
    const opggPos = POSITION_TO_OPGG[position] || 'mid';
    const profile = this.getProfile();
    // Exclus : déjà bannis ou pris, et TES champions (joués 3 fois ou plus) : on ne bannit pas son propre champion
    const myPool = (profile.champions || []).filter((c) => c.games >= 3).map((c) => c.championId);
    const taken = new Set([...(cs.bans || []), ...cs.theirTeam.map((p) => p.championId), ...cs.myTeam.map((p) => p.championId), ...myPool].filter(Boolean));
    const banDone = cs.myBan ? cs.myBan.completed : true;
    const mine = (profile.champions || []).filter((c) => (c.positions[position] || 0) >= 2).slice(0, 2);
    const key = [position, mine.map((c) => c.championId).join(','), [...taken].sort().join(','), banDone].join('|');
    if (key === this.lastBanKey) return;
    this.lastBanKey = key;
    if (banDone && !cs.myBan) { this.state.bans = null; return; }

    const threat = {}; // championId -> { score, text }
    for (const c of mine) {
      if (!champs[c.championId]) continue;
      let vs = {};
      try { vs = await this.opgg.vsOpponent({ opponentAlias: champs[c.championId].alias, position: opggPos }); } catch (_) { /* hors ligne */ }
      for (const [id, v] of Object.entries(vs)) {
        if (v.games < 200) continue;
        const sc = clamp01((v.winRate - 0.5) / 0.08);
        if (!threat[id] || sc > threat[id].score) threat[id] = { score: sc, text: `${champs[c.championId].name} ne gagne que ${Math.round((1 - v.winRate) * 1000) / 10} % contre lui` };
      }
    }
    let meta = [];
    try { meta = await this.metaFor(opggPos, champs); } catch (_) { /* hors ligne */ }
    const metaById = Object.fromEntries(meta.map((m) => [m.championId, m]));
    let rawMeta = [];
    try { rawMeta = await this.opgg.laneMeta(opggPos); } catch (_) { /* hors ligne */ }
    const banRate = {};
    for (const m of meta) {
      const r = rawMeta.find((x) => champs[m.championId] && (sameChampion(x.name, champs[m.championId].alias) || sameChampion(x.name, champs[m.championId].name)));
      if (r) banRate[m.championId] = r.banRate || 0;
    }
    const ids = new Set([...Object.keys(threat).map(Number), ...meta.filter((m) => m.tier <= 2 && m.roleRate >= 0.25).map((m) => m.championId)]);
    const list = [];
    for (const id of ids) {
      if (taken.has(id) || !champs[id]) continue;
      const m = metaById[id];
      const t = threat[id] ? threat[id].score : 0;
      const metaScore = m ? ((m.tier <= 1 ? 1 : m.tier <= 2 ? 0.7 : 0.35) * 0.5 + Math.min((banRate[id] || 0) / 0.2, 1) * 0.5) : 0;
      const score = mine.length ? 0.6 * t + 0.4 * metaScore : metaScore;
      const reasons = [];
      if (threat[id] && t > 0) reasons.push({ kind: 'bad', text: threat[id].text });
      if (m) reasons.push({ kind: m.tier <= 2 ? 'good' : 'neutral', text: `tier ${m.tier} ce patch` });
      if (banRate[id] >= 0.05) reasons.push({ kind: 'neutral', text: `banni dans ${Math.round(banRate[id] * 100)} % des parties` });
      list.push({ championId: id, name: champs[id].name, score, reasons });
    }
    list.sort((a, b) => b.score - a.score);
    this.state.bans = { list: list.slice(0, 5), done: banDone, basedOn: mine.map((c) => champs[c.championId] && champs[c.championId].name).filter(Boolean) };
    this._emit();
  }

  // ---------- Duo bot lane ----------
  async _updateDuo(cs, me, champs) {
    const PARTNER = { BOTTOM: 'UTILITY', UTILITY: 'BOTTOM' };
    const partnerPos = PARTNER[me.position];
    if (!partnerPos) { if (this.state.duo) { this.state.duo = null; this._emit(); } return; }
    const partner = cs.myTeam.find((p) => !p.isMe && p.position === partnerPos);
    const myChamp = me.championId && champs[me.championId];
    const partnerChamp = partner && partner.championId && champs[partner.championId];
    const key = [me.position, myChamp ? myChamp.id : '-', partnerChamp ? partnerChamp.id : '-'].join('|');
    if (key === this.lastDuoKey) return;
    this.lastDuoKey = key;
    const myO = POSITION_TO_OPGG[me.position];
    const pO = POSITION_TO_OPGG[partnerPos];
    const duo = { partnerRole: partnerPos === 'UTILITY' ? 'support' : 'ADC', myChampion: myChamp ? myChamp.name : null, partnerChampion: partnerChamp ? partnerChamp.name : null, list: [], pair: null, bonus: {} };
    if (myChamp) {
      // Meilleurs partenaires pour TON champion, et note du duo actuel
      const syn = await this.opgg.synergies({ alias: myChamp.alias, myPosition: myO, partnerPosition: pO });
      duo.mode = 'partners';
      duo.list = syn.filter((x) => x.games >= 200).slice(0, 5);
      if (partnerChamp) duo.pair = syn.find((x) => x.championId === partnerChamp.id) || { championId: partnerChamp.id, name: partnerChamp.name, games: 0, winRate: null };
    } else if (partnerChamp) {
      // Ton partenaire a choisi : quels champions vont bien avec lui ?
      const syn = await this.opgg.synergies({ alias: partnerChamp.alias, myPosition: pO, partnerPosition: myO });
      duo.mode = 'forMe';
      duo.list = syn.filter((x) => x.games >= 200).slice(0, 5);
      for (const x of syn) {
        if (x.games >= 200 && x.winRate >= 0.52) duo.bonus[x.championId] = { value: Math.min(0.06, (x.winRate - 0.5) * 1.5), text: `bon duo avec ${partnerChamp.name} (${Math.round(x.winRate * 1000) / 10} %)` };
      }
    } else duo.mode = 'waiting';
    this.state.duo = duo;
    this.lastKey = null; // le classement des champions intègre le bonus de duo
    this._emit();
  }

  // Survole un ban (sans le valider)
  async hoverBan(championId) {
    const s = await this.watcher.request('/lol-champ-select/v1/session');
    const mine = (s.actions || []).flat().find((a) => a.actorCellId === s.localPlayerCellId && a.type === 'ban' && !a.completed);
    if (!mine) throw new Error('ce n\'est pas (ou plus) le moment de bannir');
    await this.watcher.request(`/lol-champ-select/v1/session/actions/${mine.id}`, 5000, { method: 'PATCH', body: { championId } });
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

function clamp01(x) { return Math.max(0, Math.min(1, x)); }

module.exports = { PoolAdvisor };
