// Timers des objectifs neutres et des camps de jungle.
// Partagé entre le process principal (require) et les fenêtres (balise <script>).
// Les valeurs de spawn changent selon les patchs : ajuste-les ici si besoin.
(function (root, factory) {
  const m = factory();
  if (typeof module === 'object' && module.exports) module.exports = m;
  else root.Objectives = m;
})(typeof self !== 'undefined' ? self : this, () => {
  const TIMINGS = {
    dragon: { first: 5 * 60, respawn: 5 * 60, elderRespawn: 6 * 60 },
    grubs: { first: 8 * 60 }, // larves du néant (disparaissent à l'arrivée du Héraut)
    herald: { first: 15 * 60 },
    atakhan: { first: 20 * 60 },
    baron: { first: 25 * 60, respawn: 6 * 60 },
  };

  // Camps suivis à la main (raccourci clavier ou clic dans l'overlay déverrouillé)
  const JUNGLE_CAMPS = [
    { id: 'enemyBlue', label: 'Bleu ennemi', short: 'B', side: 'enemy', kind: 'blue', respawn: 300, hotkey: '1' },
    { id: 'enemyRed', label: 'Rouge ennemi', short: 'R', side: 'enemy', kind: 'red', respawn: 300, hotkey: '2' },
    { id: 'allyBlue', label: 'Bleu allié', short: 'B', side: 'ally', kind: 'blue', respawn: 300, hotkey: '3' },
    { id: 'allyRed', label: 'Rouge allié', short: 'R', side: 'ally', kind: 'red', respawn: 300, hotkey: '4' },
    { id: 'scuttleTop', label: 'Carapateur haut', short: 'C↑', side: 'river', kind: 'scuttle', respawn: 150, hotkey: '5' },
    { id: 'scuttleBot', label: 'Carapateur bas', short: 'C↓', side: 'river', kind: 'scuttle', respawn: 150, hotkey: '6' },
  ];

  const DRAGON_TYPES = {
    Fire: 'Infernal', Water: 'Océan', Earth: 'Montagne', Air: 'Nuages',
    Hextech: 'Hextech', Chemtech: 'Chimtech', Elder: 'Ancestral',
  };

  function teamResolver(allPlayers) {
    const map = {};
    for (const p of allPlayers || []) {
      for (const n of [p.riotIdGameName, p.summonerName, p.riotId, p.championName]) if (n) map[n] = p.team;
    }
    return (name) => map[name] || null;
  }

  // Renvoie l'état de chaque objectif à l'instant gameTime.
  // state : 'upcoming' (pas encore là), 'alive' (disponible), 'taken' (pris, ne revient pas)
  function computeObjectives(data, myTeam) {
    const t = (data && data.gameData && data.gameData.gameTime) || 0;
    const events = ((data && data.events && data.events.Events) || []).slice().sort((a, b) => a.EventTime - b.EventTime);
    const teamOf = teamResolver(data && data.allPlayers);
    const rel = (team) => (!team ? null : team === myTeam ? 'ally' : 'enemy');
    const out = [];

    // Dragons
    const dragons = events.filter((e) => e.EventName === 'DragonKill');
    const counts = { ally: 0, enemy: 0 };
    let soul = null;
    let elderPhase = false;
    for (const d of dragons) {
      const side = rel(teamOf(d.KillerName));
      if (d.DragonType !== 'Elder' && side) {
        counts[side]++;
        if (counts[side] >= 4 && !soul) { soul = side; elderPhase = true; }
      }
    }
    const lastDragon = dragons[dragons.length - 1];
    const dragonNext = lastDragon
      ? lastDragon.EventTime + (elderPhase ? TIMINGS.dragon.elderRespawn : TIMINGS.dragon.respawn)
      : TIMINGS.dragon.first;
    out.push({
      key: 'dragon',
      label: elderPhase ? 'Dragon ancestral' : 'Dragon',
      state: t >= dragonNext ? 'alive' : 'upcoming',
      spawnAt: dragonNext,
      remaining: Math.max(0, dragonNext - t),
      counts,
      soul,
      last: lastDragon ? { type: DRAGON_TYPES[lastDragon.DragonType] || lastDragon.DragonType, side: rel(teamOf(lastDragon.KillerName)), stolen: lastDragon.Stolen === 'True' } : null,
    });

    // Larves du néant
    const grubs = events.filter((e) => e.EventName === 'HordeKill');
    const grubCounts = { ally: 0, enemy: 0 };
    for (const g of grubs) { const s = rel(teamOf(g.KillerName)); if (s) grubCounts[s]++; }
    if (t < TIMINGS.herald.first) {
      out.push({
        key: 'grubs', label: 'Larves', counts: grubCounts,
        state: grubs.length >= 3 ? 'taken' : t >= TIMINGS.grubs.first ? 'alive' : 'upcoming',
        spawnAt: TIMINGS.grubs.first, remaining: Math.max(0, TIMINGS.grubs.first - t),
      });
    }

    // Objectifs uniques : Héraut, Atakhan
    for (const [key, label, evName] of [['herald', 'Héraut', 'HeraldKill'], ['atakhan', 'Atakhan', 'AtakhanKill']]) {
      const kill = events.find((e) => e.EventName === evName);
      const spawn = TIMINGS[key].first;
      if (key === 'herald' && t < TIMINGS.grubs.first) continue; // on affiche d'abord les larves
      out.push({
        key, label, spawnAt: spawn, remaining: Math.max(0, spawn - t),
        state: kill ? 'taken' : t >= spawn ? 'alive' : 'upcoming',
        takenBy: kill ? rel(teamOf(kill.KillerName)) : null,
      });
    }

    // Baron
    const barons = events.filter((e) => e.EventName === 'BaronKill');
    const lastBaron = barons[barons.length - 1];
    const baronNext = lastBaron ? lastBaron.EventTime + TIMINGS.baron.respawn : TIMINGS.baron.first;
    out.push({
      key: 'baron', label: 'Baron', spawnAt: baronNext, remaining: Math.max(0, baronNext - t),
      state: t >= baronNext ? 'alive' : 'upcoming',
      buffUntil: lastBaron && t < lastBaron.EventTime + 180 ? lastBaron.EventTime + 180 : null,
      buffSide: lastBaron ? rel(teamOf(lastBaron.KillerName)) : null,
    });

    return out;
  }

  // timers : { campId: { diedAt } } -> liste avec le temps restant
  function computeCamps(timers, gameTime) {
    return JUNGLE_CAMPS.map((c) => {
      const tm = timers && timers[c.id];
      const respawnAt = tm ? tm.diedAt + c.respawn : null;
      const remaining = respawnAt != null ? respawnAt - gameTime : null;
      return { ...c, running: remaining != null && remaining > 0, remaining: remaining != null ? Math.max(0, remaining) : null };
    });
  }

  // Trouve le jungler d'une équipe (poste JUNGLE, sinon porteur de Châtiment)
  function findJungler(allPlayers, team) {
    const players = (allPlayers || []).filter((p) => p.team === team);
    return players.find((p) => p.position === 'JUNGLE')
      || players.find((p) => {
        const s = p.summonerSpells || {};
        return [s.summonerSpellOne, s.summonerSpellTwo].some((sp) => sp && /smite|châtiment/i.test(`${sp.displayName} ${sp.rawDisplayName || ''}`));
      })
      || null;
  }

  return { TIMINGS, JUNGLE_CAMPS, DRAGON_TYPES, computeObjectives, computeCamps, findJungler };
});
