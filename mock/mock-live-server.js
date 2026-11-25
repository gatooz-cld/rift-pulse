// Serveur qui imite la Live Client Data API de Riot pour tester sans le jeu.
// Usage : npm run mock   (puis, dans un autre terminal : npm run start:mock)
// Options : PORT=2999  SPEED=10 (secondes de jeu par seconde réelle)  LOADING=3 (s de chargement)

const http = require('http');

const PORT = Number(process.env.PORT || 2999);
const SPEED = Number(process.env.SPEED || 10);
const LOADING = Number(process.env.LOADING || 3);
const START_AT = Number(process.env.START_AT || 0); // temps de jeu initial (s)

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
  if (t > 1250) events.push({ EventID: id++, EventName: 'BaronKill', EventTime: 1250, Stolen: 'False', KillerName: 'JungleDiff' });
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
      scores: { ...scores[i], creepScore: Math.floor(Math.max(0, t - 90) / 60 * csRate), wardScore: Math.round(m * (pos === 'UTILITY' ? 2.2 : 0.7)) },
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
      currentGold: Math.floor((t * 7) % 1600),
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

const server = http.createServer((req, res) => {
  const elapsed = (Date.now() - started) / 1000;
  if (elapsed < LOADING) { res.writeHead(404); return res.end(); }
  const t = START_AT + (elapsed - LOADING) * SPEED;
  if (req.url.startsWith('/liveclientdata/allgamedata')) {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify(buildGame(t)));
  }
  res.writeHead(404); res.end();
});

if (require.main === module) {
  server.listen(PORT, '127.0.0.1', () => console.log(`Partie simulée sur http://127.0.0.1:${PORT} (x${SPEED})`));
}
module.exports = { server, buildGame };
