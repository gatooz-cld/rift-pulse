// Timers des objectifs neutres et des camps de jungle.
// Partagé entre le process principal (require) et les fenêtres (balise <script>).
//
// Les objectifs changent d'une saison à l'autre (Atakhan a disparu, etc.).
// Rift Pulse s'adapte tout seul : à la fin de chaque partie il note, pour le
// patch en cours, quels objectifs ont été tués. Un objectif jamais vu en
// 3 parties est masqué ; il réapparaît dès qu'il est tué. Les temps
// d'apparition et l'affichage se règlent aussi à la main (onglet Réglages).
(function (root, factory) {
  const m = factory();
  if (typeof module === 'object' && module.exports) module.exports = m;
  else root.Objectives = m;
})(typeof self !== 'undefined' ? self : this, () => {
  // core : toujours présent (dragon, baron) ; defaultOn : affiché tant que
  // l'apprentissage ne prouve pas qu'il a disparu ; sinon masqué tant qu'il
  // n'a pas été vu sur le patch en cours.
  const OBJECTIVES = [
    { key: 'dragon', label: 'Dragon', icon: '🐉', event: 'DragonKill', first: 5 * 60, respawn: 5 * 60, elderRespawn: 6 * 60, core: true },
    { key: 'grubs', label: 'Larves du néant', icon: '🪲', event: 'HordeKill', first: 8 * 60, defaultOn: true },
    { key: 'herald', label: 'Héraut', icon: '👁️', event: 'HeraldKill', first: 15 * 60, defaultOn: true },
    { key: 'atakhan', label: 'Atakhan', icon: '🌑', event: 'AtakhanKill', first: 20 * 60, defaultOn: false },
    { key: 'baron', label: 'Baron Nashor', icon: '👑', event: 'BaronKill', first: 20 * 60, respawn: 6 * 60, core: true },
  ];
  const DEF = Object.fromEntries(OBJECTIVES.map((o) => [o.key, o]));
  const KNOWN_EVENTS = new Set(OBJECTIVES.map((o) => o.event));
  const MIN_GAMES_TO_HIDE = 3;

  // Règles effectives à partir des réglages (mode manuel, temps, apprentissage)
  function effectiveRules(settings = {}) {
    const modes = settings.objectiveModes || {};
    const firsts = settings.objectiveFirst || {};
    const stats = (settings.objectiveStats || {})[settings.currentPatch || 'inconnu'] || {};
    const out = {};
    for (const o of OBJECTIVES) {
      const mode = modes[o.key] || 'auto';
      const st = stats[o.key] || { games: 0, kills: 0 };
      let enabled = true;
      let reason = '';
      if (mode === 'on') { enabled = true; reason = 'affiché (réglage manuel)'; }
      else if (mode === 'off') { enabled = false; reason = 'masqué (réglage manuel)'; }
      else if (st.kills > 0) { enabled = true; reason = `vu dans ${st.kills} partie(s) sur ce patch`; }
      else if (o.core) { enabled = true; reason = 'objectif permanent'; }
      else if (!o.defaultOn) { enabled = false; reason = 'pas encore vu sur ce patch'; }
      else if (st.games >= MIN_GAMES_TO_HIDE) { enabled = false; reason = `jamais vu en ${st.games} parties sur ce patch`; }
      else { reason = st.games ? `vérification en cours (${st.games}/${MIN_GAMES_TO_HIDE} parties)` : 'par défaut'; }
      out[o.key] = { enabled, mode, reason, first: Number.isFinite(firsts[o.key]) ? firsts[o.key] : o.first, stats: st };
    }
    return out;
  }

  // Fin de partie : quels objectifs « auraient dû » apparaître, et lesquels ont été tués
  function observeGame(data, rules) {
    const t = (data && data.gameData && data.gameData.gameTime) || 0;
    const events = (data && data.events && data.events.Events) || [];
    const out = {};
    for (const o of OBJECTIVES) {
      const first = rules && rules[o.key] ? rules[o.key].first : o.first;
      const killed = events.some((e) => e.EventName === o.event);
      if (killed || t >= first + 10 * 60) out[o.key] = { killed };
    }
    return out;
  }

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
  function computeObjectives(data, myTeam, rules) {
    rules = rules || effectiveRules({});
    const on = (k) => !rules[k] || rules[k].enabled;
    const firstOf = (k) => (rules[k] ? rules[k].first : DEF[k].first);
    const TIMINGS = {
      dragon: { first: firstOf('dragon'), respawn: DEF.dragon.respawn, elderRespawn: DEF.dragon.elderRespawn },
      grubs: { first: firstOf('grubs') },
      herald: { first: firstOf('herald') },
      atakhan: { first: firstOf('atakhan') },
      baron: { first: firstOf('baron'), respawn: DEF.baron.respawn },
    };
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
    if (on('dragon')) out.push({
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
    if (on('grubs') && (!on('herald') || t < TIMINGS.herald.first)) {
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
      if (!on(key)) continue;
      if (key === 'herald' && on('grubs') && t < TIMINGS.grubs.first) continue; // on affiche d'abord les larves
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
    if (on('baron')) out.push({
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

  return { OBJECTIVES, KNOWN_EVENTS, JUNGLE_CAMPS, DRAGON_TYPES, effectiveRules, observeGame, computeObjectives, computeCamps, findJungler };
});
