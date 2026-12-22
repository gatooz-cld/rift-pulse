// Style de jeu et champion pool conseillé.
// Partagé entre le process principal (require) et les fenêtres (<script>).
//
// À partir de tes parties (historique du client + détail de chaque partie),
// Rift Pulse calcule 6 axes de 0 à 100 (agressivité, farm, vision, survie,
// jeu d'équipe, early game), tes classes de champions préférées et tes postes,
// puis en déduit un style (« Carry agressif », « Scaleur patient »…).
// Ce profil sert ensuite à classer les champions conseillés pour un poste et
// un adversaire donnés (méta OP.GG + match-up + tes résultats + ton style).
(function (root, factory) {
  const m = factory(root.Benchmarks || (typeof require === 'function' ? require('./benchmarks') : null));
  if (typeof module === 'object' && module.exports) module.exports = m;
  else root.Playstyle = m;
})(typeof self !== 'undefined' ? self : this, (Benchmarks) => {
  const SR_QUEUES = [400, 420, 430, 440, 480, 490];
  const POSITIONS = ['TOP', 'JUNGLE', 'MIDDLE', 'BOTTOM', 'UTILITY'];
  const POSITION_LABELS = { TOP: 'Top', JUNGLE: 'Jungle', MIDDLE: 'Mid', BOTTOM: 'ADC', UTILITY: 'Support' };
  const CLASS_LABELS = { assassin: 'Assassins', fighter: 'Combattants', mage: 'Mages', marksman: 'Tireurs', support: 'Supports', tank: 'Tanks' };
  const AXES = [
    { key: 'aggression', label: 'Agressivité' },
    { key: 'farming', label: 'Farm' },
    { key: 'vision', label: 'Vision' },
    { key: 'survival', label: 'Survie' },
    { key: 'teamplay', label: 'Jeu d\'équipe' },
    { key: 'early', label: 'Early game' },
  ];

  const clamp = (x, a = 0, b = 100) => Math.max(a, Math.min(b, x));
  const avg = (list, f) => (list.length ? list.reduce((s, x) => s + f(x), 0) / list.length : null);
  const scale = (v, lo, hi) => (v == null ? null : clamp(((v - lo) / (hi - lo)) * 100));

  // Poste d'une partie (lane/rôle du client League)
  function positionOfGame(g) {
    if (g.position && POSITIONS.includes(g.position)) return g.position;
    const lane = String(g.lane || '').toUpperCase();
    const role = String(g.role || '').toUpperCase();
    if (lane === 'BOTTOM' || lane === 'BOT') return role.includes('SUPPORT') ? 'UTILITY' : 'BOTTOM';
    if (lane === 'MIDDLE' || lane === 'MID') return 'MIDDLE';
    if (lane === 'TOP') return 'TOP';
    if (lane === 'JUNGLE') return 'JUNGLE';
    return null;
  }

  // Parties de la Faille utilisables (sans remake)
  const srGames = (games) => (games || []).filter((g) => SR_QUEUES.includes(g.queueId) && !g.remake && g.duration > 600);

  // ---------- Statistiques par champion ----------
  function championStats(games, details = {}) {
    const by = {};
    for (const g of games) {
      const c = by[g.championId] || (by[g.championId] = {
        championId: g.championId, games: 0, wins: 0, kills: 0, deaths: 0, assists: 0, cs: 0, gold: 0, damage: 0, vision: 0, minutes: 0, kp: [], positions: {},
      });
      c.games++; c.wins += g.win ? 1 : 0;
      c.kills += g.kills; c.deaths += g.deaths; c.assists += g.assists;
      c.cs += g.cs; c.gold += g.gold; c.damage += g.damage || 0; c.vision += g.vision; c.minutes += g.duration / 60;
      const d = details[g.gameId];
      if (d && d.kp != null) c.kp.push(d.kp);
      const pos = positionOfGame(g);
      if (pos) c.positions[pos] = (c.positions[pos] || 0) + 1;
    }
    return Object.values(by).map((c) => ({
      championId: c.championId, games: c.games, wins: c.wins, losses: c.games - c.wins, winRate: c.wins / c.games,
      kills: c.kills / c.games, deaths: c.deaths / c.games, assists: c.assists / c.games,
      kda: (c.kills + c.assists) / Math.max(1, c.deaths),
      csPerMin: c.cs / c.minutes, goldPerMin: c.gold / c.minutes, damagePerMin: c.damage / c.minutes, visionPerMin: c.vision / c.minutes,
      kp: c.kp.length ? c.kp.reduce((a, b) => a + b, 0) / c.kp.length : null,
      mainPosition: Object.entries(c.positions).sort((a, b) => b[1] - a[1]).map(([p]) => p)[0] || null,
      positions: c.positions,
    })).sort((a, b) => b.games - a.games || b.winRate - a.winRate);
  }

  // ---------- Profil de style ----------
  // ctx : { details: {gameId: {...}}, roles: {championId: ['mage', ...]}, ownTier }
  function computeProfile(allGames, ctx = {}) {
    const details = ctx.details || {};
    const roles = ctx.roles || {};
    const games = srGames(allGames);
    if (!games.length) return { games: 0 };

    // Postes
    const posCount = {};
    for (const g of games) {
      const p = positionOfGame(g) || 'INCONNU';
      const e = posCount[p] || (posCount[p] = { position: p, games: 0, wins: 0 });
      e.games++; e.wins += g.win ? 1 : 0;
    }
    const positions = Object.values(posCount).filter((p) => p.position !== 'INCONNU')
      .map((p) => ({ ...p, label: POSITION_LABELS[p.position], share: p.games / games.length, winRate: p.wins / p.games }))
      .sort((a, b) => b.games - a.games);
    const mainRole = positions[0] ? positions[0].position : null;

    // Classes de champions jouées
    const cls = {};
    for (const g of games) {
      const r = roles[g.championId] || [];
      // Classe principale 70 %, secondaire 30 % (ex. Ahri : mage puis assassin)
      r.slice(0, 2).forEach((c, k) => {
        const w = r.length > 1 ? (k === 0 ? 0.7 : 0.3) : 1;
        const e = cls[c] || (cls[c] = { cls: c, games: 0, wins: 0 });
        e.games += w;
        e.wins += (g.win ? 1 : 0) * w;
      });
    }
    const totalCls = Object.values(cls).reduce((s, c) => s + c.games, 0) || 1;
    const classes = Object.values(cls).map((c) => ({ ...c, label: CLASS_LABELS[c.cls] || c.cls, share: c.games / totalCls, winRate: c.games ? c.wins / c.games : 0 }))
      .sort((a, b) => b.share - a.share);

    // Axes (comparés aux repères du rang et du poste)
    const perMin = (f) => avg(games, (g) => f(g) / (g.duration / 60));
    const rates = Benchmarks ? Benchmarks.getRates(ctx.ownTier || 'GOLD', { role: mainRole, ownTier: ctx.ownTier }).rates : { cs: 6, kills: 0.2, vision: 0.8 };
    const det = games.map((g) => details[g.gameId]).filter(Boolean);
    const kp = det.length ? avg(det.filter((d) => d.kp != null), (d) => d.kp) : null;
    const dmgShare = det.length ? avg(det.filter((d) => d.damageShare != null), (d) => d.damageShare) : null;
    const gd10 = avg(det.filter((d) => d.goldDiff10 != null), (d) => d.goldDiff10);
    const csd10 = avg(det.filter((d) => d.csDiff10 != null), (d) => d.csDiff10);
    const soloKills = det.length ? avg(det, (d) => d.soloKills || 0) : null;
    const earlyDeaths = det.length ? avg(det, (d) => d.earlyDeaths || 0) : null;

    const killsPm = perMin((g) => g.kills);
    const deathsPm = perMin((g) => g.deaths);
    const csPm = perMin((g) => g.cs);
    const visionPm = perMin((g) => g.vision);
    const isSupport = mainRole === 'UTILITY';

    const aggrParts = [
      scale(killsPm / (rates.kills || 0.2), 0.5, 1.5),
      scale(deathsPm, 0.1, 0.3),
      soloKills != null ? scale(soloKills, 0, 2.5) : null,
      earlyDeaths != null ? scale(earlyDeaths, 0, 3) : null,
    ].filter((x) => x != null);
    const axes = {
      aggression: avg(aggrParts, (x) => x),
      farming: isSupport ? null : scale(csPm / (rates.cs || 6), 0.6, 1.3),
      vision: scale(visionPm / (rates.vision || 0.8), 0.5, 1.5),
      survival: scale(-deathsPm, -0.32, -0.08),
      teamplay: kp != null ? scale(kp, 0.35, 0.75) : scale(perMin((g) => g.assists), 0.15, 0.45),
      early: gd10 != null ? scale(gd10, -600, 600) : (csd10 != null ? scale(csd10, -15, 15) : null),
    };
    for (const k of Object.keys(axes)) if (axes[k] != null) axes[k] = Math.round(axes[k]);

    const style = describeStyle(axes, classes, mainRole);
    const wins = games.filter((g) => g.win).length;
    return {
      games: games.length, wins, winRate: wins / games.length, detailedGames: det.length,
      mainRole, positions, classes, axes, style,
      raw: { killsPm, deathsPm, csPm, visionPm, kp, dmgShare, gd10, csd10, soloKills, earlyDeaths },
      champions: championStats(games, details),
    };
  }

  // Style en mots, forces et points à travailler
  function describeStyle(a, classes, mainRole) {
    const v = (k) => (a[k] == null ? 50 : a[k]);
    const topClass = classes[0] ? classes[0].cls : null;
    let label;
    let summary;
    if (v('aggression') >= 65 && v('early') >= 55) { label = 'Joueur de tempo agressif'; summary = 'Tu prends l\'avantage tôt et tu cherches les combats : ton jeu repose sur la pression en début de partie.'; }
    else if (v('aggression') >= 65) { label = 'Carry agressif'; summary = 'Tu cherches les kills et les duels, quitte à prendre des risques.'; }
    else if (v('farming') >= 65 && v('aggression') < 50) { label = 'Scaleur patient'; summary = 'Tu farmes bien et tu joues la fin de partie plutôt que les escarmouches du début.'; }
    else if (v('teamplay') >= 65 && v('vision') >= 60) { label = 'Joueur d\'équipe'; summary = 'Tu es présent dans les combats, tu poses de la vision et tu joues pour l\'équipe.'; }
    else if (v('survival') >= 65 && v('aggression') < 45) { label = 'Joueur prudent'; summary = 'Tu meurs peu et joues en sécurité ; tu pourrais prendre plus d\'initiatives.'; }
    else if (v('teamplay') >= 60) { label = 'Joueur de combat d\'équipe'; summary = 'Tu brilles dans les teamfights, plus que dans les duels.'; }
    else { label = 'Joueur polyvalent'; summary = 'Ton style est équilibré, sans point fort ni faible marqué.'; }
    if (topClass && CLASS_LABELS[topClass]) summary += ` Tu joues surtout des ${CLASS_LABELS[topClass].toLowerCase()}.`;

    const names = Object.fromEntries(AXES.map((x) => [x.key, x.label]));
    const known = Object.entries(a).filter(([, x]) => x != null);
    const strengths = known.filter(([, x]) => x >= 62).sort((p, q) => q[1] - p[1]).map(([k]) => names[k]);
    const weaknesses = known.filter(([, x]) => x <= 38).sort((p, q) => p[1] - q[1]).map(([k]) => names[k]);
    return { label, summary, strengths, weaknesses };
  }

  // ---------- Champions conseillés ----------
  // Affinité entre un champion (ses classes) et le style du joueur, de 0 à 1
  function styleFit(champRoles, profile) {
    if (!profile || !profile.games || !champRoles || !champRoles.length) return 0.5;
    const shareOf = (c) => { const e = profile.classes.find((x) => x.cls === c); return e ? e.share : 0; };
    const maxShare = Math.max(0.01, ...profile.classes.map((c) => c.share));
    let fit = Math.max(...champRoles.map(shareOf)) / maxShare; // classes que tu joues déjà
    const a = profile.axes || {};
    const has = (c) => champRoles.includes(c);
    const bonus = (cond, val) => (cond ? val : 0);
    fit += bonus((a.aggression || 0) >= 62 && (has('assassin') || has('fighter')), 0.25);
    fit += bonus((a.farming || 0) >= 62 && (has('marksman') || has('mage')), 0.2);
    fit += bonus(((a.teamplay || 0) >= 62 || (a.vision || 0) >= 62) && (has('tank') || has('support')), 0.2);
    fit += bonus((a.survival || 0) <= 38 && has('tank'), 0.1); // plus de résistance si tu meurs souvent
    return Math.max(0, Math.min(1, fit * 0.8));
  }

  // input : { position (TOP/JUNGLE/MIDDLE/BOTTOM/UTILITY), profile, champions: {id: {name, roles}},
  //           meta: [{championId, tier, winRate, roleRate, games}], vsOpponent: {championId: winRate du candidat},
  //           opponentName, excluded: Set d'ids }
  function recommendPool(input) {
    const { position, profile, champions = {}, meta = [], vsOpponent = null, excluded = new Set(), limit = 6, pairs = {}, bonus = {} } = input;
    const mine = (profile && profile.champions) || [];
    const metaById = Object.fromEntries(meta.map((m) => [m.championId, m]));
    // Seulement des champions FAITS pour ce poste :
    // - méta OP.GG : au moins 25 % des parties du champion se jouent à ce poste ;
    // - tes champions : seulement s'ils figurent dans la méta du poste (même
    //   comme choix secondaire, 10 %+) et que tu les y as joués 5 fois ou plus.
    //   Sans méta (hors ligne), tes champions joués 3 fois ou plus à ce poste.
    const MAIN_ROLE_RATE = 0.25;
    const ids = new Set();
    for (const m of meta) if (m.roleRate >= MAIN_ROLE_RATE && m.games >= 1000) ids.add(m.championId);
    for (const c of mine) {
      const here = position ? c.positions[position] || 0 : c.games;
      const m = metaById[c.championId];
      if (meta.length ? (m && m.roleRate >= 0.1 && here >= 5) : here >= 3) ids.add(c.championId);
    }

    const out = [];
    for (const id of ids) {
      if (excluded.has(id) || !champions[id]) continue;
      const m = metaById[id];
      const me = mine.find((c) => c.championId === id);
      const gamesHere = me ? (position ? me.positions[position] || 0 : me.games) : 0;
      // Tes résultats : taux de victoire « lissé » (5 parties fictives à 50 %)
      const wrShr = me ? (me.wins + 2.5) / (me.games + 5) : 0.5;
      const mastery = Math.min(gamesHere, 15) / 15;
      const personal = me ? clamp(0.35 + 0.45 * mastery + (wrShr - 0.5) * 2, 0, 1) : 0.2;
      const metaWr = m && Number.isFinite(m.winRate) ? m.winRate : 0.5;
      const metaScore = m ? clamp(1.1 - (m.tier || 4) * 0.18 + (metaWr - 0.5) * 3, 0, 1) : (me ? 0.4 : 0.2);
      const style = styleFit(champions[id].roles, profile);
      const vs = vsOpponent && vsOpponent[id];
      let matchup = vs && Number.isFinite(vs.winRate) ? clamp((vs.winRate - 0.45) / 0.1, 0, 1) : 0.5;
      // Ton propre bilan avec ce champion contre cet adversaire (3 parties ou plus)
      const pair = pairs[id];
      if (pair && pair.games >= 3) matchup = 0.5 * matchup + 0.5 * clamp(((pair.wins + 1) / (pair.games + 2) - 0.3) / 0.4, 0, 1);
      const weights = vsOpponent ? { p: 0.35, m: 0.2, s: 0.2, x: 0.25 } : { p: 0.4, m: 0.3, s: 0.3, x: 0 };
      // Champion surtout joué ailleurs : léger malus (0,85 à 25 % de parties au poste, 1 à 50 %+)
      const roleFit = m && Number.isFinite(m.roleRate) ? clamp(0.7 + m.roleRate * 0.6, 0, 1) : 1;
      const extra = bonus[id] ? bonus[id].value : 0; // ex. bon duo avec ton support
      const score = roleFit * (weights.p * personal + weights.m * metaScore + weights.s * style + weights.x * matchup) + extra;

      const reasons = [];
      if (me && me.games >= 3) reasons.push({ kind: me.winRate >= 0.5 ? 'good' : 'bad', text: `${me.games} parties · ${Math.round(me.winRate * 100)} % de victoires` });
      else if (me) reasons.push({ kind: 'neutral', text: `${me.games} partie${me.games > 1 ? 's' : ''} jouée${me.games > 1 ? 's' : ''}` });
      else reasons.push({ kind: 'neutral', text: 'jamais joué : à essayer' });
      if (vs) reasons.push({ kind: vs.winRate >= 0.5 ? 'good' : 'bad', text: `${Math.round(vs.winRate * 1000) / 10} % contre ${input.opponentName || 'l\'adversaire'}` });
      if (pair && pair.games >= 1) reasons.push({ kind: pair.wins / pair.games >= 0.5 ? 'good' : 'bad', text: `toi : ${pair.wins}/${pair.games} contre ${input.opponentName || 'lui'}` });
      if (bonus[id] && bonus[id].text) reasons.push({ kind: 'good', text: bonus[id].text });
      if (m && m.tier) reasons.push({ kind: m.tier <= 2 ? 'good' : 'neutral', text: `tier ${m.tier} ce patch${Number.isFinite(m.winRate) ? ` (${Math.round(m.winRate * 1000) / 10} %)` : ''}` });
      if (style >= 0.7) reasons.push({ kind: 'good', text: 'colle à ton style' });
      if (m && m.roleRate < 0.5) reasons.push({ kind: 'neutral', text: `poste secondaire (${Math.round(m.roleRate * 100)} % de ses parties)` });
      out.push({
        championId: id, name: champions[id].name, roles: champions[id].roles, score, personalGames: me ? me.games : 0,
        personalWinRate: me ? me.winRate : null, vsWinRate: vs ? vs.winRate : null, vsGames: vs ? vs.games : null,
        tier: m ? m.tier : null, metaWinRate: m && Number.isFinite(m.winRate) ? m.winRate : null, styleFit: style, reasons,
        comfort: me && me.games >= 5 && me.winRate >= 0.5 ? 'valeur-sure' : (!me || me.games < 3) ? 'a-essayer' : 'normal',
      });
    }
    return out.sort((a, b) => b.score - a.score).slice(0, limit);
  }

  // Moyennes par minute POUR CHAQUE POSTE (un support ne farme pas comme un ADC).
  // Moyenne des valeurs par minute de chaque partie (une partie longue ne pèse pas plus).
  function perPositionStats(allGames) {
    const by = {};
    for (const g of srGames(allGames)) {
      const pos = positionOfGame(g);
      if (!pos) continue;
      const m = g.duration / 60;
      const e = by[pos] || (by[pos] = { position: pos, label: POSITION_LABELS[pos], games: 0, wins: 0, cs: 0, gold: 0, vision: 0, kills: 0 });
      e.games++; e.wins += g.win ? 1 : 0;
      e.cs += g.cs / m; e.gold += g.gold / m; e.vision += g.vision / m; e.kills += g.kills / m;
    }
    return POSITIONS.filter((p) => by[p]).map((p) => {
      const e = by[p];
      return { position: p, label: e.label, games: e.games, winRate: e.wins / e.games, csPerMin: e.cs / e.games, goldPerMin: e.gold / e.games, visionPerMin: e.vision / e.games, killsPerMin: e.kills / e.games };
    });
  }

  // ---------- Tes match-ups (adversaire direct de lane) ----------
  function matchupStats(allGames, details = {}) {
    const by = {};
    for (const g of srGames(allGames)) {
      const d = details[g.gameId];
      if (!d || !d.opponentChampionId) continue;
      const e = by[d.opponentChampionId] || (by[d.opponentChampionId] = { opponentId: d.opponentChampionId, games: 0, wins: 0, csd: [], gd: [], mine: {} });
      e.games++; e.wins += g.win ? 1 : 0;
      if (d.csDiff10 != null) e.csd.push(d.csDiff10);
      if (d.goldDiff10 != null) e.gd.push(d.goldDiff10);
      const m = e.mine[g.championId] || (e.mine[g.championId] = { championId: g.championId, games: 0, wins: 0 });
      m.games++; m.wins += g.win ? 1 : 0;
    }
    const mean = (l) => (l.length ? l.reduce((a, b) => a + b, 0) / l.length : null);
    return Object.values(by).map((e) => ({
      opponentId: e.opponentId, games: e.games, wins: e.wins, losses: e.games - e.wins, winRate: e.wins / e.games,
      csDiff10: mean(e.csd), goldDiff10: mean(e.gd),
      champions: Object.values(e.mine).sort((a, b) => b.games - a.games),
    })).sort((a, b) => b.games - a.games);
  }

  // Ton bilan avec un champion précis contre un adversaire précis
  function pairRecord(allGames, details, championId, opponentId) {
    let games = 0; let wins = 0;
    for (const g of srGames(allGames)) {
      const d = details[g.gameId];
      if (g.championId === championId && d && d.opponentChampionId === opponentId) { games++; wins += g.win ? 1 : 0; }
    }
    return { games, wins };
  }

  // ---------- Moyennes réelles : les autres joueurs de tes parties ----------
  // Pour chaque poste, moyenne par minute des joueurs à ce poste dans tes
  // parties (alliés et ennemis, toi exclu) : des joueurs de ton niveau.
  function lobbyRates(allGames, details = {}) {
    const by = {};
    for (const g of srGames(allGames)) {
      const d = details[g.gameId];
      if (!d || !d.lobby) continue;
      for (const [pos, v] of Object.entries(d.lobby)) {
        const e = by[pos] || (by[pos] = { cs: 0, gold: 0, vision: 0, players: 0, games: 0 });
        e.cs += v.cs * v.n; e.gold += v.gold * v.n; e.vision += v.vision * v.n; e.players += v.n; e.games++;
      }
    }
    const out = {};
    for (const [pos, e] of Object.entries(by)) out[pos] = { cs: e.cs / e.players, gold: e.gold / e.players, vision: e.vision / e.players, players: e.players, games: e.games };
    return out;
  }

  // ---------- Objectifs de progression ----------
  const GOAL_TYPES = [
    { key: 'cs10', label: 'CS à 10 min', dir: 'min', unit: '', digits: 0, get: (g, d) => (d && d.cs10 != null ? d.cs10 : null) },
    { key: 'csPerMin', label: 'CS par minute', dir: 'min', unit: '', digits: 1, get: (g) => g.cs / (g.duration / 60) },
    { key: 'csd10', label: 'Écart de CS à 10 min', dir: 'min', unit: '', digits: 0, get: (g, d) => (d && d.csDiff10 != null ? d.csDiff10 : null) },
    { key: 'gd10', label: 'Écart d\'or à 10 min', dir: 'min', unit: '', digits: 0, get: (g, d) => (d && d.goldDiff10 != null ? d.goldDiff10 : null) },
    { key: 'deaths', label: 'Morts (au plus)', dir: 'max', unit: '', digits: 0, get: (g) => g.deaths },
    { key: 'earlyDeaths', label: 'Morts avant 14 min (au plus)', dir: 'max', unit: '', digits: 0, get: (g, d) => (d && d.earlyDeaths != null ? d.earlyDeaths : null) },
    { key: 'visionPerMin', label: 'Vision par minute', dir: 'min', unit: '', digits: 2, get: (g) => g.vision / (g.duration / 60) },
    { key: 'wardsPlaced', label: 'Wards posées', dir: 'min', unit: '', digits: 0, get: (g, d) => (d && d.v >= 2 ? d.wardsPlaced : null) },
    { key: 'kp', label: 'Participation aux kills (%)', dir: 'min', unit: ' %', digits: 0, get: (g, d) => (d && d.kp != null ? d.kp * 100 : null) },
  ];
  const GOAL_BY_KEY = Object.fromEntries(GOAL_TYPES.map((t) => [t.key, t]));

  // Un objectif peut viser un poste précis (ex. « CS à 10 min ≥ 60 » en mid
  // seulement) : il n'est alors vérifié que sur les parties à ce poste.
  // Sans poste (ou 'ALL'), il s'applique à toutes les parties.
  function goalAppliesTo(goal, game, detail) {
    if (!goal.position || goal.position === 'ALL') return true;
    const pos = (detail && detail.position) || positionOfGame(game);
    return pos === goal.position;
  }

  // Résultat d'un objectif sur une partie : { value, hit } ou null (donnée absente ou autre poste)
  function evaluateGoal(goal, game, detail) {
    const t = GOAL_BY_KEY[goal.type];
    if (!t || game.remake || game.duration < 600) return null;
    if (!goalAppliesTo(goal, game, detail)) return null;
    const value = t.get(game, detail);
    if (value == null || Number.isNaN(value)) return null;
    return { value, hit: t.dir === 'max' ? value <= goal.target : value >= goal.target };
  }

  // Progression sur les N dernières parties de la Faille
  function goalProgress(goal, allGames, details = {}, n = 10) {
    const results = [];
    for (const g of srGames(allGames)) {
      const r = evaluateGoal(goal, g, details[g.gameId]);
      if (r) results.push({ gameId: g.gameId, championId: g.championId, createdAt: g.createdAt, ...r });
      if (results.length >= n) break;
    }
    const hits = results.filter((r) => r.hit).length;
    const avgValue = results.length ? results.reduce((a, r) => a + r.value, 0) / results.length : null;
    return { results, hits, total: results.length, rate: results.length ? hits / results.length : null, avgValue };
  }

  // ---------- Comparaison avec toi-même ----------
  // Chiffres clés d'une partie (null quand la donnée manque)
  function gameMetrics(g, d) {
    const min = g.duration / 60;
    return {
      cs_min: g.cs / min, cs10: d && d.cs10 != null ? d.cs10 : null,
      ecart_cs10: d && d.csDiff10 != null ? d.csDiff10 : null, ecart_or10: d && d.goldDiff10 != null ? d.goldDiff10 : null,
      morts: g.deaths, morts_avant_14min: d && d.earlyDeaths != null ? d.earlyDeaths : null,
      kda: (g.kills + g.assists) / Math.max(1, g.deaths),
      participation_kills_pct: d && d.kp != null ? d.kp * 100 : null,
      part_degats_pct: d && d.damageShare != null ? d.damageShare * 100 : null,
      vision_min: g.vision / min, or_min: g.gold / min,
    };
  }
  const METRIC_DIGITS = { cs_min: 1, cs10: 0, ecart_cs10: 0, ecart_or10: 0, morts: 1, morts_avant_14min: 1, kda: 1, participation_kills_pct: 0, part_degats_pct: 0, vision_min: 2, or_min: 0 };
  function averageMetrics(list) {
    const out = {};
    for (const k of Object.keys(METRIC_DIGITS)) {
      const vals = list.map((x) => x[k]).filter((v) => v != null && Number.isFinite(v));
      if (vals.length) { const f = 10 ** METRIC_DIGITS[k]; out[k] = Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * f) / f; }
    }
    return out;
  }

  /**
   * Tes moyennes habituelles (parties de la Faille, sans la partie analysée) :
   * sur ce champion, à ce poste, et l'écart entre tes victoires et tes défaites.
   */
  function selfBaseline(games, details = {}, { championId, position, excludeGameId, limit = 30 } = {}) {
    const pool = srGames(games).filter((g) => String(g.gameId) !== String(excludeGameId));
    const posOf = (g) => (details[g.gameId] && details[g.gameId].position) || positionOfGame(g);
    const summary = (list) => {
      const l = list.slice(0, limit);
      if (!l.length) return null;
      const wins = l.filter((g) => g.win).length;
      return { parties: l.length, victoires_pct: Math.round((wins / l.length) * 100), moyennes: averageMetrics(l.map((g) => gameMetrics(g, details[g.gameId]))) };
    };
    const atPos = position ? pool.filter((g) => posOf(g) === position) : pool;
    const out = {
      sur_ce_champion: championId ? summary(pool.filter((g) => g.championId === championId)) : null,
      a_ce_poste: summary(atPos),
    };
    // Ce qui change entre tes victoires et tes défaites (à ce poste)
    const recent = atPos.slice(0, limit);
    const w = recent.filter((g) => g.win); const lo = recent.filter((g) => !g.win);
    if (w.length >= 3 && lo.length >= 3) {
      const aw = averageMetrics(w.map((g) => gameMetrics(g, details[g.gameId])));
      const al = averageMetrics(lo.map((g) => gameMetrics(g, details[g.gameId])));
      out.victoires_vs_defaites = { victoires: { parties: w.length, ...aw }, defaites: { parties: lo.length, ...al } };
    }
    return out;
  }

  /**
   * Objectifs écrits par Claude dans un bloc « rift-pulse-objectifs » :
   * [{ "type": "cs10", "poste": "MIDDLE", "cible": 65, "pourquoi": "…" }]
   * Renvoie { goals: [{ type, target, position, note }], errors: [] }.
   */
  function parseClaudeGoals(text) {
    const errors = [];
    const src = String(text || '');
    let json = null;
    const block = src.match(/```\s*rift-pulse-objectifs\s*([\s\S]*?)```/i) || src.match(/rift-pulse-objectifs[^\[]*(\[[\s\S]*?\])/i);
    const candidates = [block && block[1], ...(src.match(/\[[\s\S]*?\]/g) || [])].filter(Boolean);
    for (const c of candidates) {
      try { const v = JSON.parse(c.trim().replace(/,\s*([\]}])/g, '$1')); if (Array.isArray(v)) { json = v; break; } } catch (_) { /* suivant */ }
    }
    if (!json) return { goals: [], errors: ['Aucun bloc d\'objectifs trouvé : copie toute la réponse de Claude, ou seulement le bloc « rift-pulse-objectifs ».'] };
    const POS_ALIASES = { MID: 'MIDDLE', MILIEU: 'MIDDLE', ADC: 'BOTTOM', BOT: 'BOTTOM', SUPPORT: 'UTILITY', SUP: 'UTILITY', JUNGLER: 'JUNGLE', TOUS: 'ALL', ALL: 'ALL' };
    const goals = [];
    for (const raw of json) {
      const type = String(raw.type || '').trim();
      const t = GOAL_BY_KEY[type];
      if (!t) { errors.push(`Type d'objectif inconnu : « ${type} »`); continue; }
      const target = Number(String(raw.cible != null ? raw.cible : raw.target).replace(',', '.'));
      if (!Number.isFinite(target)) { errors.push(`Cible invalide pour « ${t.label} »`); continue; }
      let position = String(raw.poste || raw.position || 'ALL').toUpperCase();
      position = POS_ALIASES[position] || position;
      if (position !== 'ALL' && !POSITIONS.includes(position)) position = 'ALL';
      goals.push({ type, target, position, note: raw.pourquoi ? String(raw.pourquoi).slice(0, 300) : '' });
    }
    return { goals, errors };
  }

  return { gameMetrics, averageMetrics, selfBaseline, parseClaudeGoals, matchupStats, pairRecord, lobbyRates, GOAL_TYPES, goalAppliesTo, evaluateGoal, goalProgress, perPositionStats, AXES, POSITIONS, POSITION_LABELS, CLASS_LABELS, SR_QUEUES, positionOfGame, srGames, championStats, computeProfile, describeStyle, styleFit, recommendPool };
});
