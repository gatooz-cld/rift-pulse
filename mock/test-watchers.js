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

// Garde-fou : un test bloqué ne doit jamais coincer la compilation
setTimeout(() => { console.error('✗ Tests bloqués depuis 120 s'); process.exit(1); }, 120000).unref();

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
  // Coach IA : données envoyées + appel streaming (faux serveur Anthropic)
  const mock = require('./mock-live-server');
  const { buildGamePayload, buildTrendsPayload } = require('../src/main/coachData');
  const ctx = { puuid: watcher.summoner.puuid, ownTier: 'PLATINUM', rankLabel: 'Platine II (54 LP)', mine: rates };
  const { payload, title } = await buildGamePayload(lcu, hist[0].gameId, ctx);
  assert.strictEqual(payload.joueur.poste, 'Mid');
  assert.strictEqual(payload.adversaire_direct.champion !== undefined, true);
  assert.ok(payload.chronologie['10min'].ecart_cs_vs_adversaire !== undefined, 'écart CS à 10 min');
  assert.strictEqual(payload.morts.length, 2);
  assert.strictEqual(payload.morts[1].ennemis_impliques, 4);
  assert.strictEqual(payload.morts[1].endroit, 'moitié ennemie de la carte');
  assert.ok(title.includes('—'));
  const trends = await buildTrendsPayload(hist, 'solo', ctx);
  assert.strictEqual(trends.payload.parties.length, 20);
  assert.ok(trends.payload.parties.every((g) => g.file === 'Classée Solo/Duo'));

  await new Promise((r) => mock.anthropicServer.listen(0, '127.0.0.1', r));
  const os = require('os'); const fsx = require('fs'); const pathx = require('path');
  const tmp = fsx.mkdtempSync(pathx.join(os.tmpdir(), 'rp-coach-'));
  const { Coach } = require('../src/main/coach');
  const coach = new Coach({ dir: tmp, safeStorage: { isEncryptionAvailable: () => false }, baseURL: `http://127.0.0.1:${mock.anthropicServer.address().port}` });
  await assert.rejects(coach.setKey('sk-ant-mauvaise'), /refusée/);
  await coach.setKey('sk-ant-demo');
  const waitDone = (id) => new Promise((resolve, reject) => {
    const on = (ev) => { if (ev.id !== id) return; if (ev.type === 'done') { coach.off('event', on); resolve(ev); } if (ev.type === 'error') { coach.off('event', on); reject(new Error(ev.message)); } };
    coach.on('event', on);
  });
  const deltas = [];
  coach.on('event', (ev) => { if (ev.type === 'delta') deltas.push(ev.text); });
  const convId = coach.start({ title, payload, intro: 'Analyse ma partie' });
  const done = await waitDone(convId);
  assert.ok(deltas.length > 5, 'réponse reçue en streaming');
  assert.ok(done.text.includes('## En bref'));
  const req0 = mock.anthropicRequests[0];
  assert.strictEqual(req0.body.model, 'claude-opus-5-5');
  assert.strictEqual(req0.body.stream, true);
  assert.strictEqual(req0.body.fallbacks, 'default');
  assert.ok(String(req0.headers['anthropic-beta']).includes('server-side-fallback-2026-07-01'));
  assert.deepStrictEqual(req0.body.output_config, { effort: 'medium' });
  assert.ok(req0.body.messages[0].content.includes('"ecart_cs_vs_adversaire"'));
  coach.ask(convId, 'Pourquoi ma mort à 16:05 ?');
  await waitDone(convId);
  assert.strictEqual(mock.anthropicRequests[1].body.messages.length, 3);
  const view = coach.view(convId);
  assert.strictEqual(view.turns.length, 4);
  assert.ok(coach.list().length === 1 && coach.list()[0].cost > 0);
  mock.anthropicServer.close();
  console.log(`✓ Coach IA : résumé de partie (chronologie, morts, adversaire), tendances, streaming, suivi (coût ${coach.list()[0].cost.toFixed(4)} $)`);

  watcher.stop();
  lcuServer.close();
  console.log('✓ Client simulé : profil, historique, rangs des 10 joueurs');

  // CS en temps réel : écart avec la vraie valeur sur 15 min simulées
  const { CsEstimator, minionsForGold } = require('../src/main/csEstimator');
  assert.strictEqual(minionsForGold(21), 1); assert.strictEqual(minionsForGold(35), 2); assert.strictEqual(minionsForGold(75), 1); assert.strictEqual(minionsForGold(300), 0); assert.strictEqual(minionsForGold(1), 0);
  const est = new CsEstimator();
  let maxErr = 0; let maxOfficialErr = 0;
  for (let ms = 0; ms < 15 * 60 * 1000; ms += 250) {
    const t = ms / 1000; const gm = buildGame(t); const me0 = gm.allPlayers[0];
    if (ms % 1000 === 0) est.onOfficial(me0.scores.creepScore);
    est.onGold(gm.activePlayer.currentGold, t);
    maxErr = Math.max(maxErr, Math.abs(est.value - me0.trueCs));
    maxOfficialErr = Math.max(maxOfficialErr, Math.abs(me0.scores.creepScore - me0.trueCs));
  }
  assert.ok(maxErr <= 2, `erreur max ${maxErr}`);
  console.log(`✓ CS temps réel : erreur max ${maxErr} CS (contre ${maxOfficialErr} avec le chiffre officiel)`);

  // Comparaison avec la partie
  const gd = buildGame(900);
  const cmpGame = Benchmarks.gameComparison(gd.allPlayers, gd.allPlayers[0], () => 1000);
  assert.strictEqual(cmpGame.opponent.championName, 'Zed');
  assert.ok(cmpGame.avg.cs > 0 && cmpGame.avg.kills >= 0);
  console.log('✓ Comparaison avec la moyenne de la partie et l\'adversaire direct');

  console.log('Tous les tests passent.');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
