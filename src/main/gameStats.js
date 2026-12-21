// Résumé chiffré d'UNE partie à partir du détail et de la chronologie du
// client League. Sert au profil de style de jeu, aux match-ups, aux objectifs
// et aux « moyennes des joueurs de tes parties » (src/shared/playstyle.js).
// DETAILS_VERSION augmente quand on calcule de nouvelles valeurs : les parties
// déjà lues sont alors relues automatiquement.
const DETAILS_VERSION = 3; // 3 : postes et adversaire direct recalculés (src/main/positions.js)
const { assignPositions } = require('./positions');

async function gameDetailsSummary(watcher, gameId, puuid, hints = {}) {
  const game = await watcher.request(`/lol-match-history/v1/games/${gameId}`, 8000);
  let timeline = null;
  try { timeline = await watcher.request(`/lol-match-history/v1/game-timelines/${gameId}`, 8000); } catch (_) { /* pas de chronologie */ }
  const idents = {};
  for (const pi of game.participantIdentities || []) idents[pi.participantId] = pi.player || {};
  const parts = game.participants || [];
  const me = parts.find((p) => (idents[p.participantId] || {}).puuid === puuid);
  if (!me) return null;
  const st = me.stats || {};
  const team = parts.filter((p) => p.teamId === me.teamId);
  const sum = (list, k) => list.reduce((s, p) => s + ((p.stats || {})[k] || 0), 0);
  const teamKills = sum(team, 'kills');
  const assigned = assignPositions(game, timeline, hints);
  const positionOf = (p) => (assigned[p.participantId] || {}).position || null;
  const position = positionOf(me);
  const opp = position ? parts.find((p) => p.teamId !== me.teamId && positionOf(p) === position) : null;

  // Moyennes par minute des AUTRES joueurs à chaque poste (joueurs de ton niveau)
  const minutes = game.gameDuration / 60;
  const lobby = {};
  for (const p of parts) {
    if (p === me) continue;
    const pos = positionOf(p);
    if (!pos || minutes < 10) continue;
    const ps = p.stats || {};
    const e = lobby[pos] || (lobby[pos] = { cs: 0, gold: 0, vision: 0, n: 0 });
    e.cs += ((ps.totalMinionsKilled || 0) + (ps.neutralMinionsKilled || 0)) / minutes;
    e.gold += (ps.goldEarned || 0) / minutes;
    e.vision += (ps.visionScore || 0) / minutes;
    e.n++;
  }
  for (const e of Object.values(lobby)) { e.cs /= e.n; e.gold /= e.n; e.vision /= e.n; }

  const out = {
    v: DETAILS_VERSION,
    lobby,
    wardsPlaced: st.wardsPlaced || 0,
    cs10: null,
    position,
    positionSource: (assigned[me.participantId] || {}).source || null,
    opponentChampionId: opp ? opp.championId : null,
    kp: teamKills ? Math.min(1, ((st.kills || 0) + (st.assists || 0)) / teamKills) : null,
    damageShare: sum(team, 'totalDamageDealtToChampions') ? (st.totalDamageDealtToChampions || 0) / sum(team, 'totalDamageDealtToChampions') : null,
    takenShare: sum(team, 'totalDamageTaken') ? (st.totalDamageTaken || 0) / sum(team, 'totalDamageTaken') : null,
    firstBlood: Boolean(st.firstBloodKill || st.firstBloodAssist),
    csDiff10: null, goldDiff10: null, xpDiff10: null, soloKills: 0, earlyDeaths: 0, objectives: 0,
  };

  if (timeline && Array.isArray(timeline.frames)) {
    const f10 = timeline.frames[10];
    if (f10 && f10.participantFrames && opp) {
      const a = f10.participantFrames[String(me.participantId)];
      const b = f10.participantFrames[String(opp.participantId)];
      const cs = (x) => (x.minionsKilled || 0) + (x.jungleMinionsKilled || 0);
      if (a && b) { out.csDiff10 = cs(a) - cs(b); out.goldDiff10 = a.totalGold - b.totalGold; out.xpDiff10 = (a.xp || 0) - (b.xp || 0); }
    }
    const mine10 = f10 && f10.participantFrames && f10.participantFrames[String(me.participantId)];
    if (mine10) out.cs10 = (mine10.minionsKilled || 0) + (mine10.jungleMinionsKilled || 0);
    for (const e of timeline.frames.flatMap((f) => f.events || [])) {
      if (e.type === 'CHAMPION_KILL' && e.killerId === me.participantId && !(e.assistingParticipantIds || []).length) out.soloKills++;
      if (e.type === 'CHAMPION_KILL' && e.victimId === me.participantId && e.timestamp < 14 * 60000) out.earlyDeaths++;
      if (e.type === 'ELITE_MONSTER_KILL' && (e.killerId === me.participantId || (e.assistingParticipantIds || []).includes(me.participantId))) out.objectives++;
    }
  }
  return out;
}

module.exports = { gameDetailsSummary, DETAILS_VERSION };
