// Données supplémentaires lues dans le client (API locale LCU, sans clé Riot) :
// historique de parties, sélection des champions, rang des autres joueurs.

const ZERO_PUUID = /^0{8}-0{4}-0{4}-0{4}-0{12}$/;
const validPuuid = (p) => typeof p === 'string' && p.length > 20 && !ZERO_PUUID.test(p);

function soloFrom(stats) {
  const q = (stats && stats.queueMap) || {};
  const pick = (x) => (x && x.tier && x.tier !== 'NONE' && x.tier !== ''
    ? { tier: x.tier, division: x.division, lp: x.leaguePoints, wins: x.wins, losses: x.losses }
    : null);
  return { solo: pick(q.RANKED_SOLO_5x5), flex: pick(q.RANKED_FLEX_SR) };
}

class LcuData {
  constructor(watcher) {
    this.watcher = watcher;
    this.cache = new Map(); // puuid -> infos
    this.gameKey = null;
    this.playersInfo = {};
  }

  // ---------- Historique ----------
  async history(count = 20) {
    const raw = await this.watcher.request(
      `/lol-match-history/v1/products/lol/current-summoner/matches?begIndex=0&endIndex=${count - 1}`, 8000,
    );
    const list = (raw && raw.games && raw.games.games) || [];
    return list
      .map((g) => {
        const p = (g.participants || [])[0] || {};
        const st = p.stats || {};
        const tl = p.timeline || {};
        return {
          gameId: g.gameId,
          createdAt: g.gameCreation,
          duration: g.gameDuration,
          queueId: g.queueId,
          gameMode: g.gameMode,
          championId: p.championId,
          win: Boolean(st.win),
          remake: g.gameDuration < 300,
          kills: st.kills || 0,
          deaths: st.deaths || 0,
          assists: st.assists || 0,
          cs: (st.totalMinionsKilled || 0) + (st.neutralMinionsKilled || 0),
          gold: st.goldEarned || 0,
          vision: st.visionScore || 0,
          level: st.champLevel || 0,
          damage: st.totalDamageDealtToChampions || 0,
          items: [0, 1, 2, 3, 4, 5, 6].map((i) => st[`item${i}`] || 0),
          lane: tl.lane, role: tl.role,
        };
      })
      .sort((a, b) => b.createdAt - a.createdAt);
  }

  // ---------- Infos joueur (nom + rang) ----------
  async playerInfo(puuid) {
    if (!validPuuid(puuid)) return null;
    if (this.cache.has(puuid)) return this.cache.get(puuid);
    const [sum, ranked] = await Promise.allSettled([
      this.watcher.request(`/lol-summoner/v2/summoners/puuid/${puuid}`),
      this.watcher.request(`/lol-ranked/v1/ranked-stats/${puuid}`),
    ]);
    const s = sum.status === 'fulfilled' ? sum.value || {} : {};
    const info = {
      puuid,
      gameName: s.gameName || null,
      tagLine: s.tagLine || null,
      level: s.summonerLevel || null,
      ...(ranked.status === 'fulfilled' ? soloFrom(ranked.value) : { solo: null, flex: null }),
    };
    this.cache.set(puuid, info);
    return info;
  }

  async lookupRiotId(riotId) {
    const [gameName, tagLine] = String(riotId || '').split('#');
    if (!gameName || !tagLine) return null;
    try {
      const res = await this.watcher.request(
        `/player-account/aliases/v1/lookup?gameName=${encodeURIComponent(gameName)}&tagLine=${encodeURIComponent(tagLine)}`,
      );
      const hit = Array.isArray(res) ? res[0] : res;
      return hit && hit.puuid ? this.playerInfo(hit.puuid) : null;
    } catch (_) { return null; }
  }

  // ---------- Sélection des champions ----------
  async champSelect() {
    const s = await this.watcher.request('/lol-champ-select/v1/session');
    const me = s.localPlayerCellId;
    const pickOf = (p) => p.championId || p.championPickIntent || 0;
    const myTeam = await Promise.all((s.myTeam || []).map(async (p) => {
      const info = await this.playerInfo(p.puuid).catch(() => null);
      return {
        cellId: p.cellId,
        isMe: p.cellId === me,
        position: (p.assignedPosition || '').toUpperCase(),
        championId: pickOf(p),
        locked: Boolean(p.championId),
        name: info && info.gameName ? `${info.gameName}#${info.tagLine}` : (p.gameName ? `${p.gameName}#${p.tagLine}` : null),
        info,
      };
    }));
    const theirTeam = (s.theirTeam || []).map((p) => ({
      cellId: p.cellId,
      position: (p.assignedPosition || '').toUpperCase(),
      championId: pickOf(p),
      locked: Boolean(p.championId),
    }));
    const actions = (s.actions || []).flat();
    // Bans : liste officielle + bans déjà validés dans les actions (draft)
    const bans = [...new Set([
      ...((s.bans && [...(s.bans.myTeamBans || []), ...(s.bans.theirTeamBans || [])]) || []),
      ...actions.filter((a) => a.type === 'ban' && a.completed).map((a) => a.championId),
    ])].filter(Boolean);
    const myBan = actions.find((a) => a.type === 'ban' && a.actorCellId === me) || null;
    return {
      myTeam, theirTeam, bans,
      myBan: myBan ? { id: myBan.id, completed: Boolean(myBan.completed), inProgress: Boolean(myBan.isInProgress), championId: myBan.championId || 0 } : null,
      timer: s.timer ? { phase: s.timer.phase, left: s.timer.adjustedTimeLeftInPhase } : null,
    };
  }

  // ---------- Rang des 10 joueurs en partie ----------
  // Renvoie { "nom#tag" (minuscules) | "champ:<id>" : infos }
  async loadGamePlayers(liveData) {
    const out = {};
    let session = null;
    try { session = await this.watcher.request('/lol-gameflow/v1/session'); } catch (_) { /* pas grave */ }
    const gd = (session && session.gameData) || {};
    const key = gd.gameId || 'live';
    if (key === this.gameKey && Object.keys(this.playersInfo).length) return this.playersInfo;

    const sessionPlayers = [...(gd.teamOne || []), ...(gd.teamTwo || [])];
    await Promise.all(sessionPlayers.map(async (p) => {
      const info = await this.playerInfo(p.puuid).catch(() => null);
      if (!info) return;
      if (info.gameName) out[`${info.gameName}#${info.tagLine}`.toLowerCase()] = info;
      if (p.championId) out[`champ:${p.championId}`] = info;
    }));

    // Joueurs non trouvés : recherche par Riot ID (donné par l'API du jeu)
    const missing = ((liveData && liveData.allPlayers) || [])
      .filter((p) => !p.isBot && p.riotId && !out[p.riotId.toLowerCase()]);
    await Promise.all(missing.map(async (p) => {
      const info = await this.lookupRiotId(p.riotId);
      if (info) out[p.riotId.toLowerCase()] = info;
    }));

    this.gameKey = key;
    this.playersInfo = out;
    return out;
  }

  resetGame() {
    this.gameKey = null;
    this.playersInfo = {};
  }
}

module.exports = { LcuData, soloFrom };
