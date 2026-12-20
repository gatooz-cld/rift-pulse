// Résumé chiffré d'UNE partie à partir du détail et de la chronologie du
// client League. Sert au profil de style de jeu (src/shared/playstyle.js).
const { positionOf } = require('./coachData');

async function gameDetailsSummary(watcher, gameId, puuid) {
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
  const position = positionOf(me);
  const opp = position ? parts.find((p) => p.teamId !== me.teamId && positionOf(p) === position) : null;

  const out = {
    position,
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
    for (const e of timeline.frames.flatMap((f) => f.events || [])) {
      if (e.type === 'CHAMPION_KILL' && e.killerId === me.participantId && !(e.assistingParticipantIds || []).length) out.soloKills++;
      if (e.type === 'CHAMPION_KILL' && e.victimId === me.participantId && e.timestamp < 14 * 60000) out.earlyDeaths++;
      if (e.type === 'ELITE_MONSTER_KILL' && (e.killerId === me.participantId || (e.assistingParticipantIds || []).includes(me.participantId))) out.objectives++;
    }
  }
  return out;
}

module.exports = { gameDetailsSummary };
