// Simulation pour tester sans League of Legends :
//  - port 2999 : la Live Client Data API (le jeu)
//  - port 2998 : un faux client League (profil, rang, historique, sélection des champions)
// Usage : npm run mock   (puis, dans un autre terminal : npm run start:mock)
// Options : SPEED=10 (secondes de jeu par seconde réelle)  CHAMPSELECT=0 (s de sélection)
//           LOADING=3 (s de chargement)  START_AT=0 (temps de jeu initial, s)
//           END_AT=0 (temps de jeu de fin de partie, s ; 0 = jamais)

const http = require('http');

const PORT = Number(process.env.PORT || 2999);
const SPEED = Number(process.env.SPEED || 10);
const LOADING = Number(process.env.LOADING || 3);
const START_AT = Number(process.env.START_AT || 0); // temps de jeu initial (s)
const CHAMPSELECT = Number(process.env.CHAMPSELECT || 0);
const END_AT = Number(process.env.END_AT || 0);
const LCU_PORT = Number(process.env.LCU_PORT || 2998);

const ROSTER = [
  ['ORDER', 'Faker Fan', 'EUW', 'Ahri', 'MIDDLE', [6655, 3020, 4645]],
  ['ORDER', 'JungleDiff', 'EUW', 'Lee Sin', 'JUNGLE', [6692, 3111, 3071]],
  ['ORDER', 'TopGap', 'EUW', 'Garen', 'TOP', [3078, 3047, 3053]],
  ['ORDER', 'Kite King', 'EUW', 'Jinx', 'BOTTOM', [6672, 3006, 3031]],
  ['ORDER', 'WardBot', 'EUW', 'Thresh', 'UTILITY', [3190, 3117, 3109]],
  ['CHAOS', 'Shadow Isle', 'EUW', 'Zed', 'MIDDLE', [6692, 3158, 3142]],
  ['CHAOS', 'Smite Steal', 'EUW', 'Kha\'Zix', 'JUNGLE', [6691, 3111, 3814]],
  ['CHAOS', 'Iron Wall', 'EUW', 'Ornn', 'TOP', [3068, 3047, 3075]],
  ['CHAOS', 'Arrow', 'EUW', 'Ezreal', 'BOTTOM', [3042, 3158, 3508]],
  ['CHAOS', 'Bubble', 'EUW', 'Nami', 'UTILITY', [3853, 3158, 6617]],
];
const RAW = { 'Lee Sin': 'LeeSin', "Kha'Zix": 'Khazix' };
const CHAMP_IDS = { Ahri: 103, 'Lee Sin': 64, Garen: 86, Jinx: 222, Thresh: 412, Zed: 238, "Kha'Zix": 121, Ornn: 516, Ezreal: 81, Nami: 267 };
const RANKS = [
  ['PLATINUM', 'II', 54, 61, 52], ['EMERALD', 'IV', 12, 88, 80], ['PLATINUM', 'I', 77, 40, 43], ['GOLD', 'I', 90, 120, 101], ['PLATINUM', 'III', 33, 25, 29],
  ['EMERALD', 'III', 41, 70, 58], ['DIAMOND', 'IV', 5, 150, 139], ['PLATINUM', 'II', 60, 33, 31], null, ['PLATINUM', 'IV', 0, 18, 22],
];
const puuid = (i) => `mock-puuid-${String(i).padStart(2, '0')}-0000-4000-8000-rift-pulse`;
const ME = 0;
const started = Date.now();

// Pseudo-aléatoire déterministe pour avoir une partie reproductible
function rng(seed) { let s = seed; return () => (s = (s * 16807) % 2147483647) / 2147483647; }

function buildGame(t) {
  const r = rng(42);
  const m = t / 60;
  const events = [{ EventID: 0, EventName: 'GameStart', EventTime: 0 }];
  if (t > 65) events.push({ EventID: 1, EventName: 'MinionsSpawning', EventTime: 65 });

  const scores = ROSTER.map(() => ({ kills: 0, deaths: 0, assists: 0 }));
  // Génère des kills au fil du temps
  let id = 2;
  for (let et = 150; et < t; et += 35 + Math.floor(r() * 60)) {
    const blueWins = r() < 0.56;
    const killers = blueWins ? [0, 1, 2, 3, 4] : [5, 6, 7, 8, 9];
    const victims = blueWins ? [5, 6, 7, 8, 9] : [0, 1, 2, 3, 4];
    const k = killers[Math.floor(r() * 5)];
    const v = victims[Math.floor(r() * 5)];
    const a = killers.filter((x) => x !== k && r() < 0.4);
    scores[k].kills++; scores[v].deaths++; a.forEach((x) => scores[x].assists++);
    if (id === 2) events.push({ EventID: id++, EventName: 'FirstBlood', EventTime: et, Recipient: ROSTER[k][1] });
    events.push({ EventID: id++, EventName: 'ChampionKill', EventTime: et, KillerName: ROSTER[k][1], VictimName: ROSTER[v][1], Assisters: a.map((x) => ROSTER[x][1]) });
  }
  if (t > 330) events.push({ EventID: id++, EventName: 'DragonKill', EventTime: 330, DragonType: 'Fire', Stolen: 'False', KillerName: 'JungleDiff' });
  if (t > 480) events.push({ EventID: id++, EventName: 'HordeKill', EventTime: 480, KillerName: 'Smite Steal' });
  if (t > 610) events.push({ EventID: id++, EventName: 'FirstBrick', EventTime: 610, KillerName: 'TopGap' });
  if (t > 611) events.push({ EventID: id++, EventName: 'TurretKilled', EventTime: 611, KillerName: 'TopGap', TurretKilled: 'Turret_T2_L_03_A' });
  if (t > 900) events.push({ EventID: id++, EventName: 'DragonKill', EventTime: 900, DragonType: 'Water', Stolen: 'True', KillerName: 'Smite Steal' });
  if (t > 960) events.push({ EventID: id++, EventName: 'HeraldKill', EventTime: 960, KillerName: 'JungleDiff' });
  if (t > 1230) events.push({ EventID: id++, EventName: 'AtakhanKill', EventTime: 1230, KillerName: 'Smite Steal' });
  if (t > 1560) events.push({ EventID: id++, EventName: 'BaronKill', EventTime: 1560, Stolen: 'False', KillerName: 'JungleDiff' });
  events.sort((x, y) => x.EventTime - y.EventTime);

  const allPlayers = ROSTER.map(([team, name, tag, champ, pos, build], i) => {
    const csRate = pos === 'UTILITY' ? 1.2 : pos === 'JUNGLE' ? 5.8 : 6.5 + (i % 3) * 0.6;
    const level = Math.min(18, 1 + Math.floor(Math.sqrt(t / 25)));
    const nItems = Math.min(build.length, Math.floor(m / 8));
    const items = [{ itemID: pos === 'UTILITY' ? 3865 : 1055, slot: 0, count: 1, displayName: '' }];
    for (let k = 0; k < nItems; k++) items.push({ itemID: build[k], slot: k + 1, count: 1, displayName: '' });
    items.push({ itemID: pos === 'UTILITY' ? 3364 : 3340, slot: 6, count: 1, displayName: '' });
    const isDead = i === 6 && Math.floor(t / 20) % 5 === 0;
    return {
      championName: champ,
      rawChampionName: `game_character_displayname_${RAW[champ] || champ}`,
      isBot: false,
      isDead,
      respawnTimer: isDead ? 20 - (t % 20) : 0,
      items,
      level,
      position: pos,
      riotId: `${name}#${tag}`,
      riotIdGameName: name,
      riotIdTagLine: tag,
      summonerName: `${name}#${tag}`,
      team,
      summonerSpells: {
        summonerSpellOne: { displayName: 'Flash', rawDisplayName: 'GeneratedTip_SummonerSpell_SummonerFlash_DisplayName' },
        summonerSpellTwo: pos === 'JUNGLE' ? { displayName: 'Châtiment', rawDisplayName: 'GeneratedTip_SummonerSpell_SummonerSmite_DisplayName' } : { displayName: 'Embrasement', rawDisplayName: 'GeneratedTip_SummonerSpell_SummonerDot_DisplayName' },
      },
      // Comme le vrai jeu : les CS ne sont publiés que par paliers de 10
      trueCs: Math.floor(Math.max(0, t - 90) / 60 * csRate),
      scores: { ...scores[i], creepScore: Math.floor(Math.floor(Math.max(0, t - 90) / 60 * csRate) / 10) * 10, wardScore: Math.round(m * (pos === 'UTILITY' ? 2.2 : 0.7)) },
    };
  });

  const me = allPlayers[ME];
  const maxHealth = 590 + me.level * 96;
  return {
    activePlayer: {
      riotId: me.riotId,
      riotIdGameName: me.riotIdGameName,
      summonerName: me.summonerName,
      level: me.level,
      // Or « réel » : passif + 21 par sbire + 300 par kill, achats tous les 1 400 or
      currentGold: Math.floor((500 + 2.04 * t + me.trueCs * 21 + me.scores.kills * 300) % 1400),
      championStats: {
        abilityPower: 20 + m * 9, attackDamage: 53 + me.level * 3, armor: 21 + me.level * 4.7, magicResist: 30 + me.level * 1.3,
        attackSpeed: 0.668 + me.level * 0.012, moveSpeed: 330 + (m > 8 ? 45 : 0), abilityHaste: m > 8 ? 20 : 0,
        critChance: 0, lifeSteal: 0,
        currentHealth: maxHealth * (0.45 + 0.5 * Math.abs(Math.sin(t / 30))), maxHealth,
        resourceType: 'MANA', resourceMax: 418 + me.level * 25, resourceValue: (418 + me.level * 25) * 0.7,
      },
    },
    allPlayers,
    events: { Events: events },
    gameData: { gameMode: 'CLASSIC', gameTime: t, mapName: 'Map11', mapNumber: 11, mapTerrain: 'Default' },
  };
}

// ---------- Faux client League (LCU) ----------
function phaseAt(elapsed) {
  if (elapsed < CHAMPSELECT) return 'ChampSelect';
  if (elapsed < CHAMPSELECT + LOADING) return 'GameStart';
  if (END_AT && START_AT + (elapsed - CHAMPSELECT - LOADING) * SPEED >= END_AT) return 'EndOfGame';
  return 'InProgress';
}

function rankedStats(i) {
  const r = RANKS[i];
  const entry = r ? { tier: r[0], division: r[1], leaguePoints: r[2], wins: r[3], losses: r[4] } : { tier: 'NONE', division: 'NA', leaguePoints: 0, wins: 0, losses: 0 };
  return { queueMap: { RANKED_SOLO_5x5: entry, RANKED_FLEX_SR: { tier: 'GOLD', division: 'II', leaguePoints: 20, wins: 9, losses: 7 } } };
}

function matchHistory() {
  const r = rng(7);
  const pool = [103, 103, 238, 103, 4, 238, 103, 61, 103, 238, 103, 7, 103, 238, 103, 103, 61, 238, 103, 4];
  const champs = Array.from({ length: 50 }, (_, i) => pool[i % pool.length]);
  const QUEUE_CYCLE = [420, 420, 400, 450, 420, 440, 400, 420, 490, 420, 440, 400];
  const games = champs.map((championId, i) => {
    const duration = 1300 + Math.floor(r() * 900);
    const m = duration / 60;
    const win = r() < 0.58;
    const queueId = QUEUE_CYCLE[i % QUEUE_CYCLE.length];
    return {
      gameId: 7000000000 - i,
      gameCreation: Date.now() - (i + 1) * 3.5 * 3600 * 1000,
      gameDuration: i === 6 ? 210 : duration,
      queueId,
      gameMode: queueId === 450 ? 'ARAM' : 'CLASSIC',
      participants: [{
        championId,
        stats: {
          win, kills: Math.floor(r() * 12), deaths: 1 + Math.floor(r() * 8), assists: Math.floor(r() * 14),
          totalMinionsKilled: Math.floor(m * (5.2 + r() * 2.5)), neutralMinionsKilled: Math.floor(r() * 12),
          goldEarned: Math.floor(m * (340 + r() * 90)), visionScore: Math.floor(m * (0.5 + r() * 0.6)), champLevel: 13 + Math.floor(r() * 5),
          totalDamageDealtToChampions: Math.floor(m * 800 * (0.6 + r())),
          item0: 6655, item1: 3020, item2: win ? 4645 : 3165, item3: 3089, item4: r() < 0.5 ? 3157 : 0, item5: 0, item6: 3340,
        },
        timeline: { lane: 'MIDDLE', role: 'SOLO' },
      }],
    };
  });
  return { games: { games } };
}

// État modifiable du faux client (pages de runes, sorts, sets d'objets)
const lcuState = {
  perkPages: [
    { id: 1, name: 'Ma page perso', isEditable: true, isActive: false, current: false, primaryStyleId: 8200, subStyleId: 8000, selectedPerkIds: [] },
    { id: 2, name: 'Page 2', isEditable: true, isActive: true, current: true, primaryStyleId: 8100, subStyleId: 8300, selectedPerkIds: [] },
    { id: 50, name: 'Page Riot', isEditable: false, isActive: false, current: false },
  ],
  nextPageId: 100,
  maxEditablePages: 3,
  mySpells: { spell1Id: 14, spell2Id: 4 }, // Saut éclair sur F
  itemSets: { accountId: 1234, timestamp: 0, itemSets: [{ title: 'Mon set perso', associatedChampions: [], blocks: [] }] },
  calls: [],
};
const CHAMP_ALIASES = { 103: 'Ahri', 64: 'LeeSin', 86: 'Garen', 222: 'Jinx', 412: 'Thresh', 238: 'Zed', 121: 'Khazix', 516: 'Ornn', 81: 'Ezreal', 267: 'Nami', 4: 'TwistedFate', 61: 'Orianna', 7: 'Leblanc', 157: 'Yasuo', 777: 'Yone', 555: 'Pyke', 91: 'Talon' };
const CHAMP_NAMES = { 64: 'Lee Sin', 121: 'Kha\'Zix', 4: 'Twisted Fate', 7: 'LeBlanc' };
const CHAMP_ROLES = {
  103: ['mage', 'assassin'], 64: ['fighter', 'assassin'], 86: ['fighter', 'tank'], 222: ['marksman'], 412: ['support', 'tank'], 238: ['assassin'],
  121: ['assassin'], 516: ['tank'], 81: ['marksman', 'mage'], 267: ['support', 'mage'], 4: ['mage'], 61: ['mage'], 7: ['assassin', 'mage'],
  157: ['fighter', 'assassin'], 777: ['assassin', 'fighter'], 555: ['support', 'assassin'], 91: ['assassin'],
};

function lcuWrite(method, path, body) {
  lcuState.calls.push({ method, path, body });
  if (path === '/lol-perks/v1/pages' && method === 'POST') {
    if (lcuState.perkPages.filter((p) => p.isEditable).length >= lcuState.maxEditablePages) return [400, { message: 'Max pages reached' }];
    lcuState.perkPages.forEach((p) => { p.current = false; });
    const page = { ...body, id: lcuState.nextPageId++, isEditable: true, current: true };
    lcuState.perkPages.push(page);
    return [200, page];
  }
  let m = path.match(/^\/lol-perks\/v1\/pages\/(\d+)$/);
  if (m && method === 'DELETE') { lcuState.perkPages = lcuState.perkPages.filter((p) => p.id !== Number(m[1])); return [204, null]; }
  if (m && method === 'PUT') {
    const page = lcuState.perkPages.find((p) => p.id === Number(m[1]));
    if (!page) return [404, null];
    Object.assign(page, body, { id: page.id });
    return [200, page];
  }
  if (path === '/lol-champ-select/v1/session/my-selection' && method === 'PATCH') { Object.assign(lcuState.mySpells, body); return [204, null]; }
  if (/^\/lol-champ-select\/v1\/session\/actions\/1$/.test(path) && method === 'PATCH') { lcuState.banHover = body.championId; return [204, null]; }
  if (/^\/lol-champ-select\/v1\/session\/actions\/2$/.test(path) && method === 'PATCH') { lcuState.pickHover = body.championId; return [204, null]; }
  m = path.match(/^\/lol-item-sets\/v1\/item-sets\/(\d+)\/sets$/);
  if (m && method === 'PUT') { lcuState.itemSets = body; return [201, body]; }
  return [404, null];
}

function champSelectSession(elapsed) {
  const step = Math.floor(elapsed / 2); // un pick toutes les 2 s
  const posOf = { TOP: 'top', JUNGLE: 'jungle', MIDDLE: 'middle', BOTTOM: 'bottom', UTILITY: 'utility' };
  const team = (side) => ROSTER.map((p, i) => ({ p, i })).filter(({ p }) => p[0] === side).map(({ p, i }, k) => ({
    cellId: side === 'ORDER' ? k : k + 5,
    assignedPosition: side === 'ORDER' ? posOf[p[4]] : '', // Riot masque les postes adverses en classée
    // Le joueur (toi) choisit en dernier, pour laisser voir les champions conseillés
    championId: (side === 'ORDER' && i === ME ? step > 6 : step > k + (side === 'ORDER' ? 0 : 1)) ? CHAMP_IDS[p[3]] : 0,
    championPickIntent: CHAMP_IDS[p[3]],
    puuid: side === 'ORDER' ? puuid(i) : '',
    ...(side === 'ORDER' && i === ME ? lcuState.mySpells : {}),
  }));
  return {
    localPlayerCellId: 0,
    actions: [
      [{ id: 1, actorCellId: 0, type: 'ban', championId: lcuState.banHover || 0, completed: step > 3, isInProgress: step <= 3 }],
      [{ id: 2, actorCellId: 0, type: 'pick', championId: 0, completed: step > 6, isInProgress: step > 3 && step <= 6 }],
    ],
    myTeam: team('ORDER'),
    theirTeam: team('CHAOS'),
    bans: { myTeamBans: [157, 777], theirTeamBans: [555, 91] },
    timer: { phase: 'BAN_PICK', adjustedTimeLeftInPhase: Math.max(0, (CHAMPSELECT - elapsed) * 1000) },
  };
}

// Détail complet d'une partie de l'historique (10 joueurs)
function gameDetails(gameId) {
  const hist = matchHistory().games.games;
  const g = hist.find((x) => String(x.gameId) === String(gameId));
  if (!g) return undefined;
  const r = rng(Number(gameId) % 1000);
  const m = g.gameDuration / 60;
  const lanes = [['MIDDLE', 'SOLO'], ['JUNGLE', 'NONE'], ['TOP', 'SOLO'], ['BOTTOM', 'CARRY'], ['BOTTOM', 'SUPPORT']];
  const participants = ROSTER.map((p, i) => {
    const id = i + 1;
    // Comme en vrai, le « lane » de Riot est parfois faux : 1 partie sur 3, ton mid y est noté « JUNGLE »
    if (i === 0) return { participantId: 1, teamId: 100, championId: g.participants[0].championId, spell1Id: 4, spell2Id: 14, stats: g.participants[0].stats, timeline: Number(gameId) % 3 === 0 ? { lane: 'JUNGLE', role: 'NONE' } : { lane: 'MIDDLE', role: 'SOLO' } };
    const support = i % 5 === 4;
    return {
      participantId: id, teamId: i < 5 ? 100 : 200, championId: CHAMP_IDS[p[3]],
      timeline: { lane: lanes[i % 5][0], role: lanes[i % 5][1] },
      spell1Id: 4, spell2Id: i % 5 === 1 ? 11 : (support ? 3 : 7),
      stats: {
        win: (i < 5) === g.participants[0].stats.win, kills: 2 + Math.floor(r() * 8), deaths: 1 + Math.floor(r() * 7), assists: Math.floor(r() * 12),
        totalMinionsKilled: Math.floor(m * (support ? 1 : 6 + r())), neutralMinionsKilled: i % 5 === 1 ? Math.floor(m * 5) : 0,
        goldEarned: Math.floor(m * (330 + r() * 100)), totalDamageDealtToChampions: Math.floor(m * 700 * (0.5 + r())), visionScore: Math.floor(m * (support ? 2 : 0.7)),
        champLevel: 12 + Math.floor(r() * 6), item0: 3020, item1: 6655, item2: support ? 3877 : 0,
      },
    };
  });
  return {
    gameId: g.gameId, gameCreation: g.gameCreation, gameDuration: g.gameDuration, queueId: g.queueId, gameMode: g.gameMode,
    participantIdentities: ROSTER.map((p, i) => ({ participantId: i + 1, player: { puuid: puuid(i), gameName: p[1], tagLine: p[2] } })),
    participants,
    teams: [100, 200].map((teamId) => ({ teamId, win: (teamId === 100) === g.participants[0].stats.win ? 'Win' : 'Fail', dragonKills: teamId === 100 ? 2 : 3, baronKills: teamId === 100 ? 1 : 0, riftHeraldKills: 1, towerKills: teamId === 100 ? 6 : 4, inhibitorKills: 1 })),
  };
}

// Position sur la carte : chacun dans sa lane (jungle : d'un camp à l'autre)
function lanePosition(pid, k) {
  const slot = (pid - 1) % 5; // 0 mid, 1 jungle, 2 top, 3 adc, 4 support
  const red = pid > 5;
  const j = (k * 37) % 400;
  const spot = [[6600 + j, 6900 + j], k % 2 ? [3800, 6500] : [7000, 10500], [1400, 9500 + j], [9800 + j, 1300], [9500 + j, 1600]][slot];
  return red && slot === 1 ? { x: 14800 - spot[0], y: 14800 - spot[1] } : { x: spot[0], y: spot[1] };
}

function gameTimeline(gameId) {
  const d = gameDetails(gameId);
  if (!d) return undefined;
  const minutes = Math.floor(d.gameDuration / 60);
  const frames = [];
  for (let k = 0; k <= minutes; k++) {
    const participantFrames = {};
    for (const p of d.participants) {
      const share = k / minutes;
      participantFrames[p.participantId] = {
        participantId: p.participantId, level: Math.min(18, 1 + Math.floor(k / 1.8)), xp: k * 520,
        totalGold: 500 + Math.floor(p.stats.goldEarned * share), minionsKilled: Math.floor(p.stats.totalMinionsKilled * share * (p.participantId === 1 ? 0.92 : 1)),
        jungleMinionsKilled: Math.floor((p.stats.neutralMinionsKilled || 0) * share), position: lanePosition(p.participantId, k),
        currentGold: (k * 173 + p.participantId * 61) % 1500,
      };
    }
    const events = [];
    if (k === 7) events.push({ type: 'CHAMPION_KILL', timestamp: 7 * 60000 + 12000, killerId: 6, victimId: 1, assistingParticipantIds: [7], position: { x: 9800, y: 9900 } });
    if (k === 9) events.push({ type: 'CHAMPION_KILL', timestamp: 9 * 60000 + 40000, killerId: 1, victimId: 6, assistingParticipantIds: [2], position: { x: 6500, y: 6800 } });
    if (k === 12) events.push({ type: 'ELITE_MONSTER_KILL', timestamp: 12 * 60000, killerId: 7, monsterType: 'DRAGON' });
    if (k === 16) events.push({ type: 'CHAMPION_KILL', timestamp: 16 * 60000 + 5000, killerId: 8, victimId: 1, assistingParticipantIds: [6, 7, 9], position: { x: 11000, y: 9000 } });
    if (k === 20) events.push({ type: 'BUILDING_KILL', timestamp: 20 * 60000, killerId: 3, teamId: 200, buildingType: 'TOWER_BUILDING' });
    if (k % 3 === 0) events.push({ type: 'WARD_PLACED', timestamp: k * 60000 + 3000, creatorId: 1, wardType: 'YELLOW_TRINKET' });
    if (k === 0 || k % 6 === 4) for (const p of d.participants) events.push({ type: 'ITEM_PURCHASED', timestamp: k * 60000 + 20000, participantId: p.participantId, itemId: 1055 });
    frames.push({ timestamp: k * 60000, participantFrames, events });
  }
  return { frames };
}

function lcuRoute(path, elapsed) {
  const me = ROSTER[ME];
  if (path === '/lol-gameflow/v1/gameflow-phase') return phaseAt(elapsed);
  if (path === '/lol-summoner/v1/current-summoner') return { gameName: me[1], tagLine: me[2], summonerLevel: 287, profileIconId: 4655, puuid: puuid(ME), summonerId: 98765, accountId: 1234 };
  if (path === '/lol-patch/v1/game-version') return '16.23.712.4321';
  if (path === '/riotclient/region-locale') return { region: 'EUW', locale: 'fr_FR', webRegion: 'euw' };
  if (path === '/lol-game-data/assets/v1/champion-summary.json') {
    const real = Object.entries(CHAMP_ALIASES).map(([id, alias]) => ({ id: Number(id), alias, name: CHAMP_NAMES[id] || alias, roles: CHAMP_ROLES[id] || [] }));
    // Comme le vrai client : variantes des modes spéciaux avec le même nom
    const variants = real.slice(0, 5).map((c) => ({ ...c, id: 60000 + c.id, alias: `Jade_${c.alias}` }));
    return [{ id: -1, alias: 'None', name: 'Aucun' }, ...real, ...variants];
  }
  if (path === '/lol-perks/v1/pages') return lcuState.perkPages;
  if (path === '/lol-perks/v1/currentpage') return lcuState.perkPages.find((p) => p.current) || null;
  if (/^\/lol-item-sets\/v1\/item-sets\/\d+\/sets$/.test(path)) return lcuState.itemSets;
  if (path === '/lol-ranked/v1/current-ranked-stats') return rankedStats(ME);
  if (path.startsWith('/lol-match-history/v1/products/lol/current-summoner/matches')) return matchHistory();
  if (path === '/lol-champ-select/v1/session') return phaseAt(elapsed) === 'ChampSelect' || lcuState.forceChampSelect ? champSelectSession(elapsed) : undefined;
  if (path === '/lol-gameflow/v1/session') {
    const toTeam = (side) => ROSTER.map((p, i) => ({ p, i })).filter(({ p }) => p[0] === side)
      .map(({ p, i }) => ({ puuid: puuid(i), championId: CHAMP_IDS[p[3]], selectedPosition: p[4] }));
    return { phase: phaseAt(elapsed), gameData: { gameId: 6999999999, queue: { id: 420 }, teamOne: toTeam('ORDER'), teamTwo: toTeam('CHAOS') } };
  }
  let g = path.match(/^\/lol-match-history\/v1\/games\/(\d+)/);
  if (g) return gameDetails(g[1]);
  g = path.match(/^\/lol-match-history\/v1\/game-timelines\/(\d+)/);
  if (g) return gameTimeline(g[1]);
  let m = path.match(/^\/lol-summoner\/v2\/summoners\/puuid\/mock-puuid-(\d+)/);
  if (m) { const p = ROSTER[Number(m[1])]; return p && { gameName: p[1], tagLine: p[2], summonerLevel: 100 + Number(m[1]) * 17 }; }
  m = path.match(/^\/lol-ranked\/v1\/ranked-stats\/mock-puuid-(\d+)/);
  if (m) return rankedStats(Number(m[1]));
  return undefined;
}

const gameSettings = { General: { WindowMode: Number(process.env.WINDOW_MODE || 0), Width: 1920, Height: 1080 } };

const lcuServer = http.createServer((req, res) => {
  const elapsed = (Date.now() - started) / 1000;
  if (req.url === '/lol-game-settings/v1/game-settings') {
    if (req.method === 'PATCH') {
      let raw = '';
      req.on('data', (c) => { raw += c; });
      req.on('end', () => {
        const patch = JSON.parse(raw || '{}');
        for (const [sec, vals] of Object.entries(patch)) gameSettings[sec] = { ...(gameSettings[sec] || {}), ...vals };
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(gameSettings));
      });
      return;
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify(gameSettings));
  }
  if (req.method !== 'GET') {
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      const [status, out] = lcuWrite(req.method, req.url, raw ? JSON.parse(raw) : null);
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(out == null ? '' : JSON.stringify(out));
    });
    return;
  }
  const body = lcuRoute(req.url, elapsed);
  if (body === undefined) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
});

// ---------- Faux serveur OP.GG (rejoue de vraies réponses enregistrées) ----------
const fs = require('fs');
const pathMod = require('path');
const fixture = (f) => fs.readFileSync(pathMod.join(__dirname, 'fixtures', f), 'utf8');
const opggCalls = [];
const opggServer = http.createServer((req, res) => {
  let raw = '';
  req.on('data', (c) => { raw += c; });
  req.on('end', () => {
    const msg = raw ? JSON.parse(raw) : {};
    const reply = (result) => { res.writeHead(200, { 'Content-Type': 'application/json', 'mcp-session-id': 'demo-session' }); res.end(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result })); };
    if (msg.method === 'initialize') return reply({ protocolVersion: '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'OP.GG MCP (démo)', version: '1.0.0' } });
    if (!('id' in msg)) { res.writeHead(202); return res.end(); }
    if (msg.method === 'tools/call') {
      const { name, arguments: args } = msg.params;
      opggCalls.push({ name, args });
      const files = {
        lol_get_champion_analysis: 'opgg-analysis-ahri-mid.txt', lol_get_lane_matchup_guide: 'opgg-matchup-ahri-zed-mid.json', lol_list_lane_meta_champions: 'opgg-meta-mid.txt',
        lol_get_summoner_profile: 'opgg-profile-demo.txt', lol_get_champion_synergies: 'opgg-synergies-jinx-adc.txt',
      };
      if (!files[name]) return reply({ isError: true, content: [{ type: 'text', text: 'outil inconnu' }] });
      return reply({ content: [{ type: 'text', text: fixture(files[name]) }] });
    }
    return reply({});
  });
});

// ---------- Faux jeu (Live Client Data API) ----------
const stripTrue = (g) => { for (const p of g.allPlayers) delete p.trueCs; return g; };
const server = http.createServer((req, res) => {
  const elapsed = (Date.now() - started) / 1000;
  if (elapsed < CHAMPSELECT) return req.socket.destroy(); // pas encore de jeu lancé
  if (elapsed < CHAMPSELECT + LOADING) { res.writeHead(404); return res.end(); }
  const t = START_AT + (elapsed - CHAMPSELECT - LOADING) * SPEED;
  if (END_AT && t >= END_AT) return req.socket.destroy(); // partie terminée
  if (req.url.startsWith('/liveclientdata/activeplayer')) {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify(buildGame(t).activePlayer));
  }
  if (req.url.startsWith('/liveclientdata/allgamedata')) {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify(stripTrue(buildGame(t))));
  }
  res.writeHead(404); res.end();
});

if (require.main === module) {
  server.listen(PORT, '127.0.0.1', () => console.log(`Partie simulée sur http://127.0.0.1:${PORT} (x${SPEED})`));
  lcuServer.listen(LCU_PORT, '127.0.0.1', () => console.log(`Client League simulé sur http://127.0.0.1:${LCU_PORT}`));
  opggServer.listen(2996, '127.0.0.1', () => console.log('OP.GG simulé sur http://127.0.0.1:2996/mcp'));
}
module.exports = { server, lcuServer, opggServer, opggCalls, lcuState, gameDetails, gameTimeline, gameSettings, buildGame, lcuRoute, matchHistory };
