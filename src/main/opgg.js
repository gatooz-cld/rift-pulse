// Builds « méta » et match-ups depuis le serveur public d'OP.GG pour les
// applications (MCP, https://mcp-api.op.gg/mcp). Données recalculées par
// OP.GG à chaque patch : runes, sorts, objets, ordre des compétences, et
// builds spécifiques contre un adversaire.

const DEFAULT_URL = 'https://mcp-api.op.gg/mcp';
const CLIENT_APP = 'RiftPulse/0.6';

// ---------- Décodeur du format texte de lol_get_champion_analysis ----------
// Exemple :  class Runes: id,primary_page_id,...
//            LolGetChampionAnalysis(Data([...],Runes(8112,8100,"Domination",[...]),...))
function parseRepr(text) {
  const classes = {};
  const lines = String(text).split(/\r?\n/);
  let body = '';
  for (const line of lines) {
    const m = line.match(/^class (\w+): (.*)$/);
    if (m) classes[m[1]] = m[2].split(',').map((s) => s.trim()).filter(Boolean);
    else if (/^\w+\(/.test(line.trim()) && !body) body = line.trim();
  }
  if (!body) throw new Error('Réponse OP.GG illisible');
  let i = 0;
  const ws = () => { while (/\s/.test(body[i])) i++; };
  function value() {
    ws();
    const ch = body[i];
    if (ch === '"' || ch === "'") {
      const q = ch; i++;
      let s = '';
      while (i < body.length && body[i] !== q) {
        if (body[i] === '\\') { i++; const e = body[i]; s += e === 'n' ? '\n' : e; } else s += body[i];
        i++;
      }
      i++;
      return s;
    }
    if (ch === '[') {
      i++; const arr = [];
      ws();
      if (body[i] === ']') { i++; return arr; }
      for (;;) { arr.push(value()); ws(); if (body[i] === ',') { i++; continue; } if (body[i] === ']') { i++; break; } throw new Error(`',' ou ']' attendu en ${i}`); }
      return arr;
    }
    const num = body.slice(i).match(/^-?\d+(\.\d+)?(e[-+]?\d+)?/i);
    if (num) { i += num[0].length; return Number(num[0]); }
    const word = body.slice(i).match(/^\w+/);
    if (!word) throw new Error(`Valeur inattendue en ${i}`);
    i += word[0].length;
    if (word[0] === 'None' || word[0] === 'null') return null;
    if (word[0] === 'True' || word[0] === 'true') return true;
    if (word[0] === 'False' || word[0] === 'false') return false;
    ws();
    if (body[i] !== '(') return word[0];
    i++;
    const args = [];
    ws();
    if (body[i] === ')') i++;
    else {
      for (;;) { args.push(value()); ws(); if (body[i] === ',') { i++; continue; } if (body[i] === ')') { i++; break; } throw new Error(`',' ou ')' attendu en ${i}`); }
    }
    const fields = classes[word[0]];
    if (!fields) return args;
    const obj = {};
    fields.forEach((f, k) => { obj[f] = args[k]; });
    return obj;
  }
  return value();
}

// « MonkeyKing » -> « MONKEY_KING », « JarvanIV » -> « JARVAN_IV »
function toOpggName(alias) {
  return String(alias)
    .replace(/([a-z])([A-Z])/g, '$1_$2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1_$2')
    .replace(/[^A-Za-z0-9_]/g, '')
    .toUpperCase();
}

// Postes du client League -> postes OP.GG
const POSITION_TO_OPGG = { TOP: 'top', JUNGLE: 'jungle', MIDDLE: 'mid', BOTTOM: 'adc', UTILITY: 'support' };
const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[^a-z0-9]/g, '');
const NAME_ALIASES = { wukong: 'monkeyking', nunuwillump: 'nunu', renataglasc: 'renata' };
const sameChampion = (displayName, alias) => {
  const n = norm(displayName);
  return n === norm(alias) || NAME_ALIASES[n] === norm(alias);
};

// ---------- Mise en forme commune (méta ou match-up) ----------
const pct = (o) => (o && o.play ? { winRate: o.win / o.play, pickRate: o.pick_rate, games: o.play } : {});
const itemBlock = (o) => (o && o.ids ? { ids: o.ids, names: o.ids_names || [], ...pct(o) } : null);
const runePage = (r) => (r && r.primary_page_id ? {
  primaryStyleId: r.primary_page_id,
  subStyleId: r.secondary_page_id,
  primaryName: r.primary_page_name,
  subName: r.secondary_page_name,
  perkIds: [...(r.primary_rune_ids || []), ...(r.secondary_rune_ids || []), ...(r.stat_mod_ids || [])],
  perkNames: [...(r.primary_rune_names || []), ...(r.secondary_rune_names || [])],
  ...pct(r),
} : null);
const asList = (x) => (Array.isArray(x) ? x : x ? [x] : []);

function normalizeAnalysis(parsed, { alias, position }) {
  const d = (parsed && parsed.data) || {};
  const avg = (d.summary && d.summary.average_stats) || {};
  const situational = [...asList(d.fourth_items), ...asList(d.fifth_items), ...asList(d.sixth_items)];
  return {
    source: 'meta', champion: alias, position, opponent: null,
    winRate: avg.win_rate, pickRate: avg.pick_rate, games: avg.play, tier: avg.tier,
    runePages: asList(d.runes).map(runePage).filter(Boolean),
    spells: asList(d.summoner_spells).map(itemBlock).filter(Boolean),
    starter: itemBlock(asList(d.starter_items)[0]),
    boots: itemBlock(asList(d.boots)[0]),
    core: itemBlock(asList(d.core_items)[0]),
    situational: withoutCore(dedupeItems(situational.map(itemBlock).filter(Boolean)), d).slice(0, 6),
    skills: asList(d.skills)[0] ? { order: asList(d.skills)[0].order, ...pct(asList(d.skills)[0]) } : null,
    counters: asList(d.strong_counters).map((c) => ({ name: c.champion_name, winRate: c.win_rate, games: c.play })),
  };
}

function normalizeMatchup(json, { alias, position, opponent }) {
  const d = (json && json.data) || {};
  const pages = [];
  for (const group of asList(d.rune_pages)) for (const b of asList(group.builds)) pages.push(b);
  const runePages = (pages.length ? pages : asList(d.runes)).map(runePage).filter(Boolean)
    .sort((a, b) => (b.games || 0) - (a.games || 0));
  const situational = asList(d.last_items).map(itemBlock).filter(Boolean)
    .filter((x) => x.games >= 20).sort((a, b) => b.games - a.games);
  // Taux de victoire contre CET adversaire (liste des match-ups)
  const vs = asList(d.counters).find((c) => sameChampion(c.champion_name, opponent) || norm(c.champion_name) === norm(json.opponent_champion));
  return {
    source: 'matchup', champion: alias, position, opponent,
    winRate: vs && vs.play ? vs.win / vs.play : undefined, games: vs ? vs.play : undefined,
    runePages: dedupePages(runePages).slice(0, 4),
    spells: asList(d.summoner_spells).map(itemBlock).filter(Boolean).slice(0, 3),
    starter: itemBlock(asList(d.starter_items)[0]),
    boots: itemBlock(asList(d.boots)[0]),
    core: itemBlock(asList(d.core_items)[0]),
    coreAlternatives: asList(d.core_items).slice(1, 4).map(itemBlock).filter(Boolean),
    situational: withoutCore(dedupeItems(situational), d).slice(0, 6),
    skills: asList(d.skills)[0] ? { order: asList(d.skills)[0].order, ...pct(asList(d.skills)[0]) } : null,
    tip: d.opponent_champion_tip || null,
    laneAdvantage: d.lane_advantage_champion || null,
    soloKillAdvantage: d.lane_solo_kill_advantage_champion || null,
    playStyle: d.recommended_play_style || null,
  };
}

// Objets « au choix » : sans ceux déjà dans la build principale
function withoutCore(list, d) {
  const taken = new Set([d.core_items, d.boots, d.starter_items].flatMap((x) => asList(x)[0] ? asList(x)[0].ids : []));
  return list.filter((x) => x.ids.some((id) => !taken.has(id)));
}

function dedupeItems(list) {
  const seen = new Set();
  return list.filter((x) => { const k = x.ids.join(','); if (seen.has(k)) return false; seen.add(k); return true; });
}
function dedupePages(list) {
  const seen = new Set();
  return list.filter((p) => { const k = p.perkIds.join(','); if (seen.has(k)) return false; seen.add(k); return true; });
}

const ANALYSIS_FIELDS = [
  'data.runes.{id,pick_rate,play,win,primary_page_id,primary_page_name,primary_rune_ids[],primary_rune_names[],secondary_page_id,secondary_page_name,secondary_rune_ids[],secondary_rune_names[],stat_mod_ids[]}',
  'data.core_items.{ids[],ids_names[],pick_rate,play,win}',
  'data.boots.{ids[],ids_names[],pick_rate,win,play}',
  'data.starter_items.{ids[],ids_names[],pick_rate,win,play}',
  'data.summoner_spells.{ids[],ids_names[],pick_rate,win,play}',
  'data.skills.{order[],pick_rate,win,play}',
  'data.fourth_items[].{ids[],ids_names[],pick_rate,win,play}',
  'data.fifth_items[].{ids[],ids_names[],pick_rate,win,play}',
  'data.sixth_items[].{ids[],ids_names[],pick_rate,win,play}',
  'data.strong_counters[].{champion_id,champion_name,win_rate,play}',
  'data.summary.average_stats.{win_rate,pick_rate,ban_rate,play,tier,rank}',
];

class OpggClient {
  constructor({ fetchImpl = globalThis.fetch, url = DEFAULT_URL, lang = 'fr_FR' } = {}) {
    this.fetch = fetchImpl;
    this.url = url;
    this.lang = lang;
    this.session = null;
    this.nextId = 1;
    this.cache = new Map(); // clé -> { at, value }
  }

  async _post(body) {
    const res = await this.fetch(this.url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        ...(this.session ? { 'mcp-session-id': this.session } : {}),
      },
      body: JSON.stringify({ jsonrpc: '2.0', ...body }),
    });
    const sid = res.headers.get('mcp-session-id');
    if (sid) this.session = sid;
    const txt = await res.text();
    if (!res.ok && res.status !== 202) {
      const err = new Error(`OP.GG a répondu ${res.status}`);
      err.status = res.status;
      throw err;
    }
    if (!txt) return null;
    if ((res.headers.get('content-type') || '').includes('event-stream')) {
      const data = txt.split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5)).join('');
      return data ? JSON.parse(data) : null;
    }
    return JSON.parse(txt);
  }

  async _init() {
    this.session = null;
    await this._post({ id: this.nextId++, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'rift-pulse', version: '0.6.0' } } });
    await this._post({ method: 'notifications/initialized', params: {} });
    this.ready = true;
  }

  async callTool(name, args) {
    for (let attempt = 0; attempt < 2; attempt++) {
      if (!this.ready) await this._init();
      try {
        const r = await this._post({ id: this.nextId++, method: 'tools/call', params: { name, arguments: { client_app: CLIENT_APP, ...args } } });
        if (r && r.error) throw new Error(r.error.message || 'Erreur OP.GG');
        const text = ((r && r.result && r.result.content) || []).map((c) => c.text || '').join('\n');
        if (r.result.isError) throw new Error(text.slice(0, 200) || 'Erreur OP.GG');
        return text;
      } catch (e) {
        // Session expirée : on en rouvre une et on réessaie une fois
        if (attempt === 0 && (e.status === 400 || e.status === 404)) { this.ready = false; continue; }
        throw e;
      }
    }
    throw new Error('OP.GG injoignable');
  }

  async _cached(key, ttlMs, fn) {
    const hit = this.cache.get(key);
    if (hit && Date.now() - hit.at < ttlMs) return hit.value;
    const value = await fn();
    this.cache.set(key, { at: Date.now(), value });
    return value;
  }

  // Build la plus jouée (méta) pour un champion et un poste
  championBuild({ alias, position, mode = 'ranked' }) {
    return this._cached(`build|${alias}|${position}|${mode}`, 3600e3, async () => {
      const text = await this.callTool('lol_get_champion_analysis', {
        champion: toOpggName(alias), position, game_mode: mode, lang: this.lang, desired_output_fields: ANALYSIS_FIELDS,
      });
      return normalizeAnalysis(parseRepr(text), { alias, position });
    });
  }

  // Guide brut d'un match-up (JSON OP.GG complet), partagé par la build,
  // le bilan contre un adversaire et les conseils de lane
  matchupRaw({ alias, opponentAlias, position }) {
    return this._cached(`guide|${alias}|${opponentAlias}|${position}`, 3600e3, async () => {
      const text = await this.callTool('lol_get_lane_matchup_guide', {
        position, my_champion: toOpggName(alias), opponent_champion: toOpggName(opponentAlias), lang: this.lang,
      });
      return JSON.parse(text);
    });
  }

  // Build adaptée à l'adversaire de lane
  async matchupBuild({ alias, opponentAlias, position }) {
    const json = await this.matchupRaw({ alias, opponentAlias, position });
    return normalizeMatchup(json, { alias, position, opponent: opponentAlias });
  }

  // Bilan de l'adversaire contre chaque champion de la lane (un seul appel) :
  // renvoie { championId: { winRate du candidat CONTRE l'adversaire, games } }
  vsOpponent({ opponentAlias, position, versusAlias }) {
    return this._cached(`vs|${opponentAlias}|${position}`, 3600e3, async () => {
      const json = await this.matchupRaw({ alias: opponentAlias, opponentAlias: versusAlias || (opponentAlias === 'Ahri' ? 'Zed' : 'Ahri'), position });
      const d = json.data || {};
      const out = {};
      for (const c of asList(d.counters)) {
        // « win » = victoires de l'adversaire contre ce champion
        if (c.play >= 100) out[c.champion_id] = { winRate: 1 - c.win / c.play, games: c.play };
      }
      return out;
    });
  }

  // Profil OP.GG d'un joueur : rang, série en cours, champions les plus joués
  summonerProfile({ gameName, tagLine, region }) {
    return this._cached(`profile|${region}|${gameName}#${tagLine}`.toLowerCase(), 30 * 60e3, async () => {
      const text = await this.callTool('lol_get_summoner_profile', {
        game_name: gameName, tag_line: tagLine, region, lang: this.lang,
        desired_output_fields: [
          'data.summoner.{game_name,tagline,level}',
          'data.summoner.league_stats[].{game_type,win,lose,is_hot_streak}',
          'data.summoner.league_stats[].tier_info.{tier,division,lp}',
          'data.summoner.most_champions.champion_stats[].{champion_name,id,play,win,kill,death,assist}',
        ],
      });
      const sm = (parseRepr(text).data || {}).summoner || {};
      const ROMAN = { 1: 'I', 2: 'II', 3: 'III', 4: 'IV' };
      const solo = asList(sm.league_stats).find((l) => l.game_type === 'SOLORANKED');
      const ti = (solo && solo.tier_info) || {};
      return {
        level: sm.level,
        solo: ti.tier ? { tier: String(ti.tier).toUpperCase(), division: ROMAN[ti.division] || ti.division, lp: ti.lp, wins: solo.win, losses: solo.lose, hotStreak: Boolean(solo.is_hot_streak) } : null,
        champions: asList(sm.most_champions && sm.most_champions.champion_stats).map((c) => ({
          id: c.id, name: c.champion_name, games: c.play, wins: c.win, kda: (c.kill + c.assist) / Math.max(1, c.death),
        })),
      };
    });
  }

  // Synergies : meilleurs partenaires à un poste pour un champion
  synergies({ alias, myPosition, partnerPosition }) {
    return this._cached(`syn|${alias}|${myPosition}|${partnerPosition}`, 3600e3, async () => {
      const text = await this.callTool('lol_get_champion_synergies', {
        champion: toOpggName(alias), my_position: myPosition, synergy_position: partnerPosition, lang: this.lang,
        desired_output_fields: ['data.synergies[].{synergy_champion_id,synergy_champion_name,play,win,win_rate,score_rank}', 'data.synergies[].synergy_tier_data.{tier}'],
      });
      return asList((parseRepr(text).data || {}).synergies).map((x) => ({
        championId: x.synergy_champion_id, name: x.synergy_champion_name, games: x.play, winRate: x.play ? x.win / x.play : x.win_rate,
        rank: x.score_rank, tier: x.synergy_tier_data ? x.synergy_tier_data.tier : null,
      }));
    });
  }

  // Champions joués à un poste (pour deviner l'adversaire de lane en sélection)
  laneMeta(position) {
    return this._cached(`meta|${position}`, 6 * 3600e3, async () => {
      const text = await this.callTool('lol_list_lane_meta_champions', {
        position, desired_output_fields: [`data.positions.${position}[].{champion,role_rate,play,tier,win_rate,pick_rate,ban_rate}`],
      });
      const parsed = parseRepr(text);
      const list = (parsed.data && parsed.data.positions && parsed.data.positions[position]) || [];
      return list.map((c) => ({ name: c.champion, roleRate: c.role_rate, games: c.play, tier: c.tier, winRate: c.win_rate, pickRate: c.pick_rate, banRate: c.ban_rate }));
    });
  }
}

// Devine l'adversaire de lane parmi les picks ennemis (le plus joué à ce poste)
function guessLaneOpponent(enemies, meta) {
  let best = null;
  for (const e of enemies) {
    const m = meta.find((x) => sameChampion(x.name, e.alias));
    const score = m ? m.roleRate * Math.log10(10 + m.games) : 0;
    if (score > 0 && (!best || score > best.score)) best = { ...e, score };
  }
  return best;
}

module.exports = {
  OpggClient, parseRepr, toOpggName, normalizeAnalysis, normalizeMatchup, guessLaneOpponent, POSITION_TO_OPGG, sameChampion,
};
