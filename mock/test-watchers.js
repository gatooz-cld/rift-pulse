// Tests rapides, sans Electron : parsing des identifiants LCU et cycle de vie d'une partie.
const assert = require('assert');
const http = require('http');
const { parseCommandLine, parseLockfile } = require('../src/main/clientWatcher');
const { LiveGameWatcher } = require('../src/main/liveGame');
const { buildGame, lcuServer } = require('./mock-live-server');
const Objectives = require('../src/shared/objectives');
const Benchmarks = require('../src/shared/benchmarks');
const { LcuData } = require('../src/main/lcuData');
const { ClientWatcher } = require('../src/main/clientWatcher');

(async () => {
  // 1. Ligne de commande Windows typique de LeagueClientUx.exe
  const cmd = '"C:/Riot Games/League of Legends/LeagueClientUx.exe" "--riotclient-auth-token=abc" '
    + '"--riotclient-app-port=55001" "--remoting-auth-token=Xy_Z-123abc" "--app-port=61234" '
    + '"--install-directory=C:\\Riot Games\\League of Legends" "--app-pid=4242"';
  const c = parseCommandLine(cmd);
  assert.deepStrictEqual(c, { port: 61234, token: 'Xy_Z-123abc', installDir: 'C:\\Riot Games\\League of Legends', pid: 4242 });
  assert.strictEqual(parseCommandLine('notepad.exe'), null);
  console.log('✓ parseCommandLine');

  // 2. Lockfile
  assert.deepStrictEqual(parseLockfile('LeagueClient:4242:61234:s3cr3t:https'), { pid: 4242, port: 61234, token: 's3cr3t', protocol: 'https' });
  console.log('✓ parseLockfile');

  // 3. Cycle : pas de partie -> chargement -> en partie -> fin
  let mode = 'down';
  const server = http.createServer((req, res) => {
    if (mode === 'loading') { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(buildGame(600)));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  server.close(); // port libre => "connexion refusée"

  const w = new LiveGameWatcher({ baseUrl: `http://127.0.0.1:${port}`, idleInterval: 50, gameInterval: 50 });
  const statuses = [];
  let lastData = null;
  w.on('status', ({ status }) => statuses.push(status));
  w.on('data', (d) => { lastData = d; });
  w.start();
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  await wait(200);
  mode = 'loading';
  await new Promise((r) => server.listen(port, '127.0.0.1', r));
  await wait(200);
  mode = 'ingame';
  await wait(200);
  server.close();
  server.closeAllConnections();
  await wait(300);
  w.stop();

  assert.deepStrictEqual(statuses, ['loading', 'ingame', 'none']);
  assert.ok(lastData && lastData.allPlayers.length === 10);
  console.log('✓ LiveGameWatcher none → loading → ingame → none');

  // 4. Timers des objectifs
  const at = (t) => Objectives.computeObjectives(buildGame(t), 'ORDER');
  const get = (list, k) => list.find((o) => o.key === k);
  let o = at(120);
  assert.strictEqual(get(o, 'dragon').state, 'upcoming');
  assert.strictEqual(Math.round(get(o, 'dragon').remaining), 180);
  assert.ok(get(o, 'grubs') && !get(o, 'herald'));
  o = at(400); // dragon tué à 5:30 par l'équipe bleue -> respawn à 10:30
  assert.deepStrictEqual(get(o, 'dragon').counts, { ally: 1, enemy: 0 });
  assert.strictEqual(get(o, 'dragon').spawnAt, 330 + 300);
  o = at(1000);
  assert.strictEqual(get(o, 'herald').state, 'taken');
  assert.strictEqual(get(o, 'herald').takenBy, 'ally');
  assert.ok(!get(o, 'grubs'));
  o = at(1600);
  assert.strictEqual(get(o, 'baron').spawnAt, 1560 + 360);
  assert.strictEqual(get(o, 'baron').buffSide, 'ally');
  assert.strictEqual(get(o, 'atakhan').takenBy, 'enemy');
  // Âme du dragon -> ancestral
  const soulGame = buildGame(2000);
  soulGame.events.Events = [300, 700, 1100, 1500].map((t, i) => ({ EventID: 100 + i, EventName: 'DragonKill', EventTime: t, DragonType: 'Fire', KillerName: 'JungleDiff' }));
  const dr = get(Objectives.computeObjectives(soulGame, 'ORDER'), 'dragon');
  assert.strictEqual(dr.soul, 'ally');
  assert.strictEqual(dr.label, 'Dragon ancestral');
  assert.strictEqual(dr.spawnAt, 1500 + 360);
  assert.strictEqual(Objectives.findJungler(buildGame(100).allPlayers, 'CHAOS').championName, "Kha'Zix");
  const camps = Objectives.computeCamps({ enemyBlue: { diedAt: 400 } }, 500);
  assert.strictEqual(camps.find((c) => c.id === 'enemyBlue').remaining, 200);
  assert.strictEqual(camps.find((c) => c.id === 'enemyRed').running, false);
  console.log('✓ Objectifs (dragon, âme, larves, Héraut, Atakhan, Baron) et camps de jungle');

  // 5. Niveaux de référence
  const plat = Benchmarks.getRates('PLATINUM', { role: 'MIDDLE' });
  assert.strictEqual(plat.label, 'Platine');
  assert.ok(Math.abs(plat.rates.cs - 6.3 * 1.05) < 1e-9);
  assert.strictEqual(Benchmarks.getRates('AUTO', { ownTier: 'DIAMOND' }).tier, 'DIAMOND');
  assert.strictEqual(Benchmarks.getRates('AUTO', {}).tier, 'GOLD');
  const mine = { games: 5, cs: 7, gold: 400, kills: 0.3, vision: 1 };
  assert.strictEqual(Benchmarks.getRates('MINE', { mine }).rates, mine);
  const cmp = Benchmarks.compare({ cs: 70, gold: 4000, kills: 3, vision: 10 }, mine, 10);
  assert.strictEqual(cmp[0].expected, 70);
  assert.strictEqual(cmp[0].ratio, 1);
  assert.strictEqual(Benchmarks.choices().length, 12);
  console.log('✓ Niveaux de référence (rang, poste, ma moyenne)');

  // 6. Client League simulé : historique, sélection, rangs des joueurs
  await new Promise((r) => lcuServer.listen(0, '127.0.0.1', r));
  const watcher = new ClientWatcher({ mockUrl: `http://127.0.0.1:${lcuServer.address().port}`, interval: 50 });
  await new Promise((resolve) => { watcher.once('connected', resolve); watcher.start(); });
  assert.strictEqual(watcher.summoner.gameName, 'Faker Fan');
  assert.strictEqual(watcher.ranked.solo.tier, 'PLATINUM');
  const lcu = new LcuData(watcher);
  const hist = await lcu.history(50);
  assert.strictEqual(hist.length, 50);
  assert.ok(hist[0].createdAt > hist[1].createdAt);
  const rates = Benchmarks.historyRates(hist);
  assert.ok(rates.games > 0 && rates.games <= 20 && rates.cs > 4 && rates.cs < 9, JSON.stringify(rates));
  const Common = require('../src/shared/common');
  const n = (k) => Common.groupGames(hist, k).length;
  assert.strictEqual(n('all'), 50);
  assert.strictEqual(n('ranked'), n('solo') + n('flex'));
  assert.strictEqual(n('solo') + n('flex') + n('draft') + n('other'), 50);
  assert.ok(n('solo') > 0 && n('flex') > 0 && n('draft') > 0 && n('other') > 0);
  console.log(`✓ Catégories de l'historique (solo ${n('solo')}, flex ${n('flex')}, draft ${n('draft')}, autres ${n('other')})`);
  const players = await lcu.loadGamePlayers(buildGame(600));
  assert.strictEqual(players['smite steal#euw'].solo.tier, 'DIAMOND');
  assert.strictEqual(players['champ:267'].solo.tier, 'PLATINUM');
  assert.strictEqual(players['arrow#euw'].solo, null); // non classé
  // Mode d'affichage : Plein écran -> Fenêtré sans bordure via l'API du client
  const { DisplayMode, patchGameCfg, readCfgMode } = require('../src/main/displayMode');
  const disp = new DisplayMode(watcher);
  assert.strictEqual(await disp.get(), 0);
  assert.strictEqual(await disp.set(2), true);
  assert.strictEqual(await disp.get(), 2);
  const cfg = patchGameCfg('[General]\r\nWindowMode=0\r\n[HUD]\r\nWindowMode=9\r\n', 2);
  assert.strictEqual(readCfgMode(cfg), 2);
  assert.ok(cfg.includes('[HUD]\r\nWindowMode=9'));
  assert.strictEqual(readCfgMode(patchGameCfg('[HUD]\nX=1', 2)), 2);
  console.log('✓ Mode d\'affichage du jeu (API client + game.cfg)');
  watcher.stop();
  lcuServer.close();
  console.log('✓ Client simulé : profil, historique, rangs des 10 joueurs');

  console.log('Tous les tests passent.');
})().catch((e) => { console.error(e); process.exit(1); });
