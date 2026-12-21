// Conseils de phase de lane pour un match-up (ton champion contre le sien).
// Partagé : le process principal génère les conseils, les fenêtres les affichent.
//
// Tout part de données réelles, rien n'est inventé :
//  - OP.GG (guide du match-up, dans les deux sens) : taux de victoire du
//    match-up, qui a l'avantage en lane et en duel, style conseillé, conseil
//    spécifique, builds, et taux de victoire selon la DURÉE de la partie
//    (c'est ce qui dit si un champion « scale » ou est fort tôt) ;
//  - les classes des champions (assassin, mage, tireur…) ;
//  - ton historique : ton bilan dans ce match-up, tes écarts à 10 min, tes
//    morts précoces, tes CS habituels.
(function (root, factory) {
  const m = factory();
  if (typeof module === 'object' && module.exports) module.exports = m;
  else root.LaneCoach = m;
})(typeof self !== 'undefined' ? self : this, () => {
  const BUCKET_LABEL = { 0: 'moins de 25 min', 25: '25 à 30 min', 30: '30 à 35 min', 35: '35 à 40 min', 40: 'plus de 40 min' };
  const pct = (x) => `${(Math.round(x * 1000) / 10).toString().replace('.', ',')} %`;
  const avg = (...xs) => { const l = xs.filter((x) => Number.isFinite(x)); return l.length ? l.reduce((a, b) => a + b, 0) / l.length : null; };
  const JUNGLE = 'JUNGLE';

  // Courbe « taux de victoire selon la durée » -> profil de puissance
  function powerCurve(gameLengths) {
    const by = {};
    for (const g of gameLengths || []) by[g.game_length] = g.rate;
    const early = by[0];
    const late = avg(by[35], by[40]);
    if (!Number.isFinite(early) || !Number.isFinite(late)) return null;
    const best = (gameLengths || []).reduce((b, g) => (!b || g.rate > b.rate ? g : b), null);
    const worst = (gameLengths || []).reduce((b, g) => (!b || g.rate < b.rate ? g : b), null);
    let type = 'stable';
    if (late - early >= 0.05) type = 'scaling';
    else if (early - late >= 0.025) type = 'early'; // ex. Draven : 52,5 % → 49,7 %
    return { type, early, late, best: best && { label: BUCKET_LABEL[best.game_length], rate: best.rate }, worst: worst && { label: BUCKET_LABEL[worst.game_length], rate: worst.rate } };
  }

  // Conseils selon la classe de l'adversaire
  const CLASS_TIPS = {
    assassin: (n) => `${n} est un assassin : à partir de son niveau 6, ne reste pas à mi-vie à portée de son combo et garde un sort défensif (Saut éclair, bouclier…) pour lui.`,
    mage: (n) => `${n} est un mage qui harcèle à distance : reste derrière tes sbires et avance pour farmer quand ses sorts principaux sont en recharge.`,
    marksman: (n) => `${n} frappe à distance avec ses attaques de base : échange quand il tape un sbire, et évite les longs échanges à sa portée.`,
    fighter: (n) => `${n} gagne les échanges longs : préfère des échanges courts (un sort, puis recule) et ne le laisse pas s'accrocher à toi.`,
    tank: (n) => `${n} fait peu de dégâts mais encaisse : ne le poursuis pas sous sa tour, farme et prends l'avance en or et en plaques.`,
    support: (n) => `${n} vit de ses engages : reste hors de portée de son contrôle quand ton allié est loin.`,
  };

  // input : { me: {name, roles}, opp: {name, roles}, position,
  //           mine: données OP.GG du guide (moi contre lui), theirs: (lui contre moi),
  //           personal: { pair: {games, wins}, vs: {games, wins, csDiff10, goldDiff10}, earlyDeaths, myCs10, lobbyCs } }
  function buildAdvice(input) {
    const { me, opp, position } = input;
    const mine = input.mine || {};
    const theirs = input.theirs || {};
    const personal = input.personal || {};
    const isJungle = position === JUNGLE;
    const phase = isJungle ? 'le début de partie' : 'la phase de lane';

    // ---------- Verdict ----------
    const vs = (mine.counters || []).find((c) => c.champion_id === opp.id);
    const winRate = vs && vs.play ? vs.win / vs.play : null;
    const games = vs ? vs.play : null;
    const laneAdv = mine.lane_advantage_champion || null;
    const soloAdv = mine.lane_solo_kill_advantage_champion || null;
    const iHaveLane = laneAdv && laneAdv === me.enName;
    const heHasLane = laneAdv && laneAdv === opp.enName;
    let level = 'equal';
    if ((winRate != null && winRate >= 0.52) || (iHaveLane && (winRate == null || winRate >= 0.49))) level = 'favorable';
    if ((winRate != null && winRate <= 0.48) || (heHasLane && (winRate == null || winRate <= 0.51))) level = 'hard';
    const verdictText = {
      favorable: `Match-up plutôt favorable : tu as les armes pour prendre l'avantage pendant ${phase}.`,
      equal: 'Match-up équilibré : il se jouera sur les détails (farm, timing des échanges, aide du jungler).',
      hard: `Match-up difficile : l'objectif est de passer ${phase} sans prendre de retard, pas de la gagner.`,
    }[level];

    const myCurve = powerCurve(mine.game_lengths);
    const oppCurve = powerCurve(theirs.game_lengths);
    const style = mine.recommended_play_style;

    // ---------- Plan de la phase de lane ----------
    const plan = [];
    if (iHaveLane && (style === 'aggressive' || level === 'favorable')) {
      plan.push({ kind: 'good', text: isJungle ? `Tu domines ${opp.name} tôt : conteste ses camps et le carapateur, et punis ses mauvaises positions.` : `Tu as l'avantage en lane : cherche les échanges dès les niveaux 2-3, pousse pour prendre des plaques et l'empêcher de farmer.` });
    } else if (heHasLane) {
      plan.push({ kind: 'bad', text: isJungle ? `${opp.name} est plus fort que toi tôt : évite de le croiser seul, joue du côté opposé de la carte et suis tes lanes qui ont l'avantage.` : `${opp.name} a l'avantage en lane : joue prudemment, laisse la vague venir vers ta tour, prends seulement des échanges courts quand il gaspille un sort, et préviens ton jungler.` });
    } else {
      plan.push({ kind: 'neutral', text: `Aucun des deux ne domine nettement ${phase} : l'écart se fera au farm et au timing de vos échanges.` });
    }
    if (soloAdv && soloAdv === opp.enName) plan.push({ kind: 'bad', text: isJungle ? `En duel, c'est ${opp.name} qui gagne le plus souvent : ne l'affronte pas seul dans sa jungle, fais-le avec l'aide d'une lane.` : `En duel, c'est ${opp.name} qui gagne le plus souvent (kills en solo) : pas d'all-in sans ton jungler ou un net avantage de vie.` });
    else if (soloAdv && soloAdv === me.enName) plan.push({ kind: 'good', text: `En duel, c'est toi qui tues le plus souvent : quand il est à mi-vie ou a utilisé son sort de fuite, tu peux engager.` });

    if (myCurve) {
      if (myCurve.type === 'scaling') plan.push({ kind: 'neutral', text: `${me.name} est un champion de fin de partie (${pct(myCurve.early)} de victoires avant 25 min, ${pct(myCurve.late)} après 35 min) : priorité au farm, évite de mourir, ne force rien. Le temps joue pour toi.` });
      else if (myCurve.type === 'early') plan.push({ kind: 'neutral', text: `${me.name} est fort tôt et perd en puissance avec le temps (${pct(myCurve.early)} avant 25 min, ${pct(myCurve.late)} après 35 min) : convertis ton avance vite (plaques, dragons, roams) et cherche à finir avant 30 min.` });
    }
    if (oppCurve) {
      if (oppCurve.type === 'scaling') plan.push({ kind: 'neutral', text: `${opp.name} devient bien plus fort en fin de partie (${pct(oppCurve.early)} → ${pct(oppCurve.late)}) : punis-le pendant ${phase} et aide ton équipe à finir tôt.` });
      else if (oppCurve.type === 'early') plan.push({ kind: 'neutral', text: `${opp.name} est surtout fort tôt (${pct(oppCurve.early)} → ${pct(oppCurve.late)}) : survis à son début de partie, ton moment arrive après.` });
    }

    // ---------- Moments forts ----------
    const timeline = [];
    if (!isJungle) timeline.push({ when: 'Niveau 2', who: 'both', text: 'Le premier à atteindre le niveau 2 (première vague + 3 sbires de la deuxième) peut engager un échange gagnant.' });
    timeline.push({ when: 'Niveau 6', who: 'both', text: `Les ultimes changent le duel : regarde le niveau de ${opp.name} (Tab) avant d'engager ou de rester à portée.` });
    const myCore = (mine.core_items && mine.core_items[0] && mine.core_items[0].ids_names) || [];
    const oppCore = (theirs.core_items && theirs.core_items[0] && theirs.core_items[0].ids_names) || [];
    if (myCore[0]) timeline.push({ when: '≈ 9-12 min', who: 'me', text: `Ton premier objet (${myCore[0]}) : premier gros gain de puissance, bon moment pour un échange ou un objectif.` });
    if (oppCore[0]) timeline.push({ when: '≈ 9-12 min', who: 'opp', text: `Son premier objet (${oppCore[0]}) : après son retour en base, ${opp.name} frappe plus fort${isJungle ? ', méfie-toi de ses gank et de ses invasions' : ', méfie-toi de son retour en lane'}.` });
    if (myCore[1]) timeline.push({ when: '≈ 18-22 min', who: 'me', text: `Deux objets (${myCore[0]} + ${myCore[1]}) : tu es pleinement efficace en combat d'équipe.` });
    // Un « moment fort » seulement s'il est net (52 % de victoires ou plus)
    if (myCurve && myCurve.best && myCurve.best.rate >= 0.52) timeline.push({ when: myCurve.best.label, who: 'me', text: `C'est là que ${me.name} gagne le plus (${pct(myCurve.best.rate)} de victoires).` });
    if (oppCurve && oppCurve.best && oppCurve.best.rate >= 0.52) timeline.push({ when: oppCurve.best.label, who: 'opp', text: `C'est là que ${opp.name} est le plus dangereux (${pct(oppCurve.best.rate)} de victoires).` });

    // ---------- Attention ----------
    const watch = [];
    for (const c of (opp.roles || []).slice(0, 1)) if (CLASS_TIPS[c]) watch.push({ kind: 'neutral', text: CLASS_TIPS[c](opp.name) });
    if (mine.opponent_champion_tip) watch.push({ kind: 'tip', text: mine.opponent_champion_tip, en: true, label: `Contre ${opp.name}` });
    if (theirs.opponent_champion_tip && theirs.opponent_champion_tip !== mine.opponent_champion_tip) watch.push({ kind: 'tip', text: theirs.opponent_champion_tip, en: true, label: `Ce que ${opp.name} va chercher contre toi` });

    // ---------- Toi dans ce match-up ----------
    const mineNotes = [];
    const pair = personal.pair;
    if (pair && pair.games) mineNotes.push({ kind: pair.wins / pair.games >= 0.5 ? 'good' : 'bad', text: `Avec ${me.name} contre ${opp.name} : ${pair.wins} victoire${pair.wins > 1 ? 's' : ''} sur ${pair.games} partie${pair.games > 1 ? 's' : ''}.` });
    const v = personal.vs;
    if (v && v.games >= 2) {
      mineNotes.push({ kind: v.winRate >= 0.5 ? 'good' : 'bad', text: `Contre ${opp.name} (tous tes champions) : ${v.wins}/${v.games}${v.csDiff10 != null ? `, ${v.csDiff10 >= 0 ? '+' : ''}${Math.round(v.csDiff10)} CS à 10 min en moyenne` : ''}${v.goldDiff10 != null ? `, ${v.goldDiff10 >= 0 ? '+' : ''}${Math.round(v.goldDiff10)} or` : ''}.` });
      if (v.csDiff10 != null && v.csDiff10 <= -8) mineNotes.push({ kind: 'bad', text: 'Tu perds souvent du farm dans ce match-up : même sous pression, concentre-toi sur les derniers coups (sous ta tour, chaque sbire compte).' });
    }
    if (personal.earlyDeaths != null && personal.earlyDeaths >= 1.5) mineNotes.push({ kind: 'bad', text: `Tu meurs en moyenne ${personal.earlyDeaths.toFixed(1).replace('.', ',')} fois avant 14 min : contre ${opp.name}, une mort de moins vaut mieux qu'un kill risqué.` });
    if (!mineNotes.length) mineNotes.push({ kind: 'neutral', text: `Pas encore de partie enregistrée dans ce match-up.` });

    // ---------- Objectif conseillé ----------
    let goal = null;
    if (position !== 'UTILITY') {
      // Ton niveau habituel, sinon les joueurs de tes parties, sinon la moyenne de ton rang
      const base = Math.max(personal.myCs10 || 0, personal.lobbyCs ? personal.lobbyCs * 8.5 : 0) || (personal.benchCs ? personal.benchCs * 8.5 : 0);
      if (base > 0) {
        const target = Math.round(base + (level === 'hard' ? 0 : 5));
        goal = { type: 'cs10', target, text: `${target} CS à 10 min${level === 'hard' ? ' (même en match-up difficile, garde ton farm)' : ''}` };
      }
    } else {
      goal = { type: 'visionPerMin', target: 1.5, text: 'Vision par minute ≥ 1,5 (contrôle de la rivière pour ton ADC)' };
    }

    return {
      me: { id: me.id, name: me.name }, opp: { id: opp.id, name: opp.name }, position,
      verdict: { level, text: verdictText, winRate, games, laneAdvantage: laneAdv, style },
      myCurve, oppCurve, plan, timeline, watch, mine: mineNotes, goal,
      lengths: { me: mine.game_lengths || [], opp: theirs.game_lengths || [] },
    };
  }

  return { buildAdvice, powerCurve, BUCKET_LABEL };
});
