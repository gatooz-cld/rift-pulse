// Niveaux de référence (CS, or, kills, vision) par rang et par poste.
// Valeurs par minute, ESTIMÉES à partir de moyennes publiques de la Faille de
// l'invocateur : elles servent de repère, pas de vérité absolue.
(function (root, factory) {
  const m = factory();
  if (typeof module === 'object' && module.exports) module.exports = m;
  else root.Benchmarks = m;
})(typeof self !== 'undefined' ? self : this, () => {
  const TIERS = ['IRON', 'BRONZE', 'SILVER', 'GOLD', 'PLATINUM', 'EMERALD', 'DIAMOND', 'MASTER', 'GRANDMASTER', 'CHALLENGER'];
  const TIER_LABELS = {
    IRON: 'Fer', BRONZE: 'Bronze', SILVER: 'Argent', GOLD: 'Or', PLATINUM: 'Platine', EMERALD: 'Émeraude',
    DIAMOND: 'Diamant', MASTER: 'Maître', GRANDMASTER: 'Grand Maître', CHALLENGER: 'Challenger',
  };

  // Par minute, pour un poste « moyen » (multiplicateurs par poste ci-dessous)
  const BASE = {
    IRON: { cs: 4.6, gold: 330, kills: 0.19, vision: 0.55 },
    BRONZE: { cs: 5.1, gold: 345, kills: 0.195, vision: 0.6 },
    SILVER: { cs: 5.5, gold: 358, kills: 0.2, vision: 0.66 },
    GOLD: { cs: 5.9, gold: 372, kills: 0.2, vision: 0.73 },
    PLATINUM: { cs: 6.3, gold: 385, kills: 0.205, vision: 0.8 },
    EMERALD: { cs: 6.6, gold: 396, kills: 0.205, vision: 0.87 },
    DIAMOND: { cs: 7.0, gold: 408, kills: 0.21, vision: 0.95 },
    MASTER: { cs: 7.4, gold: 418, kills: 0.215, vision: 1.03 },
    GRANDMASTER: { cs: 7.7, gold: 426, kills: 0.215, vision: 1.08 },
    CHALLENGER: { cs: 8.0, gold: 434, kills: 0.22, vision: 1.13 },
  };

  const ROLE = {
    TOP: { cs: 1.0, gold: 1.0, kills: 0.95, vision: 0.85 },
    JUNGLE: { cs: 0.85, gold: 0.97, kills: 1.1, vision: 1.3 },
    MIDDLE: { cs: 1.05, gold: 1.03, kills: 1.15, vision: 0.85 },
    BOTTOM: { cs: 1.1, gold: 1.06, kills: 1.2, vision: 0.8 },
    UTILITY: { cs: 0.17, gold: 0.72, kills: 0.4, vision: 2.6 },
  };

  const METRICS = [
    { key: 'cs', label: 'CS', short: 'CS' },
    { key: 'gold', label: 'Or total', short: 'Or' },
    { key: 'kills', label: 'Kills', short: 'Kills' },
    { key: 'vision', label: 'Vision', short: 'Vision' },
  ];

  // Choix possibles dans les menus : AUTO (mon rang), MINE (mes 20 dernières), ou un rang
  function choices() {
    return [
      { value: 'AUTO', label: 'Mon rang' },
      { value: 'MINE', label: 'Ma moyenne' },
      ...TIERS.map((t) => ({ value: t, label: TIER_LABELS[t] })),
    ];
  }

  // ctx : { role, ownTier, mine } -> { label, rates: {cs, gold, kills, vision} par minute }
  function getRates(choice, ctx = {}) {
    if (choice === 'MINE' && ctx.mine && ctx.mine.games > 0) {
      return { label: `Ma moyenne (${ctx.mine.games} parties)`, rates: ctx.mine };
    }
    let tier = choice;
    if (choice === 'AUTO' || choice === 'MINE' || !BASE[tier]) tier = BASE[ctx.ownTier] ? ctx.ownTier : 'GOLD';
    const role = ROLE[ctx.role] || { cs: 1, gold: 1, kills: 1, vision: 1 };
    const b = BASE[tier];
    const rates = {};
    for (const k of Object.keys(b)) rates[k] = b[k] * role[k];
    const suffix = choice === 'AUTO' ? ' (mon rang)' : choice === 'MINE' ? ' (pas d\'historique)' : '';
    return { label: TIER_LABELS[tier] + suffix, tier, rates };
  }

  // me : { cs, gold, kills, vision } ; minutes de jeu -> lignes de comparaison
  function compare(me, rates, minutes) {
    const m = Math.max(minutes, 0.5);
    return METRICS.map(({ key, label, short }) => {
      const expected = rates[key] * m;
      const value = me[key] || 0;
      return { key, label, short, value, expected, diff: value - expected, ratio: expected > 0 ? value / expected : 1, perMin: value / m, expectedPerMin: rates[key] };
    });
  }

  // Moyennes par minute à partir des 20 dernières parties de la Faille (> 10 min)
  const SR_QUEUES = [400, 420, 430, 440, 490, 480];
  function historyRates(games, limit = 20) {
    const sr = (games || []).filter((g) => SR_QUEUES.includes(g.queueId) && g.duration > 600).slice(0, limit);
    if (!sr.length) return { games: 0, cs: 0, gold: 0, kills: 0, vision: 0 };
    const minutes = sr.reduce((s, g) => s + g.duration / 60, 0);
    const sum = (k) => sr.reduce((s, g) => s + (g[k] || 0), 0);
    return {
      games: sr.length,
      cs: sum('cs') / minutes,
      gold: sum('gold') / minutes,
      kills: sum('kills') / minutes,
      vision: sum('vision') / minutes,
    };
  }

  // Comparaison avec les autres joueurs de la partie.
  // - moyenne des 9 autres (pour les CS : mêmes « farmeurs » que moi, c.-à-d.
  //   supports entre eux, autres postes sans les supports)
  // - adversaire direct : même poste dans l'équipe adverse
  // L'or comparé est l'or en objets (le seul connu pour les autres joueurs).
  function gameComparison(allPlayers, me, itemsGold) {
    const others = (allPlayers || []).filter((p) => p !== me);
    if (!me || !others.length) return null;
    const isSup = me.position === 'UTILITY';
    const farmers = others.filter((p) => (isSup ? p.position === 'UTILITY' : p.position !== 'UTILITY'));
    const avg = (list, f) => (list.length ? list.reduce((s, p) => s + f(p), 0) / list.length : null);
    const values = (p) => ({ cs: p.scores.creepScore, gold: itemsGold(p), kills: p.scores.kills, vision: p.scores.wardScore });
    const opponent = me.position
      ? others.find((p) => p.team !== me.team && p.position === me.position) || null
      : null;
    return {
      avg: {
        cs: avg(farmers.length ? farmers : others, (p) => p.scores.creepScore),
        gold: avg(others, itemsGold),
        kills: avg(others, (p) => p.scores.kills),
        vision: avg(others, (p) => p.scores.wardScore),
      },
      me: values(me),
      opponent,
      opp: opponent ? values(opponent) : null,
    };
  }

  return { TIERS, TIER_LABELS, BASE, ROLE, METRICS, choices, getRates, compare, historyRates, SR_QUEUES, gameComparison };
});
