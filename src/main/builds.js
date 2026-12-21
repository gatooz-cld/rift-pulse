// Builds en sélection des champions : propose les runes, sorts et objets
// populaires (méta OP.GG) adaptés à l'adversaire de lane, et les applique
// dans le client League en un clic ou avec un raccourci.
const EventEmitter = require('events');
const crypto = require('crypto');
const { POSITION_TO_OPGG, guessLaneOpponent } = require('./opgg');

const OPGG_MODE_BY_QUEUE = { 420: 'ranked', 440: 'flex', 450: 'aram', 900: 'urf', 1900: 'urf', 1300: 'nexus_blitz' };
const PAGE_PREFIX = 'Rift Pulse';
const FLASH = 4;

class BuildAdvisor extends EventEmitter {
  constructor({ watcher, opgg, settings, translate = null }) {
    super();
    this.translate = translate; // conseil OP.GG (anglais) -> français
    this.watcher = watcher;
    this.opgg = opgg;
    this.settings = settings;
    this.champions = null; // id -> { id, alias, name }
    this.reset();
  }

  reset() {
    this.state = { status: 'idle', input: null, build: null, error: null, pageIndex: 0, applied: null };
    this.override = { opponentId: null, position: null };
    this.lastKey = null;
    this.autoAppliedFor = null;
    this.queueId = null;
  }

  _emit() { this.emit('state', this.getState()); }
  getState() { return JSON.parse(JSON.stringify(this.state)); }

  // Liste des champions lue dans le client : toujours à jour (nouveaux champions compris)
  async _championMap() {
    if (this.champions) return this.champions;
    const list = await this.watcher.request('/lol-game-data/assets/v1/champion-summary.json', 8000);
    this.champions = {};
    // Le client liste aussi les variantes des modes spéciaux (ex. « Jade_Annie »,
    // n° 60001, à côté d'Annie n° 1) : on ne garde que les vrais champions, une fois chacun
    const seen = new Set();
    for (const c of (list || []).slice().sort((x, y) => x.id - y.id)) {
      if (!(c.id > 0 && c.id < 3000) || /_/.test(c.alias || '') || seen.has(c.name)) continue;
      seen.add(c.name);
      this.champions[c.id] = { id: c.id, alias: c.alias, name: c.name, roles: c.roles || [] };
    }
    return this.champions;
  }

  async _queueId() {
    if (this.queueId != null) return this.queueId;
    try {
      const s = await this.watcher.request('/lol-gameflow/v1/session');
      this.queueId = (s && s.gameData && s.gameData.queue && s.gameData.queue.id) || 0;
    } catch (_) { this.queueId = 0; }
    return this.queueId;
  }

  setOverride({ opponentId, position }) {
    if (opponentId !== undefined) this.override.opponentId = opponentId;
    if (position !== undefined) this.override.position = position;
    this.lastKey = null;
    if (this.lastSession) return this.update(this.lastSession);
    return Promise.resolve(this.getState());
  }

  selectPage(index) {
    this.state.pageIndex = Math.max(0, Math.min(index, ((this.state.build && this.state.build.runePages) || []).length - 1));
    this._emit();
    return this.getState();
  }

  // Appelé à chaque lecture de la session de sélection (toutes les 2 s)
  async update(cs) {
    this.lastSession = cs;
    if (!cs) return this.getState();
    const champs = await this._championMap().catch(() => ({}));
    const me = cs.myTeam.find((p) => p.isMe);
    if (!me || !me.championId || !champs[me.championId]) {
      if (this.state.status !== 'waiting') { this.state = { ...this.state, status: 'waiting', input: null, build: null }; this._emit(); }
      return this.getState();
    }
    const queueId = await this._queueId();
    const mode = OPGG_MODE_BY_QUEUE[queueId] || 'ranked';
    const position = this.override.position || POSITION_TO_OPGG[me.position] || this.settings.get().lastBuildPosition || 'mid';
    const enemies = cs.theirTeam.filter((p) => p.championId && champs[p.championId])
      .map((p) => ({ ...champs[p.championId], position: POSITION_TO_OPGG[p.position] || null }));

    // Adversaire : choix manuel, sinon poste connu, sinon deviné avec la méta OP.GG
    let opponent = null;
    let guessed = false;
    if (mode === 'ranked' || mode === 'flex') {
      if (this.override.opponentId === 0) opponent = null;
      else if (this.override.opponentId) opponent = enemies.find((e) => e.id === this.override.opponentId) || null;
      else {
        opponent = enemies.find((e) => e.position === position) || null;
        if (!opponent && enemies.length) {
          try { opponent = guessLaneOpponent(enemies, await this.opgg.laneMeta(position)); guessed = Boolean(opponent); } catch (_) { /* méta indisponible */ }
        }
      }
    }

    const mine = champs[me.championId];
    const key = [mine.alias, position, mode, opponent ? opponent.alias : '-'].join('|');
    const input = {
      championId: mine.id, alias: mine.alias, name: mine.name, position, mode, locked: Boolean(me.locked),
      opponentId: opponent ? opponent.id : null, opponentName: opponent ? opponent.name : null, opponentGuessed: guessed,
      candidates: enemies.map((e) => ({ id: e.id, name: e.name })),
    };
    if (key === this.lastKey) {
      this.state.input = input;
      await this._maybeAutoApply();
      return this.getState();
    }
    this.lastKey = key;
    this.state = { ...this.state, status: 'loading', input, error: null, pageIndex: 0, applied: null };
    this._emit();
    try {
      let build;
      if (opponent) {
        try { build = await this.opgg.matchupBuild({ alias: mine.alias, opponentAlias: opponent.alias, position }); }
        catch (_) { build = await this.opgg.championBuild({ alias: mine.alias, position, mode }); }
      } else {
        build = await this.opgg.championBuild({ alias: mine.alias, position, mode });
      }
      if (this.lastKey !== key) return this.getState(); // la sélection a changé entre-temps
      if (!build.runePages.length) throw new Error('Pas assez de parties pour ce champion à ce poste.');
      if (build.tip && this.translate) {
        const fr = await this.translate(build.tip).catch(() => null);
        if (fr) build = { ...build, tip: fr, tipTranslated: true };
      }
      this.state = { ...this.state, status: 'ready', build, opponentName: input.opponentName };
      this.settings.set({ lastBuildPosition: position });
    } catch (e) {
      if (this.lastKey !== key) return this.getState();
      this.state = { ...this.state, status: 'error', error: e.message || String(e) };
    }
    this._emit();
    await this._maybeAutoApply();
    return this.getState();
  }

  async _maybeAutoApply() {
    const s = this.state;
    if (!this.settings.get().autoApplyBuild || s.status !== 'ready' || !s.input || !s.input.locked) return;
    const key = `${s.input.championId}|${s.input.position}`;
    if (this.autoAppliedFor === key) return;
    this.autoAppliedFor = key;
    await this.apply();
  }

  // ---------- Application dans le client ----------
  async apply({ runes = true, spells = true, items = true } = {}) {
    const s = this.state;
    if (s.status !== 'ready' || !s.build) throw new Error('Aucune build prête : verrouille (ou survole) ton champion.');
    const page = s.build.runePages[s.pageIndex] || s.build.runePages[0];
    const done = [];
    const errors = [];
    const step = async (label, fn) => { try { await fn(); done.push(label); } catch (e) { errors.push(`${label} : ${e.message}`); } };
    if (runes && page) await step('runes', () => this._applyRunes(page, s.input, s.build));
    if (spells && s.build.spells && s.build.spells[0]) await step('sorts', () => this._applySpells(s.build.spells[0].ids));
    if (items) await step('objets', () => this._applyItemSet(s.input, s.build));
    this.state.applied = { at: Date.now(), done, errors };
    this._emit();
    return this.getState();
  }

  async _applyRunes(page, input, build) {
    const vs = build.opponent ? ` vs ${input.opponentName || build.opponent}` : '';
    const name = `${PAGE_PREFIX} ${input.name}${vs}`.slice(0, 50);
    const body = { name, primaryStyleId: page.primaryStyleId, subStyleId: page.subStyleId, selectedPerkIds: page.perkIds, current: true };
    const pages = await this.watcher.request('/lol-perks/v1/pages');
    // On remplace la page créée par Rift Pulse (une seule à la fois)
    for (const p of pages || []) {
      if (p.isEditable && String(p.name || '').startsWith(PAGE_PREFIX)) {
        await this.watcher.request(`/lol-perks/v1/pages/${p.id}`, 5000, { method: 'DELETE' }).catch(() => {});
      }
    }
    try {
      await this.watcher.request('/lol-perks/v1/pages', 5000, { method: 'POST', body });
    } catch (e) {
      // Plus de place : on réécrit la page de runes actuelle si elle est modifiable
      const cur = await this.watcher.request('/lol-perks/v1/currentpage').catch(() => null);
      if (!cur || !cur.isEditable) throw new Error('plus de place pour une nouvelle page de runes : supprime-en une dans le client');
      await this.watcher.request(`/lol-perks/v1/pages/${cur.id}`, 5000, { method: 'PUT', body: { ...cur, ...body } });
    }
  }

  async _applySpells(ids) {
    if (!ids || ids.length < 2) throw new Error('sorts inconnus');
    let [a, b] = ids;
    // On garde Saut éclair sur la même touche qu'avant
    try {
      const session = await this.watcher.request('/lol-champ-select/v1/session');
      const me = (session.myTeam || []).find((p) => p.cellId === session.localPlayerCellId) || {};
      const flashOnF = me.spell2Id === FLASH;
      if (ids.includes(FLASH)) {
        const other = ids.find((x) => x !== FLASH);
        [a, b] = flashOnF ? [other, FLASH] : [FLASH, other];
      }
    } catch (_) { /* ordre par défaut */ }
    await this.watcher.request('/lol-champ-select/v1/session/my-selection', 5000, { method: 'PATCH', body: { spell1Id: a, spell2Id: b } });
  }

  async _applyItemSet(input, build) {
    const me = await this.watcher.request('/lol-summoner/v1/current-summoner');
    const path = `/lol-item-sets/v1/item-sets/${me.summonerId}/sets`;
    const current = await this.watcher.request(path).catch(() => null) || { itemSets: [] };
    const block = (type, ids) => ({ type, items: (ids || []).reduce((acc, id) => {
      const k = String(id);
      const found = acc.find((x) => x.id === k);
      if (found) found.count++; else acc.push({ id: k, count: 1 });
      return acc;
    }, []) });
    const wr = (x) => (x && x.winRate ? ` (${Math.round(x.winRate * 100)} % de victoires)` : '');
    const blocks = [];
    if (build.starter) blocks.push(block(`Départ${wr(build.starter)}`, build.starter.ids));
    if (build.core) blocks.push(block(`Objets principaux${wr(build.core)}`, build.core.ids));
    if (build.boots) blocks.push(block(`Bottes${wr(build.boots)}`, build.boots.ids));
    if (build.situational && build.situational.length) blocks.push(block('Selon la partie', build.situational.flatMap((x) => x.ids).filter((v, i, a) => a.indexOf(v) === i)));
    if (build.skills && build.skills.order) {
      // Un set d'objets ne peut pas contenir de compétences : on les met dans un titre de bloc
      blocks.push({ type: `Compétences : ${skillPriority(build.skills.order)} — ${build.skills.order.slice(0, 9).join(' ')}`, items: [{ id: '3340', count: 1 }] });
    }
    const vs = build.opponent ? ` vs ${input.opponentName || build.opponent}` : '';
    const set = {
      title: `${PAGE_PREFIX} ${input.name}${vs}`.slice(0, 75),
      type: 'custom', map: 'any', mode: 'any', priority: false, sortrank: 0, startedFrom: 'blank',
      associatedChampions: [input.championId], associatedMaps: [11, 12], preferredItemSlots: [],
      uid: crypto.randomUUID(), blocks,
    };
    const others = (current.itemSets || []).filter((x) => !(String(x.title || '').startsWith(PAGE_PREFIX) && (x.associatedChampions || []).includes(input.championId)));
    await this.watcher.request(path, 5000, {
      method: 'PUT',
      body: { accountId: me.accountId, timestamp: Date.now(), itemSets: [set, ...others] },
    });
  }
}

// « Q > W > E » d'après l'ordre de montée des compétences (hors R)
function skillPriority(order) {
  const maxedAt = {};
  const count = { Q: 0, W: 0, E: 0 };
  order.forEach((k, i) => { if (count[k] != null) { count[k]++; if (count[k] === 5) maxedAt[k] = i; } });
  return ['Q', 'W', 'E'].sort((x, y) => (maxedAt[x] ?? 99) - (maxedAt[y] ?? 99)).join(' > ');
}

module.exports = { BuildAdvisor, skillPriority, PAGE_PREFIX };
