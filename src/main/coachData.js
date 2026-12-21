// Prépare les données envoyées au coach IA : un résumé compact et chiffré
// d'une partie (détail + chronologie lus dans le client League) ou de tes
// tendances sur plusieurs parties.
const Benchmarks = require('../shared/benchmarks');
const { QUEUES, POSITIONS, groupGames, QUEUE_GROUPS } = require('../shared/common');

// ---------- Noms des champions / objets (Data Dragon, en cache) ----------
let staticData = null;
async function loadStatic() {
  if (staticData) return staticData;
  const out = { champs: {}, items: {} };
  try {
    const versions = await (await fetch('https://ddragon.leagueoflegends.com/api/versions.json')).json();
    const v = versions[0];
    const [c, i] = await Promise.all([
      fetch(`https://ddragon.leagueoflegends.com/cdn/${v}/data/fr_FR/champion.json`).then((r) => r.json()),
      fetch(`https://ddragon.leagueoflegends.com/cdn/${v}/data/fr_FR/item.json`).then((r) => r.json()),
    ]);
    for (const ch of Object.values(c.data || {})) out.champs[ch.key] = ch.name;
    for (const [id, it] of Object.entries(i.data || {})) out.items[id] = it.name;
    staticData = out;
  } catch (_) { /* hors ligne : on garde les identifiants */ }
  return out;
}
const champName = (s, id) => s.champs[id] || `Champion #${id}`;
const itemName = (s, id) => s.items[id] || `Objet #${id}`;

const { assignPositions, riotPosition } = require('./positions');

const r1 = (x) => Math.round(x * 10) / 10;
const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);
const mmss = (ms) => { const s = Math.floor(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

// Côté de la carte d'une position (la rivière suit à peu près x + y = 14 800)
function mapSide(pos, teamId) {
  if (!pos || pos.x == null) return null;
  const blueSide = pos.x + pos.y < 14800;
  const own = teamId === 100 ? blueSide : !blueSide;
  return own ? 'moitié alliée de la carte' : 'moitié ennemie de la carte';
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
  const mine = parts.find((p) => (idents[p.participantId] || {}).puuid === ctx.puuid) || parts[0];
  if (!mine) throw new Error('Partie introuvable dans le client.');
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
  if (ctx.mine && ctx.mine.games) {
    payload.moyennes_du_joueur_par_minute = { parties: ctx.mine.games, cs: r1(ctx.mine.cs), or: Math.round(ctx.mine.gold), vision: r1(ctx.mine.vision) };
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
    payload.morts = events.filter((e) => e.type === 'CHAMPION_KILL' && e.victimId === me_).map((e) => ({
      temps: mmss(e.timestamp), tue_par: champOf[e.killerId] || 'tour/sbires',
      ennemis_impliques: 1 + (e.assistingParticipantIds || []).length, endroit: mapSide(e.position, myTeam),
    }));
    payload.kills_et_assistances = events.filter((e) => e.type === 'CHAMPION_KILL' && (e.killerId === me_ || (e.assistingParticipantIds || []).includes(me_))).map((e) => ({
      temps: mmss(e.timestamp), role: e.killerId === me_ ? 'kill' : 'assistance', victime: champOf[e.victimId],
    }));
    const teamOfPid = (id) => (parts.find((p) => p.participantId === id) || {}).teamId;
    payload.objectifs_chronologie = events.filter((e) => e.type === 'ELITE_MONSTER_KILL' || e.type === 'BUILDING_KILL').map((e) => {
      const team = e.type === 'BUILDING_KILL' ? (e.teamId === myTeam ? 'ennemie' : 'alliée') : (teamOfPid(e.killerId) === myTeam ? 'alliée' : 'ennemie');
      return { temps: mmss(e.timestamp), objectif: e.monsterType || e.buildingType, pris_par_equipe: team, toi_implique: e.killerId === me_ };
    });
    payload.wards_posees_par_tranche = [0, 10, 20, 30].map((from) => ({
      de: `${from}min`, a: `${from + 10}min`,
      nombre: events.filter((e) => e.type === 'WARD_PLACED' && e.creatorId === me_ && e.timestamp >= from * 60000 && e.timestamp < (from + 10) * 60000).length,
    })).filter((x) => x.nombre > 0 || timeline.frames.length > Number(x.de.replace('min', '')));
  }
  const title = `${me.champion} — ${payload.partie.resultat} (${payload.partie.file}, ${payload.partie.date})`;
  return { payload, title };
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
    type: 'analyse_tendances', categorie: group.label, rang_solo: ctx.rankLabel || 'inconnu',
    bilan: { parties: list.length, victoires: wins, defaites: list.length - wins },
    reperes_rang_par_minute: { cs: r1(rates.cs), or: Math.round(rates.gold), vision: r1(rates.vision), note: 'estimations tous postes confondus' },
    parties: rows,
  };
  return { payload, title: `Tendances — ${group.label} (${list.length} parties)` };
}

module.exports = { buildGamePayload, buildTrendsPayload, positionOf: riotPosition, mapSide };
