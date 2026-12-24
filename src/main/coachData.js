// Prépare les données envoyées au coach IA : un résumé compact et chiffré
// d'une partie (détail + chronologie lus dans le client League) ou de tes
// tendances sur plusieurs parties.
const Benchmarks = require('../shared/benchmarks');
const Playstyle = require('../shared/playstyle');
const { QUEUES, POSITIONS, groupGames, QUEUE_GROUPS } = require('../shared/common');

// ---------- Noms des champions / objets (Data Dragon, en cache) ----------
let staticData = null;
async function loadStatic() {
  if (staticData) return staticData;
  const out = { champs: {}, items: {}, itemInfo: {} };
  try {
    const versions = await (await fetch('https://ddragon.leagueoflegends.com/api/versions.json')).json();
    const v = versions[0];
    const [c, i] = await Promise.all([
      fetch(`https://ddragon.leagueoflegends.com/cdn/${v}/data/fr_FR/champion.json`).then((r) => r.json()),
      fetch(`https://ddragon.leagueoflegends.com/cdn/${v}/data/fr_FR/item.json`).then((r) => r.json()),
    ]);
    for (const ch of Object.values(c.data || {})) out.champs[ch.key] = ch.name;
    out.itemInfo = {};
    for (const [id, it] of Object.entries(i.data || {})) {
      out.items[id] = it.name;
      const gold = (it.gold && it.gold.total) || 0;
      // Objet légendaire : fin de chaîne (n'améliore plus rien), cher, pas des bottes
      out.itemInfo[id] = { name: it.name, gold, base: (it.gold && it.gold.base) || gold, legendary: gold >= 2200 && !(it.into && it.into.length) && !(it.tags || []).includes('Boots') && !(it.tags || []).includes('Consumable') };
    }
    staticData = out;
  } catch (_) { /* hors ligne : on garde les identifiants */ }
  return out;
}
const champName = (s, id) => s.champs[id] || `Champion #${id}`;
const itemName = (s, id) => s.items[id] || `Objet #${id}`;

const { assignPositions, riotPosition } = require('./positions');

const r1 = (x) => Math.round(x * 10) / 10;
const OBJECTIVE_NAMES = {
  DRAGON: 'Dragon', HORDE: 'Larve du Néant', RIFTHERALD: 'Héraut', BARON_NASHOR: 'Baron Nashor', ATAKHAN: 'Atakhan',
  TOWER_BUILDING: 'Tour', INHIBITOR_BUILDING: 'Inhibiteur',
};
const APP_VERSION = (() => { try { return require('../../package.json').version; } catch (_) { return null; } })();
// Qui a posé la ward (selon la version de la chronologie)
const wardOwner = (x) => x.creatorId || x.participantId || null;
const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);
const mmss = (ms) => { const s = Math.floor(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

// Côté de la carte d'une position (la rivière suit à peu près x + y = 14 800)
function mapSide(pos, teamId) {
  if (!pos || pos.x == null) return null;
  const blueSide = pos.x + pos.y < 14800;
  const own = teamId === 100 ? blueSide : !blueSide;
  return own ? 'moitié alliée de la carte' : 'moitié ennemie de la carte';
}

// ---------- Contexte d'une mort (calculé depuis la chronologie) ----------
// Les positions de la chronologie sont relevées une fois par minute : celles
// des joueurs autour de la mort sont donc approximatives (± 30 s).
const dist = (a, b) => (a && b && a.x != null && b.x != null ? Math.hypot(a.x - b.x, a.y - b.y) : null);
function deathContext(e, { frames, events, parts, me, opp, myTeam, positionOf, champOf, itemCost = null, wardsKnown = true }) {
  const t = e.timestamp;
  const pid = me.participantId;
  const at = frames[Math.min(frames.length - 1, Math.round(t / 60000))] || {};
  const before = frames[Math.min(frames.length - 1, Math.floor(t / 60000))] || {};
  const pf = (f, id) => (f.participantFrames || {})[String(id)] || null;
  const mineAt = pf(at, pid); const killerAt = e.killerId ? pf(at, e.killerId) : null;
  const allies = parts.filter((p) => p.teamId === myTeam && p.participantId !== pid);
  const enemies = parts.filter((p) => p.teamId !== myTeam);
  const near = (list, r) => list.filter((p) => { const d = dist(pf(at, p.participantId) && pf(at, p.participantId).position, e.position); return d != null && d < r; }).length;
  const junglerDistance = (team) => {
    const j = team.find((p) => positionOf(p) === 'JUNGLE');
    if (!j || j.participantId === pid) return null;
    const d = dist(pf(at, j.participantId) && pf(at, j.participantId).position, e.position);
    return d == null ? null : d < 1500 ? 'à côté' : d < 3500 ? 'proche' : 'loin';
  };
  const lastBuy = events.filter((x) => x.type === 'ITEM_PURCHASED' && x.participantId === pid && x.timestamp < t).pop();
  const mb = pf(before, pid);
  let unspent = mb && mb.currentGold != null ? mb.currentGold : null;
  let unspentEstimated = false;
  if (unspent == null && mb && mb.totalGold != null && itemCost) {
    // Or gagné jusqu'ici moins le prix des achats (moins les annulations) : estimation
    const atMs = Math.floor(t / 60000) * 60000;
    let spent = 0;
    for (const x of events) {
      if (x.timestamp > atMs || x.participantId !== pid) continue;
      if (x.type === 'ITEM_PURCHASED') spent += itemCost(x.itemId);
      else if (x.type === 'ITEM_UNDO') spent -= itemCost(x.beforeId || x.itemId);
      else if (x.type === 'ITEM_SOLD') spent -= Math.round(itemCost(x.itemId) * 0.7);
    }
    unspent = Math.max(0, mb.totalGold - 500 - spent);
    unspentEstimated = true;
  }
  const out = {
    temps: mmss(t),
    phase: t < 14 * 60000 ? 'phase de lane' : t < 25 * 60000 ? 'milieu de partie' : 'fin de partie',
    tue_par: champOf[e.killerId] || 'tour/sbires',
    tue_par_ton_adversaire_direct: Boolean(opp && e.killerId === opp.participantId),
    ennemis_impliques: 1 + (e.assistingParticipantIds || []).length,
    allies_proches: near(allies, 2500),
    endroit: mapSide(e.position, myTeam),
    ton_jungler: junglerDistance(allies),
    jungler_ennemi: junglerDistance(enemies),
    or_non_depense: unspent,
    ...(unspentEstimated ? { or_non_depense_estime: true } : {}),
    dernier_achat_il_y_a_s: lastBuy ? Math.round((t - lastBuy.timestamp) / 1000) : null,
    wards_posees_2_min_avant: wardsKnown ? events.filter((x) => x.type === 'WARD_PLACED' && wardOwner(x) === pid && x.timestamp <= t && x.timestamp > t - 120000).length : null,
  };
  if (mineAt && killerAt) {
    out.niveau_toi_vs_tueur = `${mineAt.level} vs ${killerAt.level}`;
    out.ecart_or_total_vs_tueur = (mineAt.totalGold || 0) - (killerAt.totalGold || 0);
  }
  return out;
}

// ---------- Une partie ----------
async function buildGamePayload(lcu, gameId, ctx) {
  const s = await loadStatic();
  const game = await lcu.watcher.request(`/lol-match-history/v1/games/${gameId}`, 8000);
  let timeline = null;
  try { timeline = await lcu.watcher.request(`/lol-match-history/v1/game-timelines/${gameId}`, 8000); } catch (_) { /* pas de chronologie */ }

  const idents = {};
  for (const pi of game.participantIdentities || []) idents[pi.participantId] = pi.player || {};
  const parts = game.participants || [];
  if (!parts.length) throw new Error('Partie introuvable dans le client.');
  // Le joueur analysé : le compte connecté s'il est dans la partie, sinon l'un de tes autres comptes
  const identName = (id) => (id.gameName ? `${id.gameName}${id.tagLine ? `#${id.tagLine}` : ''}` : id.summonerName) || null;
  const knownPuuids = new Set([ctx.puuid, ...(ctx.otherPuuids || [])].filter(Boolean));
  const mine = parts.find((p) => (idents[p.participantId] || {}).puuid === ctx.puuid)
    || parts.find((p) => knownPuuids.has((idents[p.participantId] || {}).puuid))
    || parts[0];
  const myIdent = idents[mine.participantId] || {};
  const sameAccount = Boolean(ctx.puuid && myIdent.puuid === ctx.puuid);
  // Toujours le compte qui a VRAIMENT joué la partie (rang et habitudes peuvent différer d'un compte à l'autre)
  const accountName = identName(myIdent) || ctx.account || null;
  if (!sameAccount) ctx = { ...ctx, rankLabel: null, ownTier: null, history: null, mine: null };
  const myTeam = mine.teamId;
  // Poste réel de chacun (pas le « lane » approximatif de Riot) : voir positions.js
  const assigned = assignPositions(game, timeline, ctx.hints ? ctx.hints(gameId) : {});
  const positionOf = (p) => (assigned[p.participantId] || {}).position || null;
  const myPos = positionOf(mine);
  const opp = myPos ? parts.find((p) => p.teamId !== myTeam && positionOf(p) === myPos) : null;
  const minutes = game.gameDuration / 60;
  const teamStats = (teamId) => parts.filter((p) => p.teamId === teamId);
  const teamKills = teamStats(myTeam).reduce((a, p) => a + (p.stats.kills || 0), 0);
  const teamDmg = teamStats(myTeam).reduce((a, p) => a + (p.stats.totalDamageDealtToChampions || 0), 0);

  const line = (p) => {
    const st = p.stats || {};
    const cs = (st.totalMinionsKilled || 0) + (st.neutralMinionsKilled || 0);
    return {
      champion: champName(s, p.championId),
      poste: POSITIONS[positionOf(p)] || null,
      kda: `${st.kills}/${st.deaths}/${st.assists}`,
      cs, cs_min: r1(cs / minutes),
      or: st.goldEarned, or_min: Math.round((st.goldEarned || 0) / minutes),
      degats_champions: st.totalDamageDealtToChampions,
      vision: st.visionScore,
      niveau: st.champLevel,
    };
  };

  const st = mine.stats || {};
  const me = {
    ...line(mine),
    victoire: Boolean(st.win),
    participation_kills_pct: Math.min(100, pct((st.kills || 0) + (st.assists || 0), teamKills)),
    part_degats_equipe_pct: pct(st.totalDamageDealtToChampions || 0, teamDmg),
    degats_subis: st.totalDamageTaken,
    degats_objectifs: st.damageDealtToObjectives,
    degats_tours: st.damageDealtToTurrets,
    wards_posees: st.wardsPlaced, wards_detruites: st.wardsKilled, balises_controle_achetees: st.visionWardsBoughtInGame,
    plus_longue_survie_s: st.longestTimeSpentLiving,
    premier_sang: Boolean(st.firstBloodKill || st.firstBloodAssist),
    objets_finaux: [0, 1, 2, 3, 4, 5].map((i) => st[`item${i}`]).filter(Boolean).map((id) => itemName(s, id)),
  };

  const payload = {
    type: 'analyse_partie',
    rift_pulse_version: APP_VERSION,
    compte_analyse: accountName,
    limites_des_donnees: [],
    partie: {
      file: QUEUES[game.queueId] || game.gameMode, duree: mmss(game.gameDuration * 1000),
      date: new Date(game.gameCreation).toLocaleString('fr-FR'), resultat: st.win ? 'Victoire' : 'Défaite',
    },
    joueur: { rang_solo: ctx.rankLabel || 'inconnu', ...me },
    adversaire_direct: opp ? line(opp) : null,
    note_postes: Object.keys(assigned).length
      ? 'Postes vérifiés par Rift Pulse (poste du client, Châtiment, position sur la carte entre 2 et 10 min, objet de support) : chaque joueur a un poste unique, et l\'adversaire direct est le joueur ennemi au même poste.'
      : 'Mode sans postes (pas sur la Faille de l\'invocateur) : pas d\'adversaire direct.',
    equipe: teamStats(myTeam).filter((p) => p !== mine).map(line),
    ennemis: teamStats(myTeam === 100 ? 200 : 100).map(line),
    objectifs_equipes: (game.teams || []).map((t) => ({
      equipe: t.teamId === myTeam ? 'alliée' : 'ennemie', victoire: t.win === 'Win',
      dragons: t.dragonKills, barons: t.baronKills, herauts: t.riftHeraldKills, tours: t.towerKills, inhibiteurs: t.inhibitorKills,
    })),
  };

  // Repères (estimations par rang et poste, et moyennes du joueur)
  const rates = Benchmarks.getRates(ctx.ownTier || 'GOLD', { role: myPos, ownTier: ctx.ownTier }).rates;
  payload.reperes_rang_par_minute = { rang: ctx.rankLabel || 'Or (par défaut)', cs: r1(rates.cs), or: Math.round(rates.gold), vision: r1(rates.vision), note: 'estimations, pas des données officielles' };
  if (ctx.mine && ctx.mine.games && !ctx.history) {
    payload.moyennes_du_joueur_par_minute = { parties: ctx.mine.games, cs: r1(ctx.mine.cs), or: Math.round(ctx.mine.gold), vision: r1(ctx.mine.vision) };
  }

  // Comparaison avec toi-même (tes parties habituelles) et objectifs en cours
  if (ctx.history && ctx.history.games) {
    const { games, details } = ctx.history;
    const row = games.find((g) => String(g.gameId) === String(gameId));
    const base = Playstyle.selfBaseline(games, details, { championId: mine.championId, position: myPos, excludeGameId: gameId });
    payload.comparaison_avec_toi = {
      note: 'Mes moyennes habituelles (mes dernières parties de la Faille, sans celle-ci) : la référence la plus fiable pour juger cette partie.',
      cette_partie: row ? Playstyle.averageMetrics([Playstyle.gameMetrics(row, details[row.gameId])]) : null,
      ...base,
    };
    if (ctx.goals && ctx.goals.length) {
      payload.objectifs_en_cours = ctx.goals.map((goal) => goalStatus(goal, games, details, row));
    }
  }

  // Chronologie
  if (timeline && Array.isArray(timeline.frames)) {
    const pid = String(mine.participantId);
    const oid = opp ? String(opp.participantId) : null;
    const champOf = {};
    for (const p of parts) champOf[p.participantId] = champName(s, p.championId);
    const snap = {};
    for (const minute of [5, 10, 15, 20, 25, 30]) {
      const f = timeline.frames[minute];
      if (!f || !f.participantFrames) continue;
      const a = f.participantFrames[pid];
      const b = oid ? f.participantFrames[oid] : null;
      const csOf = (x) => (x ? (x.minionsKilled || 0) + (x.jungleMinionsKilled || 0) : null);
      snap[`${minute}min`] = {
        cs: csOf(a), or: a && a.totalGold, niveau: a && a.level,
        ...(b ? { ecart_cs_vs_adversaire: csOf(a) - csOf(b), ecart_or_vs_adversaire: a.totalGold - b.totalGold, ecart_xp_vs_adversaire: (a.xp || 0) - (b.xp || 0) } : {}),
      };
    }
    payload.chronologie = snap;

    const events = timeline.frames.flatMap((f) => f.events || []);
    const me_ = mine.participantId;
    // Certaines chronologies ne disent pas qui pose les wards : on ne l'invente pas
    const wardsKnown = events.some((e) => e.type === 'WARD_PLACED' && wardOwner(e));
    if (!wardsKnown) payload.limites_des_donnees.push(`La chronologie ne dit pas quand les wards ont été posées : seul le total (${(mine.stats || {}).wardsPlaced || 0}) est connu.`);
    const hasCurrentGold = timeline.frames.some((f) => Object.values(f.participantFrames || {}).some((x) => x && x.currentGold != null));
    if (!hasCurrentGold) payload.limites_des_donnees.push('L\'or non dépensé au moment des morts est estimé (or gagné moins prix des achats).');
    if (!events.some((e) => e.type === 'ITEM_PURCHASED')) payload.limites_des_donnees.push('La chronologie ne contient pas les achats : le temps depuis le dernier retour en base n\'est pas connu.');
    const itemCost = (id) => (s.itemInfo && s.itemInfo[id] ? s.itemInfo[id].base : 0);
    payload.morts = events.filter((e) => e.type === 'CHAMPION_KILL' && e.victimId === me_)
      .map((e) => deathContext(e, { frames: timeline.frames, events, parts, me: mine, opp, myTeam, positionOf, champOf, itemCost, wardsKnown }));
    if (payload.morts.length) {
      const m = payload.morts;
      payload.morts_resume = {
        total: m.length,
        en_phase_de_lane: m.filter((x) => x.phase === 'phase de lane').length,
        avec_1000_or_ou_plus_non_depense: m.filter((x) => (x.or_non_depense || 0) >= 1000).length,
        en_inferiorite_numerique: m.filter((x) => x.ennemis_impliques > 1 + (x.allies_proches || 0)).length,
        ...(wardsKnown ? { sans_ward_posee_dans_les_2_min: m.filter((x) => x.wards_posees_2_min_avant === 0).length } : {}),
        dans_la_moitie_ennemie: m.filter((x) => /ennemie/.test(x.endroit || '')).length,
      };
    }
    payload.kills_et_assistances = events.filter((e) => e.type === 'CHAMPION_KILL' && (e.killerId === me_ || (e.assistingParticipantIds || []).includes(me_))).map((e) => ({
      temps: mmss(e.timestamp), role: e.killerId === me_ ? 'kill' : 'assistance', victime: champOf[e.victimId],
    }));
    const teamOfPid = (id) => (parts.find((p) => p.participantId === id) || {}).teamId;
    payload.objectifs_chronologie = events.filter((e) => e.type === 'ELITE_MONSTER_KILL' || e.type === 'BUILDING_KILL').map((e) => {
      const team = e.type === 'BUILDING_KILL' ? (e.teamId === myTeam ? 'ennemie' : 'alliée') : (teamOfPid(e.killerId) === myTeam ? 'alliée' : 'ennemie');
      return { temps: mmss(e.timestamp), objectif: OBJECTIVE_NAMES[e.monsterType || e.buildingType] || e.monsterType || e.buildingType, pris_par_equipe: team, toi_implique: e.killerId === me_ };
    });
    if (wardsKnown) {
      payload.wards_posees_par_tranche = [0, 10, 20, 30].map((from) => ({
        de: `${from}min`, a: `${from + 10}min`,
        nombre: events.filter((e) => e.type === 'WARD_PLACED' && wardOwner(e) === me_ && e.timestamp >= from * 60000 && e.timestamp < (from + 10) * 60000).length,
      })).filter((x) => x.nombre > 0 || timeline.frames.length > Number(x.de.replace('min', '')));
    }
  }
  if (!sameAccount) payload.limites_des_donnees.unshift(`Partie jouée sur le compte ${accountName || 'inconnu'}, pas sur le compte connecté dans le client${ctx.account ? ` (${ctx.account})` : ''} : le rang, les moyennes et les objectifs de ce compte ne sont pas dans ce fichier.`);
  if (!timeline || !Array.isArray(timeline.frames)) payload.limites_des_donnees.push('Pas de chronologie pour cette partie : pas de détail minute par minute ni de contexte des morts.');
  if (!payload.limites_des_donnees.length) delete payload.limites_des_donnees;
  const title = `${accountName ? `${accountName} — ` : ''}${me.champion} — ${payload.partie.resultat} (${payload.partie.file}, ${payload.partie.date})`;
  return { payload, title };
}

// État d'un objectif : résultat sur la partie analysée et sur les 10 dernières
function goalStatus(goal, games, details, row) {
  const t = Playstyle.GOAL_TYPES.find((x) => x.key === goal.type) || { label: goal.type, dir: 'min', digits: 0, unit: '' };
  const p = Playstyle.goalProgress(goal, games, details, 10);
  const r = row ? Playstyle.evaluateGoal(goal, row, details[row.gameId]) : null;
  const fmt = (v) => (v == null ? null : Math.round(v * 10 ** t.digits) / 10 ** t.digits);
  return {
    objectif: `${t.label.replace(' (au plus)', '')} ${t.dir === 'max' ? '≤' : '≥'} ${goal.target}${t.unit}`,
    type: goal.type, cible: goal.target, poste: goal.position && goal.position !== 'ALL' ? POSITIONS[goal.position] : 'tous',
    fixe_par: goal.source === 'claude' ? 'Claude (analyse précédente)' : 'moi',
    ...(goal.note ? { pourquoi: goal.note } : {}),
    cette_partie: r ? { valeur: fmt(r.value), atteint: r.hit } : 'non concerné (autre poste ou donnée absente)',
    dernieres_parties: p.total ? { atteint: `${p.hits}/${p.total}`, moyenne: fmt(p.avgValue) } : 'pas encore de partie',
  };
}

// ---------- Tendances sur plusieurs parties ----------
async function buildTrendsPayload(games, groupKey, ctx) {
  const s = await loadStatic();
  const group = QUEUE_GROUPS.find((g) => g.key === groupKey) || QUEUE_GROUPS[0];
  const list = groupGames(games, groupKey).filter((g) => !g.remake).slice(0, 20);
  if (!list.length) throw new Error(`Aucune partie « ${group.label} » dans ton historique.`);
  const rows = list.map((g) => {
    const m = g.duration / 60;
    return {
      date: new Date(g.createdAt).toLocaleDateString('fr-FR'), file: QUEUES[g.queueId] || g.gameMode,
      champion: champName(s, g.championId), poste: POSITIONS[g.position] || null, resultat: g.win ? 'V' : 'D', duree_min: Math.round(m),
      kda: `${g.kills}/${g.deaths}/${g.assists}`, cs_min: r1(g.cs / m), or_min: Math.round(g.gold / m),
      vision_min: r1(g.vision / m), degats_champions: g.damage,
    };
  });
  const wins = list.filter((g) => g.win).length;
  const rates = Benchmarks.getRates(ctx.ownTier || 'GOLD', { ownTier: ctx.ownTier }).rates;
  const payload = {
    type: 'analyse_tendances', rift_pulse_version: APP_VERSION, compte_analyse: ctx.account || null, categorie: group.label, rang_solo: ctx.rankLabel || 'inconnu',
    bilan: { parties: list.length, victoires: wins, defaites: list.length - wins },
    reperes_rang_par_minute: { cs: r1(rates.cs), or: Math.round(rates.gold), vision: r1(rates.vision), note: 'estimations tous postes confondus' },
    parties: rows,
  };
  if (ctx.history) {
    const details = ctx.history.details || {};
    // Détail par partie : CS et or à 10 min contre l'adversaire, morts avant 14 min
    rows.forEach((row, i) => {
      const d = details[list[i].gameId];
      if (!d) return;
      if (d.cs10 != null) row.cs10 = d.cs10;
      if (d.csDiff10 != null) row.ecart_cs10 = d.csDiff10;
      if (d.goldDiff10 != null) row.ecart_or10 = d.goldDiff10;
      if (d.earlyDeaths != null) row.morts_avant_14min = d.earlyDeaths;
    });
    // Par poste joué : moyennes, et victoires contre défaites
    const positions = [...new Set(list.map((g) => g.position).filter(Boolean))];
    payload.par_poste = positions.map((pos) => {
      const b = Playstyle.selfBaseline(list, details, { position: pos, limit: 20 });
      return { poste: POSITIONS[pos], ...(b.a_ce_poste || {}), ...(b.victoires_vs_defaites ? { victoires_vs_defaites: b.victoires_vs_defaites } : {}) };
    }).filter((x) => x.parties);
    // Par champion
    const champs = {};
    for (const g of list) (champs[g.championId] = champs[g.championId] || []).push(g);
    payload.par_champion = Object.entries(champs).sort((a, b) => b[1].length - a[1].length).slice(0, 6).map(([id, gs]) => ({
      champion: champName(s, id), parties: gs.length, victoires: gs.filter((g) => g.win).length,
      moyennes: Playstyle.averageMetrics(gs.map((g) => Playstyle.gameMetrics(g, details[g.gameId]))),
    }));
    // Série : résultats dans l'ordre (la plus récente d'abord), pour repérer le tilt
    payload.serie_recente = list.slice(0, 10).map((g) => (g.win ? 'V' : 'D')).join(' ');
    if (ctx.goals && ctx.goals.length) payload.objectifs_en_cours = ctx.goals.map((goal) => goalStatus(goal, ctx.history.games, details, null));
  }
  return { payload, title: `${ctx.account ? `${ctx.account} — ` : ''}Tendances — ${group.label} (${list.length} parties)` };
}

module.exports = { buildGamePayload, buildTrendsPayload, positionOf: riotPosition, mapSide, deathContext, goalStatus, loadStatic, champName };
