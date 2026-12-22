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
  assert.strictEqual(get(o, 'atakhan'), undefined, 'Atakhan masqué par défaut');
  const forced = Objectives.effectiveRules({ objectiveModes: { atakhan: 'on' } });
  assert.strictEqual(get(Objectives.computeObjectives(buildGame(1600), 'ORDER', forced), 'atakhan').takenBy, 'enemy');
  // Apprentissage par saison
  const learned = (stats) => Objectives.effectiveRules({ currentPatch: '16', objectiveStats: { 16: stats } });
  assert.strictEqual(learned({ grubs: { games: 2, kills: 0 } }).grubs.enabled, true);
  assert.strictEqual(learned({ grubs: { games: 3, kills: 0 } }).grubs.enabled, false, 'larves jamais vues en 3 parties -> masquées');
  assert.strictEqual(learned({ atakhan: { games: 1, kills: 1 } }).atakhan.enabled, true, 'Atakhan revu -> réaffiché');
  assert.strictEqual(learned({ baron: { games: 9, kills: 0 } }).baron.enabled, true, 'le Baron reste affiché');
  assert.strictEqual(Objectives.effectiveRules({ objectiveFirst: { baron: 1500 } }).baron.first, 1500);
  const seen = Objectives.observeGame(buildGame(1700), Objectives.effectiveRules({}));
  assert.deepStrictEqual([seen.dragon.killed, seen.herald.killed, seen.atakhan.killed, seen.baron.killed], [true, true, true, true]);
  assert.strictEqual(Objectives.observeGame(buildGame(400), Objectives.effectiveRules({})).herald, undefined, 'partie trop courte pour juger le Héraut');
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
  // Analyse Claude : données de la partie puis export en fichier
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

  const os = require('os'); const fsx = require('fs'); const pathx = require('path');
  const tmp = fsx.mkdtempSync(pathx.join(os.tmpdir(), 'rp-export-'));
  const { CoachExport } = require('../src/main/coachExport');
  const exp = new CoachExport(pathx.join(tmp, 'Analyses'));
  const saved = exp.save({ title, payload, kind: 'partie' });
  assert.ok(saved.name.endsWith('.md') && saved.name.includes('_partie_'));
  const md = fsx.readFileSync(saved.file, 'utf8');
  assert.ok(md.includes('## Instructions pour Claude'));
  assert.ok(md.includes('## Chronologie (moi vs adversaire direct)'));
  assert.ok(md.includes('## Mes morts (2)'));
  assert.ok(/4 ennemi\(s\) contre \d+ allié\(s\) proche\(s\) · moitié ennemie de la carte/.test(md), 'contexte de la mort');
  // Le bloc JSON est complet et relisible
  const json = JSON.parse(md.split('```json\n')[1].split('\n```')[0]);
  assert.deepStrictEqual(json, JSON.parse(JSON.stringify(payload)));
  const savedT = exp.save({ title: trends.title, payload: trends.payload, kind: 'tendances' });
  assert.ok(fsx.readFileSync(savedT.file, 'utf8').includes('## Parties (de la plus récente à la plus ancienne)'));
  assert.strictEqual(exp.list().length, 2);
  assert.throws(() => exp.read('../../etc/passwd'), /introuvable/);
  exp.remove(saved.name);
  assert.strictEqual(exp.list().length, 1);
  console.log(`✓ Export pour Claude : fichier Markdown autonome (instructions + résumé + données), ${Math.round(saved.size / 1024)} Ko`);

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

  // Builds OP.GG : décodage des vraies réponses enregistrées
  const fsy = require('fs');
  const opggMod = require('../src/main/opgg');
  const fx = (f) => fsy.readFileSync(require('path').join(__dirname, 'fixtures', f), 'utf8');
  const meta = opggMod.normalizeAnalysis(opggMod.parseRepr(fx('opgg-analysis-ahri-mid.txt')), { alias: 'Ahri', position: 'mid' });
  const metaCrlf = opggMod.normalizeAnalysis(opggMod.parseRepr(fx('opgg-analysis-ahri-mid.txt').replace(/\r?\n/g, '\r\n')), { alias: 'Ahri', position: 'mid' });
  assert.deepStrictEqual(metaCrlf.runePages, meta.runePages, 'fins de ligne Windows');
  assert.strictEqual(meta.runePages[0].perkIds.length, 9);
  assert.deepStrictEqual(meta.spells[0].ids, [4, 14]);
  assert.ok(meta.core.ids.length === 3 && meta.boots.ids.length === 1 && meta.skills.order.length === 15);
  const mu = opggMod.normalizeMatchup(JSON.parse(fx('opgg-matchup-ahri-zed-mid.json')), { alias: 'Ahri', position: 'mid', opponent: 'Zed' });
  assert.ok(mu.runePages.length >= 2 && mu.tip && mu.winRate > 0.3 && mu.winRate < 0.7);
  assert.ok(mu.situational.every((x) => !x.ids.every((id) => mu.core.ids.includes(id))), 'objets situationnels hors build principale');
  assert.strictEqual(opggMod.toOpggName('MonkeyKing'), 'MONKEY_KING');
  assert.strictEqual(opggMod.toOpggName('JarvanIV'), 'JARVAN_IV');
  console.log(`✓ OP.GG : méta (${meta.runePages[0].perkIds[0]}, ${meta.core.names.join(' > ')}) et match-up vs Zed (${(mu.winRate * 100).toFixed(1)} %)`);

  // Build appliquée dans le faux client : runes, sorts, set d'objets
  const mock2 = require('./mock-live-server');
  await new Promise((r) => mock2.opggServer.listen(0, '127.0.0.1', r));
  await new Promise((r) => mock2.lcuServer.listen(0, '127.0.0.1', r));
  const opggClient = new opggMod.OpggClient({ url: `http://127.0.0.1:${mock2.opggServer.address().port}/mcp` });
  const w2 = new ClientWatcher({ mockUrl: `http://127.0.0.1:${mock2.lcuServer.address().port}`, interval: 50 });
  await new Promise((resolve) => { w2.once('connected', resolve); w2.start(); });
  mock2.lcuState.forceChampSelect = true;
  const store = { autoApplyBuild: false };
  const fakeSettings = { get: () => store, set: (p) => Object.assign(store, p) };
  const { BuildAdvisor, skillPriority } = require('../src/main/builds');
  const adv = new BuildAdvisor({ watcher: w2, opgg: opggClient, settings: fakeSettings });
  const cs = {
    myTeam: [{ cellId: 0, isMe: true, position: 'MIDDLE', championId: 103, locked: true }, { cellId: 1, position: 'JUNGLE', championId: 64 }],
    theirTeam: [{ cellId: 5, position: '', championId: 86 }, { cellId: 6, position: '', championId: 238 }, { cellId: 7, position: '', championId: 412 }],
  };
  let st = await adv.update(cs);
  assert.strictEqual(st.status, 'ready');
  assert.strictEqual(st.input.opponentName, 'Zed', 'adversaire de lane deviné avec la méta');
  assert.ok(st.input.opponentGuessed);
  assert.strictEqual(st.build.source, 'matchup');
  st = await adv.apply();
  assert.deepStrictEqual(st.applied.errors, []);
  assert.deepStrictEqual(st.applied.done, ['runes', 'sorts', 'objets']);
  const ours = mock2.lcuState.perkPages.find((p) => p.name.startsWith('Rift Pulse'));
  assert.ok(ours && ours.current && ours.selectedPerkIds.length === 9 && ours.primaryStyleId === st.build.runePages[0].primaryStyleId);
  assert.deepStrictEqual(mock2.lcuState.mySpells, { spell1Id: 14, spell2Id: 4 }, 'Saut éclair reste sur F');
  assert.ok(mock2.lcuState.itemSets.itemSets[0].title.startsWith('Rift Pulse Ahri vs Zed'));
  assert.ok(mock2.lcuState.itemSets.itemSets.some((x) => x.title === 'Mon set perso'), 'les sets perso sont conservés');
  // Deuxième application : la page Rift Pulse est remplacée, pas dupliquée
  await adv.apply();
  assert.strictEqual(mock2.lcuState.perkPages.filter((p) => p.name.startsWith('Rift Pulse')).length, 1);
  // Choix manuel : pas d'adversaire -> build méta
  st = await adv.setOverride({ opponentId: 0 });
  assert.strictEqual(st.build.source, 'meta');
  assert.strictEqual(skillPriority(['Q', 'W', 'E', 'Q', 'Q', 'R', 'Q', 'W', 'Q', 'W', 'R', 'W', 'W', 'E', 'E']), 'Q > W > E');
  // ---------- Style de jeu, stockage, champions conseillés ----------
  const Playstyle = require('../src/shared/playstyle');
  const { PlayerStore } = require('../src/main/playerStore');
  const { gameDetailsSummary } = require('../src/main/gameStats');
  const { PoolAdvisor } = require('../src/main/poolAdvisor');
  const tmpStore = fsy.mkdtempSync(require('path').join(require('os').tmpdir(), 'rp-store-'));
  const pstore = new PlayerStore(tmpStore);
  const lcu2 = new LcuData(w2);
  const hist2 = await lcu2.history(50);
  pstore.setPlayer(w2.summoner.puuid);
  assert.strictEqual(pstore.mergeGames(hist2), 50);
  assert.strictEqual(pstore.mergeGames(hist2.slice(0, 10)), 0, 'pas de doublons');
  const det = await gameDetailsSummary(w2, hist2[0].gameId, w2.summoner.puuid);
  assert.strictEqual(det.position, 'MIDDLE');
  assert.ok(det.kp > 0 && det.kp <= 1 && det.damageShare > 0);
  assert.strictEqual(det.earlyDeaths, 1); // mort à 7:12 (la 2e est à 16:05)
  assert.strictEqual(det.soloKills, 0);
  assert.ok(det.csDiff10 !== null && det.goldDiff10 !== null);
  for (const g of pstore.missingDetails(Playstyle.SR_QUEUES, 40)) pstore.setDetails(g.gameId, await gameDetailsSummary(w2, g.gameId, w2.summoner.puuid));
  const reloaded = new PlayerStore(tmpStore);
  reloaded.setPlayer(w2.summoner.puuid); // la mémoire est rangée par compte
  assert.strictEqual(reloaded.games().length, 50, 'parties conservées sur disque');
  const champMap = await adv._championMap();
  const rolesMap = Object.fromEntries(Object.values(champMap).map((c) => [c.id, c.roles]));
  const prof = Playstyle.computeProfile(reloaded.games(), { details: reloaded.details(), roles: rolesMap, ownTier: 'PLATINUM' });
  assert.ok(prof.games >= 30, `parties de la Faille : ${prof.games}`);
  assert.strictEqual(prof.mainRole, 'MIDDLE');
  assert.ok(Playstyle.AXES.every((x) => prof.axes[x.key] === null || (prof.axes[x.key] >= 0 && prof.axes[x.key] <= 100)));
  assert.ok(prof.style.label && prof.style.summary);
  assert.strictEqual(prof.classes[0].cls, 'mage');
  assert.ok(prof.champions[0].championId === 103 && prof.champions[0].kp > 0);
  // Classement : un champion très joué et gagnant passe devant un inconnu ; l'exclusion marche
  const champsForScore = Object.fromEntries(Object.values(champMap).map((c) => [c.id, { name: c.name, roles: c.roles }]));
  const rec = Playstyle.recommendPool({ position: 'MIDDLE', profile: prof, champions: champsForScore, meta: [{ championId: 238, tier: 1, winRate: 0.51, roleRate: 0.9, games: 50000 }, { championId: 91, tier: 2, roleRate: 0.9, games: 50000 }, { championId: 103, tier: 1, winRate: 0.51, roleRate: 0.96, games: 90000 }, { championId: 4, tier: 1, winRate: 0.51, roleRate: 0.89, games: 60000 }, { championId: 61, tier: 3, winRate: 0.5, roleRate: 0.9, games: 40000 }], excluded: new Set([4]) });
  assert.ok(rec.every((c) => Number.isFinite(c.score)), 'taux de victoire méta manquant toléré');
  // Moyennes par poste : un support ne fait pas baisser les CS du mid
  const mk = (pos, cs, n) => [...Array(n)].map((_, i) => ({ gameId: `${pos}${i}`, createdAt: i, duration: 1800, queueId: 420, championId: 1, win: i % 2 === 0, kills: 3, deaths: 3, assists: 9, cs, gold: 10000, vision: pos === 'UTILITY' ? 60 : 20, position: pos }));
  const roleRows = Playstyle.perPositionStats([...mk('MIDDLE', 210, 6), ...mk('UTILITY', 30, 4)]);
  assert.deepStrictEqual(roleRows.map((r) => [r.position, r.games, Number(r.csPerMin.toFixed(1))]), [['MIDDLE', 6, 7], ['UTILITY', 4, 1]]);
  const supGold = Benchmarks.getRates('GOLD', { role: 'UTILITY' }).rates.cs;
  const midGold = Benchmarks.getRates('GOLD', { role: 'MIDDLE' }).rates.cs;
  assert.ok(supGold < 1.2 && midGold > 6, `repères Or : support ${supGold.toFixed(2)}, mid ${midGold.toFixed(2)}`);
  // Un champion hors poste n'est pas conseillé, même joué par toi (cas Aurelion Sol en jungle)
  const offRoleProfile = Playstyle.computeProfile(
    [...Array(8)].map((_, i) => ({ gameId: 9e9 + i, createdAt: i, duration: 1800, queueId: 420, championId: 136, win: true, kills: 5, deaths: 3, assists: 6, cs: 150, gold: 11000, vision: 20, position: 'JUNGLE' })),
    { roles: { 136: ['mage'] } },
  );
  const jgl = Playstyle.recommendPool({
    position: 'JUNGLE', profile: offRoleProfile,
    champions: { 136: { name: 'Aurelion Sol', roles: ['mage'] }, 64: { name: 'Lee Sin', roles: ['fighter'] }, 141: { name: 'Kayn', roles: ['fighter'] }, 238: { name: 'Zed', roles: ['assassin'] } },
    meta: [{ championId: 64, tier: 2, winRate: 0.49, roleRate: 0.95, games: 90000 }, { championId: 141, tier: 1, winRate: 0.51, roleRate: 0.97, games: 80000 }, { championId: 238, tier: 2, winRate: 0.5, roleRate: 0.22, games: 20000 }],
  });
  assert.deepStrictEqual(jgl.map((c) => c.name).sort(), ['Kayn', 'Lee Sin'], 'ni Aurelion Sol (hors méta jungle) ni Zed (22 % en jungle)');
  assert.ok(rec.length >= 3 && rec.every((c) => c.championId !== 4));
  assert.ok(rec.find((c) => c.championId === 103).score > 0.4);
  const withVs = Playstyle.recommendPool({ position: 'MIDDLE', profile: prof, champions: champsForScore, meta: [], vsOpponent: { 103: { winRate: 0.56, games: 3000 }, 238: { winRate: 0.42, games: 3000 } }, opponentName: 'Zed' });
  const ahriR = withVs.find((c) => c.championId === 103);
  assert.ok(ahriR.reasons.some((r) => r.text.includes('contre Zed')));
  // Conseiller en sélection (faux client + faux OP.GG)
  const pool = new PoolAdvisor({ watcher: w2, opgg: opggClient, builds: adv, getProfile: () => prof });
  adv.override.opponentId = null;
  const psel = await pool.update({
    myTeam: [{ cellId: 0, isMe: true, position: 'MIDDLE', championId: 0, locked: false }],
    theirTeam: [{ cellId: 5, position: '', championId: 238, locked: true }, { cellId: 6, position: '', championId: 412, locked: true }],
    bans: [7],
  });
  assert.strictEqual(psel.status, 'ready');
  assert.strictEqual(psel.opponentName, 'Zed');
  assert.ok(psel.list.length >= 3 && psel.list.every((c) => c.championId !== 238 && c.championId !== 7), 'ni champion pris ni banni');
  assert.ok(psel.list.every((c) => Number.isFinite(c.score)), 'scores valides');
  const fp = await pool.forPosition('MIDDLE');
  assert.ok(fp.length >= 3);
  await pool.hover(psel.list[0].championId).catch((e) => assert.ok(/moment/.test(e.message)));
  console.log(`✓ Style de jeu « ${prof.style.label} » (${prof.games} parties), champions conseillés : ${psel.list.slice(0, 3).map((c) => c.name).join(', ')}`);

  // ---------- Lot 0.9 : comptes, détail v2, match-ups, objectifs, moyennes réelles ----------
  const { DETAILS_VERSION } = require('../src/main/gameStats');
  const det2 = await gameDetailsSummary(w2, hist2[0].gameId, w2.summoner.puuid);
  assert.strictEqual(det2.v, DETAILS_VERSION);
  assert.ok(det2.cs10 > 0, 'CS à 10 min');
  assert.ok(det2.lobby.JUNGLE && det2.lobby.JUNGLE.n === 2 && det2.lobby.MIDDLE.n === 1, 'moyennes des autres joueurs par poste (toi exclu)');
  // Un fichier par compte, et l'ancien fichier unique est repris
  const accDir = fsy.mkdtempSync(require('path').join(require('os').tmpdir(), 'rp-acc-'));
  fsy.writeFileSync(require('path').join(accDir, 'player-store.json'), JSON.stringify({ puuid: 'compte-A', games: { 1: { gameId: 1, createdAt: 1 } }, details: {}, lp: [] }));
  const acc = new PlayerStore(accDir);
  acc.setPlayer('compte-A');
  assert.strictEqual(acc.games().length, 1, 'ancien fichier repris');
  acc.setPlayer('compte-B');
  assert.strictEqual(acc.games().length, 0);
  acc.mergeGames([{ gameId: 2, createdAt: 2 }]);
  acc.setPlayer('compte-A');
  assert.strictEqual(acc.games().length, 1, 'retour au compte A : rien de perdu');
  assert.strictEqual(acc.accounts(), 2);
  assert.ok(acc.missingDetails([420], 10, 2).length === 0);
  // Relecture des parties lues avec l'ancienne version du calcul
  const st2 = new PlayerStore(fsy.mkdtempSync(require('path').join(require('os').tmpdir(), 'rp-v-')));
  st2.setPlayer('x'); st2.mergeGames([{ gameId: 5, createdAt: 5, queueId: 420 }]); st2.setDetails(5, { kp: 0.5 });
  assert.strictEqual(st2.missingDetails([420], 10, 2).length, 1, 'détail v1 relu en v2');

  for (const g of reloaded.missingDetails(Playstyle.SR_QUEUES, 60, DETAILS_VERSION)) reloaded.setDetails(g.gameId, await gameDetailsSummary(w2, g.gameId, w2.summoner.puuid));
  const allG = reloaded.games(); const allD = reloaded.details();
  const mus = Playstyle.matchupStats(allG, allD);
  assert.ok(mus.length >= 1 && mus[0].opponentId === 238 && mus[0].games >= 30, 'adversaire direct : Zed');
  assert.ok(mus[0].csDiff10 !== null);
  const pr = Playstyle.pairRecord(allG, allD, 103, 238);
  assert.ok(pr.games > 0 && pr.wins <= pr.games);
  const lobbyR = Playstyle.lobbyRates(allG, allD);
  assert.ok(lobbyR.MIDDLE && lobbyR.MIDDLE.cs > 4 && lobbyR.UTILITY.cs < 3, `moyennes réelles : mid ${lobbyR.MIDDLE.cs.toFixed(1)}, support ${lobbyR.UTILITY.cs.toFixed(1)} CS/min`);
  const goal = { id: 'g1', type: 'deaths', target: 4 };
  const gp = Playstyle.goalProgress(goal, allG, allD, 10);
  assert.strictEqual(gp.total, 10);
  assert.strictEqual(gp.hits, gp.results.filter((r) => r.value <= 4).length);
  const g10 = Playstyle.goalProgress({ id: 'g2', type: 'cs10', target: 50 }, allG, allD, 10);
  assert.ok(g10.total === 10 && g10.avgValue > 0);
  assert.strictEqual(Playstyle.evaluateGoal({ type: 'cs10', target: 50 }, { duration: 1800, cs: 1 }, {}), null, 'donnée absente -> pas de verdict');
  // Objectifs par poste : un objectif « mid » n'est jamais vérifié sur une partie support
  const midGoal = { id: 'm', type: 'csPerMin', target: 7, position: 'MIDDLE' };
  const supGame = { duration: 1800, cs: 30, deaths: 2, vision: 60, position: 'UTILITY' };
  const midGame = { duration: 1800, cs: 230, deaths: 2, vision: 20, position: 'MIDDLE' };
  assert.strictEqual(Playstyle.evaluateGoal(midGoal, supGame, {}), null);
  assert.deepStrictEqual(Playstyle.evaluateGoal(midGoal, midGame, {}).hit, true);
  assert.strictEqual(Playstyle.goalAppliesTo({ type: 'deaths', target: 4 }, supGame, {}), true, 'sans poste : toutes les parties');
  assert.strictEqual(Playstyle.goalAppliesTo(midGoal, { duration: 1800, cs: 1 }, { position: 'MIDDLE' }), true, 'poste lu dans le détail');
  // Classement : ton bilan contre l'adversaire et le bonus de duo comptent
  const recPairs = Playstyle.recommendPool({ position: 'MIDDLE', profile: prof, champions: champsForScore, meta: [{ championId: 103, tier: 2, winRate: 0.5, roleRate: 0.9, games: 9e4 }, { championId: 61, tier: 2, winRate: 0.5, roleRate: 0.9, games: 9e4 }], vsOpponent: { 103: { winRate: 0.5, games: 3000 }, 61: { winRate: 0.5, games: 3000 } }, opponentName: 'Zed', pairs: { 103: { games: 6, wins: 6 }, 61: { games: 6, wins: 0 } } });
  assert.ok(recPairs.find((c) => c.championId === 103).reasons.some((r) => r.text === 'toi : 6/6 contre Zed'));
  console.log(`✓ Multi-comptes, détail v2, match-ups (Zed ×${mus[0].games}), objectifs, moyennes réelles (mid ${lobbyR.MIDDLE.cs.toFixed(1)} CS/min)`);

  // ---------- OP.GG : profils et synergies ; bans et duo en sélection ----------
  const prof2 = await opggClient.summonerProfile({ gameName: 'Joueur Demo', tagLine: 'EUW', region: 'EUW' });
  assert.deepStrictEqual([prof2.solo.tier, prof2.solo.division, prof2.solo.hotStreak], ['EMERALD', 'IV', true]);
  assert.strictEqual(prof2.champions[0].name, 'Lee Sin');
  const syn = await opggClient.synergies({ alias: 'Jinx', myPosition: 'adc', partnerPosition: 'support' });
  assert.ok(syn[0].championId === 412 && syn[0].winRate > 0.5);
  pool.lastKey = null;
  const withBans = await pool.update({
    myTeam: [{ cellId: 0, isMe: true, position: 'MIDDLE', championId: 0, locked: false }],
    theirTeam: [], bans: [], myBan: { id: 1, completed: false, inProgress: true, championId: 0 },
  });
  assert.ok(withBans.bans && withBans.bans.list.length >= 3, 'bans conseillés');
  assert.ok(withBans.bans.basedOn.includes('Ahri'));
  assert.ok(withBans.bans.list.some((b) => b.reasons.some((r) => /Ahri ne gagne que/.test(r.text))));
  const myPool3 = prof.champions.filter((c) => c.games >= 3).map((c) => c.championId);
  assert.ok(withBans.bans.list.every((b) => !myPool3.includes(b.championId)), 'jamais tes propres champions');
  const duoSt = await pool.update({
    myTeam: [{ cellId: 0, isMe: true, position: 'BOTTOM', championId: 222, locked: true }, { cellId: 4, position: 'UTILITY', championId: 412, locked: true }],
    theirTeam: [], bans: [],
  });
  assert.strictEqual(duoSt.duo.mode, 'partners');
  assert.strictEqual(duoSt.duo.pair.name, 'Thresh');
  assert.ok(duoSt.duo.pair.winRate > 0.5);
  const forMe = await pool.update({
    myTeam: [{ cellId: 0, isMe: true, position: 'UTILITY', championId: 0, locked: false }, { cellId: 3, position: 'BOTTOM', championId: 222, locked: true }],
    theirTeam: [], bans: [],
  });
  assert.strictEqual(forMe.duo.mode, 'forMe');
  assert.ok(forMe.duo.bonus[412] && /bon duo avec Jinx/.test(forMe.duo.bonus[412].text));
  console.log(`✓ OP.GG : profils (${prof2.solo.tier} ${prof2.solo.division}, 🔥), synergies ; bans conseillés (${withBans.bans.list.slice(0, 3).map((b) => b.name).join(', ')}) ; duo Jinx + Thresh`);

  // ---------- Conseils de phase de lane ----------
  const LaneCoach = require('../src/shared/laneCoach');
  const guide = JSON.parse(fx('opgg-matchup-ahri-zed-mid.json'));
  // Courbe d'un champion qui « scale » (forme réelle relevée pour Kayle)
  const kayleCurve = [{ game_length: 0, rate: 0.426 }, { game_length: 25, rate: 0.506 }, { game_length: 30, rate: 0.575 }, { game_length: 35, rate: 0.596 }, { game_length: 40, rate: 0.596 }];
  assert.strictEqual(LaneCoach.powerCurve(kayleCurve).type, 'scaling');
  assert.strictEqual(LaneCoach.powerCurve([{ game_length: 0, rate: 0.525 }, { game_length: 25, rate: 0.492 }, { game_length: 30, rate: 0.492 }, { game_length: 35, rate: 0.497 }, { game_length: 40, rate: 0.496 }]).type, 'early', 'Draven : fort tôt');
  const laneAdv = LaneCoach.buildAdvice({
    me: { id: 103, name: 'Ahri', enName: guide.my_champion, roles: ['mage', 'assassin'] },
    opp: { id: 238, name: 'Zed', enName: guide.opponent_champion, roles: ['assassin'] },
    position: 'MIDDLE', mine: guide.data, theirs: { ...guide.data, game_lengths: kayleCurve, opponent_champion_tip: 'Pressure Ahri before level 6.' },
    personal: { pair: { games: 4, wins: 1 }, vs: { games: 6, wins: 2, winRate: 2 / 6, csDiff10: -11, goldDiff10: -300 }, earlyDeaths: 1.8, myCs10: 62, lobbyCs: 6.4 },
  });
  assert.strictEqual(laneAdv.verdict.level, 'hard', 'Zed a l\'avantage en lane et en duel');
  assert.ok(laneAdv.plan.some((p) => /Zed a l'avantage en lane/.test(p.text)));
  assert.ok(laneAdv.plan.some((p) => /Zed devient bien plus fort en fin de partie/.test(p.text)), 'courbe adverse lue');
  assert.ok(laneAdv.timeline.some((t) => t.when === 'Niveau 6') && laneAdv.timeline.some((t) => /Malfaisance/.test(t.text)));
  assert.ok(laneAdv.watch.some((w) => /assassin/.test(w.text)) && laneAdv.watch.some((w) => w.en));
  assert.ok(laneAdv.mine.some((m) => /1 victoire sur 4/.test(m.text)) && laneAdv.mine.some((m) => /derniers coups/.test(m.text)) && laneAdv.mine.some((m) => /avant 14 min/.test(m.text)));
  assert.deepStrictEqual([laneAdv.goal.type, laneAdv.goal.target], ['cs10', 62], 'match-up difficile : on garde son farm habituel');
  const advSup = LaneCoach.buildAdvice({ me: { id: 412, name: 'Thresh', enName: 'Thresh', roles: ['support'] }, opp: { id: 267, name: 'Nami', enName: 'Nami', roles: ['support'] }, position: 'UTILITY', mine: {}, theirs: {}, personal: {} });
  assert.strictEqual(advSup.goal.type, 'visionPerMin', 'support : objectif de vision, pas de CS');
  console.log(`✓ Conseils de lane : verdict « ${laneAdv.verdict.level} », ${laneAdv.plan.length} conseils de plan, ${laneAdv.timeline.length} moments forts, objectif ${laneAdv.goal.text}`);

  // ---------- Traduction des conseils OP.GG ----------
  const { Translator, restoreKeys, chunks } = require('../src/main/translator');
  assert.strictEqual(
    restoreKeys('Wait for Living Shadow (W) then use Charm [E].', 'Attends Ombre vivante (A) puis utilise Charme [E].'),
    'Attends Ombre vivante (W) puis utilise Charme [E].', 'touches d\'origine remises (pas d\'AZERTY)');
  assert.ok(chunks('A. '.repeat(400)).every((c) => c.length <= 480));
  let calls = 0;
  const fakeFetch = async (url) => { calls++; const q = decodeURIComponent(url.split('q=')[1]); return { json: async () => ({ responseStatus: 200, responseData: { translatedText: `FR:${q}`.replace('(W)', '(A)') } }) }; };
  const trDir = fsy.mkdtempSync(require('path').join(require('os').tmpdir(), 'rp-tr-'));
  const tr = new Translator({ dir: trDir, fetchImpl: fakeFetch });
  assert.strictEqual(await tr.toFrench('Dodge (W).'), 'FR:Dodge (W).');
  await tr.toFrench('Dodge (W).');
  assert.strictEqual(calls, 1, 'traduction gardée en cache');
  assert.strictEqual(new Translator({ dir: trDir, fetchImpl: fakeFetch }).cached('Dodge (W).'), 'FR:Dodge (W).', 'cache conservé sur disque');
  const quota = new Translator({ dir: trDir, fetchImpl: async () => ({ json: async () => ({ quotaFinished: true, responseData: { translatedText: 'MYMEMORY WARNING' } }) }) });
  assert.strictEqual(await quota.toFrench('Nouveau conseil.'), null, 'quota atteint : on garde l\'anglais');
  let seenUrl = '';
  const withMail = new Translator({ dir: fsy.mkdtempSync(require('path').join(require('os').tmpdir(), 'rp-tr2-')), fetchImpl: async (url) => { seenUrl = url; return { json: async () => ({ responseStatus: 200, responseData: { translatedText: 'ok' } }) }; }, getEmail: () => 'moi@exemple.fr' });
  await withMail.toFrench('Hello.');
  assert.ok(seenUrl.includes('&de=moi%40exemple.fr'), 'adresse facultative transmise seulement si saisie');
  assert.strictEqual(quota.status().quotaReached, true);
  quota.resetQuota();
  assert.strictEqual(quota.status().quotaReached, false);
  console.log('✓ Traduction des conseils OP.GG : touches Q/W/E/R préservées, cache, quota');

  // ---------- Journal d'erreurs ----------
  const { Logger } = require('../src/main/logger');
  const scrubbed = Logger.scrub('erreur : Faker Fan#EUW (puuid 12345678-1234-1234-1234-123456789abc)');
  assert.ok(scrubbed.startsWith('erreur : <joueur>') && !/Faker|Fan|EUW|12345678/.test(scrubbed), scrubbed);
  assert.strictEqual(Logger.scrub('LCU /lol-perks/v1/pages -> HTTP 400'), 'LCU /lol-perks/v1/pages -> HTTP 400', 'le reste intact');
  const logDir = fsy.mkdtempSync(require('path').join(require('os').tmpdir(), 'rp-log-'));
  const lg = new Logger(logDir, '0.9.0');
  lg.write('ERREUR', 'test', new Error('boum pour Joueur#EUW'));
  const exported = fsy.readFileSync(lg.exportTo(require('path').join(logDir, 'export')), 'utf8');
  assert.ok(exported.startsWith('Rift Pulse 0.9.0') && exported.includes('<joueur>') && !exported.includes('Joueur#EUW'));
  console.log('✓ Journal d\'erreurs : écriture, Riot ID masqués, export');

  w2.stop(); mock2.opggServer.close(); mock2.lcuServer.close();
  console.log('✓ Build en sélection : adversaire deviné (Zed), runes + sorts + set d\'objets appliqués, page remplacée sans doublon');

  {
    // Le client liste aussi les variantes des modes spéciaux (« Jade_Ahri », n° 60103) : une seule Ahri
    const cat = await new BuildAdvisor({ watcher: { request: async (p) => require('./mock-live-server').lcuRoute(p, 0) }, opgg: opggClient, settings: fakeSettings })._championMap();
    const names = Object.values(cat).map((c) => c.name);
    assert.strictEqual(names.length, new Set(names).size, 'champion en double dans le catalogue');
    assert.ok(!Object.keys(cat).some((id) => Number(id) >= 3000), 'variante de mode spécial gardée');
    assert.ok(cat[103] && cat[103].alias === 'Ahri');
    console.log(`✓ Catalogue des champions : ${names.length} champions, sans doublon ni variante de mode spécial`);
  }
  {
    // ---------- Postes réels (le « lane » de Riot peut être faux) ----------
    const { assignPositions, zoneOf } = require('../src/main/positions');
    const { buildGamePayload } = require('../src/main/coachData');
    assert.strictEqual(zoneOf({ x: 1400, y: 9500 }), 'TOP');
    assert.strictEqual(zoneOf({ x: 7000, y: 7200 }), 'MIDDLE');
    assert.strictEqual(zoneOf({ x: 9800, y: 1300 }), 'BOTTOM');
    assert.strictEqual(zoneOf({ x: 3800, y: 6500 }), 'JUNGLE');
    // Partie fabriquée : Aurelion Sol (136) mid noté « JUNGLE » par Riot, un ADC noté « SUPPORT »
    const spots = { TOP: { x: 1400, y: 9800 }, JUNGLE: { x: 3800, y: 6500 }, MIDDLE: { x: 6800, y: 7100 }, BOTTOM: { x: 10000, y: 1300 }, UTILITY: { x: 9700, y: 1700 } };
    const roster = [
      [1, 100, 136, 'MIDDLE', ['JUNGLE', 'NONE'], [4, 12]], [2, 100, 64, 'JUNGLE', ['JUNGLE', 'NONE'], [4, 11]], [3, 100, 86, 'TOP', ['TOP', 'SOLO'], [4, 12]],
      [4, 100, 222, 'BOTTOM', ['BOTTOM', 'DUO_SUPPORT'], [4, 7]], [5, 100, 412, 'UTILITY', ['BOTTOM', 'DUO_SUPPORT'], [4, 3]],
      [6, 200, 238, 'MIDDLE', ['MIDDLE', 'SOLO'], [4, 14]], [7, 200, 121, 'JUNGLE', ['MIDDLE', 'SOLO'], [4, 11]], [8, 200, 122, 'TOP', ['TOP', 'SOLO'], [4, 12]],
      [9, 200, 51, 'BOTTOM', ['BOTTOM', 'DUO_CARRY'], [4, 7]], [10, 200, 89, 'UTILITY', ['NONE', 'NONE'], [4, 14]],
    ];
    const game = {
      gameId: 123, mapId: 11, gameMode: 'CLASSIC', queueId: 420, gameDuration: 1800, gameCreation: Date.now(),
      participantIdentities: roster.map(([id]) => ({ participantId: id, player: { puuid: `p${id}`, gameName: `J${id}`, tagLine: 'EUW' } })),
      participants: roster.map(([id, teamId, championId, , [lane, role], [s1, s2]]) => ({
        participantId: id, teamId, championId, spell1Id: s1, spell2Id: s2, timeline: { lane, role },
        stats: { win: teamId === 100, kills: 3, deaths: 2, assists: 4, totalMinionsKilled: roster[id - 1][3] === 'UTILITY' ? 30 : 200, neutralMinionsKilled: roster[id - 1][3] === 'JUNGLE' ? 160 : 0, goldEarned: 11000, item0: roster[id - 1][3] === 'UTILITY' ? 3877 : 3020 },
      })),
      teams: [{ teamId: 100, win: 'Win' }, { teamId: 200, win: 'Fail' }],
    };
    const timeline = { frames: Array.from({ length: 12 }, (_, k) => ({ timestamp: k * 60000, events: [], participantFrames: Object.fromEntries(roster.map(([id, teamId, , pos]) => {
      const sp = spots[pos]; const p = teamId === 200 && pos === 'JUNGLE' ? { x: 14800 - sp.x, y: 14800 - sp.y } : sp;
      return [String(id), { participantId: id, position: p, minionsKilled: pos === 'UTILITY' ? 2 * k : (pos === 'JUNGLE' ? 0 : 7 * k), jungleMinionsKilled: pos === 'JUNGLE' ? 5 * k : 0, totalGold: 500 + 300 * k, xp: 400 * k }];
    })) })) };
    const want = Object.fromEntries(roster.map(([id, , , pos]) => [id, pos]));
    const check = (res, label) => roster.forEach(([id]) => assert.strictEqual(res[id].position, want[id], `${label} : joueur ${id}`));
    check(assignPositions(game, timeline), 'avec la chronologie');
    check(assignPositions(game, null), 'sans la chronologie');
    // Poste donné par le client pendant la partie : prioritaire…
    const g2 = JSON.parse(JSON.stringify(game));
    g2.participants[0].spell2Id = 12; g2.participants[2].spell2Id = 12; // mid et top avec les mêmes sorts
    assert.strictEqual(assignPositions(g2, null, { byPuuid: { p1: 'MIDDLE' } })[1].position, 'MIDDLE');
    assert.strictEqual(assignPositions(g2, null, { byChampion: { '100:136': 'TOP', '100:86': 'MIDDLE' } })[1].position, 'TOP');
    // …sauf si la carte montre clairement un échange de postes en sélection
    assert.strictEqual(assignPositions(game, timeline, { byPuuid: { p1: 'TOP', p3: 'MIDDLE' } })[1].position, 'MIDDLE');
    // Rapport pour Claude : bon poste et bon adversaire direct
    const watcher = { request: async (p) => (p.includes('game-timelines') ? timeline : game) };
    const { payload } = await buildGamePayload({ watcher }, 123, { puuid: 'p1' });
    // Partie d'un autre compte : pas refusée, mais le fichier dit quel compte l'a jouée et n'y mêle pas le rang du compte connecté
    const other = await buildGamePayload({ watcher }, 123, { puuid: 'autre-compte', account: 'Autre#EUW', rankLabel: 'Diamant I' });
    assert.ok(other.payload.compte_analyse && other.payload.compte_analyse !== 'Autre#EUW');
    assert.strictEqual(other.payload.joueur.rang_solo, 'inconnu');
    assert.ok(/pas sur le compte connecté dans le client \(Autre#EUW\)/.test(other.payload.limites_des_donnees[0]));
    assert.strictEqual(payload.joueur.poste, 'Mid');
    assert.strictEqual(payload.adversaire_direct.poste, 'Mid');
    assert.ok(/238|Zed/.test(payload.adversaire_direct.champion), payload.adversaire_direct.champion);
    assert.deepStrictEqual([...payload.ennemis.map((e) => e.poste)].sort(), ['ADC', 'Jungle', 'Mid', 'Support', 'Top']);
    const { gameDetailsSummary } = require('../src/main/gameStats');
    const sum = await gameDetailsSummary(watcher, 123, 'p1');
    assert.strictEqual(sum.position, 'MIDDLE'); assert.strictEqual(sum.opponentChampionId, 238);
    console.log('✓ Postes réels : mid noté « jungle » par Riot remis en mid, ADC/support séparés, adversaire direct exact (avec et sans chronologie)');
  }
  {
    // ---------- Moments à filmer ----------
    const { MomentDetector } = require('../src/main/clipMoments');
    const { summarize } = require('../src/main/clipRecorder');
    const players = [
      { riotIdGameName: 'Moi', summonerName: 'Moi#EUW', championName: 'Aurelion Sol', team: 'ORDER' },
      { riotIdGameName: 'Jgl', championName: 'Lee Sin', team: 'ORDER' },
      { riotIdGameName: 'Zedd', championName: 'Zed', team: 'CHAOS' },
      { riotIdGameName: 'Enemy', championName: 'Kha\'Zix', team: 'CHAOS' },
    ];
    const data = (t, events) => ({ gameData: { gameTime: t }, activePlayer: { riotIdGameName: 'Moi', summonerName: 'Moi#EUW' }, allPlayers: players, events: { Events: events } });
    const det = new MomentDetector();
    const old = [{ EventID: 1, EventName: 'ChampionKill', EventTime: 100, KillerName: 'Zedd', VictimName: 'Moi', Assisters: [] }];
    assert.deepStrictEqual(det.update(data(120, old)), [], 'événements d\'avant l\'enregistrement ignorés');
    const ev = [...old,
      { EventID: 2, EventName: 'ChampionKill', EventTime: 200, KillerName: 'Zedd', VictimName: 'Moi', Assisters: ['Enemy'] },
      { EventID: 3, EventName: 'DragonKill', EventTime: 210, DragonType: 'Fire', Stolen: 'False', KillerName: 'Jgl' },
      { EventID: 4, EventName: 'ChampionKill', EventTime: 300, KillerName: 'Moi', VictimName: 'Zedd', Assisters: [] },
      { EventID: 5, EventName: 'ChampionKill', EventTime: 306, KillerName: 'Jgl', VictimName: 'Enemy', Assisters: ['Moi'] },
      { EventID: 6, EventName: 'ChampionKill', EventTime: 312, KillerName: 'Enemy', VictimName: 'Jgl', Assisters: [] },
      { EventID: 7, EventName: 'BaronKill', EventTime: 315, Stolen: 'True', KillerName: 'Enemy' },
    ];
    const got = det.update(data(320, ev));
    const byType = (t) => got.filter((m) => m.type === t);
    assert.strictEqual(byType('death')[0].label, 'Ta mort (Zed + 1)'); assert.strictEqual(byType('death')[0].before, 10);
    assert.strictEqual(byType('objective')[0].label, 'Dragon infernal pris par ton équipe');
    assert.strictEqual(byType('objective')[1].label, 'Nashor volé par l\'ennemi');
    assert.deepStrictEqual(byType('kill').map((m) => m.label), ['Kill sur Zed', 'Assistance sur Kha\'Zix']);
    const fight = byType('fight')[0];
    assert.ok(fight && fight.gameTime === 300 && fight.gameTime + fight.after >= 317, 'combat : du 1er kill (−10 s) jusqu\'après le dernier');
    assert.deepStrictEqual(det.update(data(321, ev)), [], 'chaque événement une seule fois');
    const off = new MomentDetector(); off.update(data(0, []));
    assert.strictEqual(off.update(data(320, ev), { moments: { kills: false, fights: false } }).filter((m) => m.type === 'kill' || m.type === 'fight').length, 0);
    assert.strictEqual(summarize([{ type: 'fight' }, { type: 'kill' }, { type: 'death' }, { type: 'objective', label: 'Nashor volé par l\'ennemi' }]), 'Combat d\'équipe (1 kill, ta mort, Nashor volé par l\'ennemi)');
    console.log(`✓ Clips : ${got.length} moments repérés (mort, kills, dragon, Nashor volé, combat d'équipe), réglages respectés`);
  }
  {
    // ---------- Coaching : morts expliquées, comparaison avec soi, objectifs de Claude, rappels, projet ----------
    const Playstyle = require('../src/shared/playstyle');
    const { deathContext } = require('../src/main/coachData');
    const { buildMarkdown } = require('../src/main/coachExport');
    const { ReminderEngine } = require('../src/main/reminders');
    const { buildProfileMarkdown } = require('../src/main/coachProject');
    const { COACH_INSTRUCTIONS } = require('../src/main/coachPrompt');

    // Une mort à 6:40 : 2 ennemis, jungler ennemi à côté, le mien loin, 1 300 or en poche, dernier achat à 0:20
    const parts = [1, 2, 3, 6, 7].map((id) => ({ participantId: id, teamId: id <= 5 ? 100 : 200 }));
    const posOf = { 1: 'MIDDLE', 2: 'JUNGLE', 3: 'TOP', 6: 'MIDDLE', 7: 'JUNGLE' };
    const fr = (k, extra = {}) => ({ participantFrames: {
      1: { position: { x: 9000, y: 9000 }, level: 5, totalGold: 2400, currentGold: 1300 },
      2: { position: { x: 3000, y: 3000 }, level: 4 }, 3: { position: { x: 1500, y: 10000 } },
      6: { position: { x: 9200, y: 9100 }, level: 6, totalGold: 2900 }, 7: { position: { x: 9500, y: 8800 }, level: 5 }, ...extra } });
    const frames = Array.from({ length: 8 }, (_, k) => fr(k));
    const evs = [
      { type: 'ITEM_PURCHASED', timestamp: 20000, participantId: 1 },
      { type: 'WARD_PLACED', timestamp: 200000, creatorId: 1 },
    ];
    const death = { type: 'CHAMPION_KILL', timestamp: 400000, victimId: 1, killerId: 6, assistingParticipantIds: [7], position: { x: 9100, y: 9050 } };
    const dc = deathContext(death, { frames, events: evs, parts, me: parts[0], opp: parts[3], myTeam: 100, positionOf: (p) => posOf[p.participantId], champOf: { 6: 'Zed', 7: 'Lee Sin' } });
    assert.strictEqual(dc.temps, '6:40'); assert.strictEqual(dc.phase, 'phase de lane');
    assert.ok(dc.tue_par_ton_adversaire_direct); assert.strictEqual(dc.ennemis_impliques, 2); assert.strictEqual(dc.allies_proches, 0);
    assert.strictEqual(dc.ton_jungler, 'loin'); assert.strictEqual(dc.jungler_ennemi, 'à côté');
    assert.strictEqual(dc.or_non_depense, 1300); assert.strictEqual(dc.dernier_achat_il_y_a_s, 380);
    assert.strictEqual(dc.wards_posees_2_min_avant, 0); assert.strictEqual(dc.niveau_toi_vs_tueur, '5 vs 6'); assert.strictEqual(dc.ecart_or_total_vs_tueur, -500);

    // Chronologie sans or en poche ni auteur des wards : or estimé, wards « inconnues » (pas 0)
    const frames2 = frames.map((f) => ({ participantFrames: Object.fromEntries(Object.entries(f.participantFrames).map(([k, v]) => [k, { ...v, currentGold: undefined }])) }));
    const evs2 = [{ type: 'ITEM_PURCHASED', timestamp: 20000, participantId: 1, itemId: 1056 }, { type: 'ITEM_PURCHASED', timestamp: 21000, participantId: 1, itemId: 2003 }, { type: 'WARD_PLACED', timestamp: 200000 }];
    const dc2 = deathContext(death, { frames: frames2, events: evs2, parts, me: parts[0], opp: parts[3], myTeam: 100, positionOf: (p) => posOf[p.participantId], champOf: {}, itemCost: (id) => ({ 1056: 400, 2003: 50 })[id] || 0, wardsKnown: false });
    assert.strictEqual(dc2.or_non_depense, 2400 - 500 - 450); assert.ok(dc2.or_non_depense_estime);
    assert.strictEqual(dc2.wards_posees_2_min_avant, null);
    // Comparaison avec soi-même : sur ce champion, à ce poste, victoires contre défaites
    const hist = []; const det = {};
    for (let i = 0; i < 12; i++) {
      const win = i % 2 === 0;
      hist.push({ gameId: 100 + i, queueId: 420, duration: 1800, createdAt: Date.now() - i * 3.6e6, championId: i < 8 ? 136 : 103, win, kills: 5, deaths: win ? 3 : 7, assists: 6, cs: 210, gold: 11000, vision: 25, position: 'MIDDLE' });
      det[100 + i] = { v: 3, position: 'MIDDLE', cs10: win ? 70 : 55, csDiff10: win ? 8 : -10, goldDiff10: win ? 300 : -400, earlyDeaths: win ? 0 : 2, kp: 0.5 };
    }
    const base = Playstyle.selfBaseline(hist, det, { championId: 136, position: 'MIDDLE', excludeGameId: 100 });
    assert.strictEqual(base.sur_ce_champion.parties, 7); assert.strictEqual(base.a_ce_poste.parties, 11);
    assert.ok(base.victoires_vs_defaites.victoires.cs10 > base.victoires_vs_defaites.defaites.cs10);
    assert.strictEqual(base.victoires_vs_defaites.defaites.morts_avant_14min, 2);

    // Bloc d'objectifs écrit par Claude → objectifs suivis
    const reply = `## Mon plan\nblabla\n\`\`\`rift-pulse-objectifs\n[\n { "type": "cs10", "poste": "MIDDLE", "cible": 63, "pourquoi": "Tu fais 55 en défaite" },\n { "type": "earlyDeaths", "poste": "mid", "cible": 1 },\n { "type": "gd10", "poste": "ALL", "cible": "0" },\n { "type": "pentakills", "cible": 1 }\n]\n\`\`\``;
    const parsed = Playstyle.parseClaudeGoals(reply);
    assert.deepStrictEqual(parsed.goals.map((g) => `${g.type}:${g.position}:${g.target}`), ['cs10:MIDDLE:63', 'earlyDeaths:MIDDLE:1', 'gd10:ALL:0']);
    assert.strictEqual(parsed.errors.length, 1);
    assert.ok(Playstyle.parseClaudeGoals('rien ici').errors.length);
    // Le prompt liste exactement les types reconnus
    for (const t of Playstyle.GOAL_TYPES) assert.ok(COACH_INSTRUCTIONS.includes(`\`${t.key}\``), `type ${t.key} absent du prompt`);
    assert.ok(/rift-pulse-objectifs/.test(COACH_INSTRUCTIONS) && /Aucun conseil vague/.test(COACH_INSTRUCTIONS));

    // Fichier pour Claude : objectifs en cours, comparaison, morts détaillées
    const goals = parsed.goals.map((g, i) => ({ id: `t${i}`, ...g, source: 'claude' }));
    const { goalStatus } = require('../src/main/coachData');
    const md = buildMarkdown({ title: 'Test', payload: {
      type: 'analyse_partie', partie: { resultat: 'Défaite', file: 'Classée', duree: '30:00', date: 'x' },
      joueur: { champion: 'Aurelion Sol', poste: 'Mid', kda: '2/7/3', cs: 180, cs_min: 6, or: 9000, or_min: 300, degats_champions: 10000, vision: 20, rang_solo: 'Or II', participation_kills_pct: 40, part_degats_equipe_pct: 20 },
      adversaire_direct: null, equipe: [], ennemis: [], morts: [dc], morts_resume: { total: 1, en_phase_de_lane: 1, avec_1000_or_ou_plus_non_depense: 1, en_inferiorite_numerique: 1, sans_ward_posee_dans_les_2_min: 1, dans_la_moitie_ennemie: 0 },
      comparaison_avec_toi: { cette_partie: { cs10: 50 }, ...base },
      objectifs_en_cours: goals.map((g) => goalStatus(g, hist, det, hist[1])),
    } });
    for (const needle of ['## Mes objectifs en cours', 'fixé par Claude', '## Comparaison avec mes habitudes', 'Mes moyennes sur Aurelion Sol', 'Mes défaites', '1 300 or non dépensé', 'jungler ennemi à côté', 'rift-pulse-objectifs']) assert.ok(md.replace(/[\u202f\u00a0]/g, ' ').includes(needle), `export : « ${needle} » absent`);

    // Rappels en jeu
    const rem = new ReminderEngine();
    const pl = (name, team, pos, level, items = []) => ({ riotIdGameName: name, summonerName: `${name}#EUW`, championName: name === 'Moi' ? 'Aurelion Sol' : name, team, position: pos, level, items, scores: { creepScore: 60 } });
    const g = (t, meLvl, oppLvl, oppItems = []) => ({ gameData: { gameTime: t }, activePlayer: { riotIdGameName: 'Moi', summonerName: 'Moi#EUW' }, riftPulse: { cs: 66 },
      allPlayers: [pl('Moi', 'ORDER', 'MIDDLE', meLvl), pl('Zed', 'CHAOS', 'MIDDLE', oppLvl, oppItems), pl('Lee Sin', 'CHAOS', 'JUNGLE', 3)] });
    const info = (id) => ({ 6692: { name: 'Éclipse', legendary: true }, 1036: { name: 'Épée longue', legendary: false } })[id] || null;
    const ctx = { itemInfo: info, goals: [{ type: 'cs10', target: 65, position: 'MIDDLE' }], laneAdvice: { opp: { name: 'Zed' }, plan: [{ kind: 'bad', text: 'Zed a l\'avantage en lane : joue prudemment.' }] } };
    const texts = [];
    for (const [t, a, b, items] of [[10, 1, 1], [100, 2, 1], [170, 3, 3], [400, 5, 6, [{ itemID: 1036 }]], [420, 6, 6, [{ itemID: 1036 }]], [500, 7, 7, [{ itemID: 6692 }]], [605, 8, 8, [{ itemID: 6692 }]], [606, 8, 8, [{ itemID: 6692 }]]]) {
      texts.push(...rem.update(g(t, a, b, items), ctx).map((r) => r.text));
    }
    const has = (re) => assert.ok(texts.some((x) => re.test(x)), `rappel absent : ${re}\n${texts.join('\n')}`);
    has(/Plan : Zed a l'avantage/); has(/Tes objectifs : CS à 10 min ≥ 65/); has(/niveau 2 avant Zed/); has(/jungler ennemi \(Lee Sin\)/);
    has(/Zed est niveau 6 et pas toi/); has(/Zed a fini Éclipse \(1er objet\)/); has(/66 CS à 10 min : objectif de 65 atteint/);
    assert.strictEqual(texts.filter((x) => /Éclipse/.test(x)).length, 1, 'un rappel par objet');
    assert.ok(!texts.some((x) => /Épée longue/.test(x)), 'pas de rappel pour un composant');

    // Profil de joueur du projet Claude
    const prof = await buildProfileMarkdown({ games: hist, details: det, goals, rankLabel: 'Or II (40 LP)', roles: {} });
    for (const needle of ['# Mon profil de joueur', 'Or II (40 LP)', '## Mes postes', 'victoires vs défaites', '## Mon champion pool', '## Mes objectifs en cours']) assert.ok(prof.includes(needle), `profil : « ${needle} » absent`);
    // Comptes : le fichier dit quel compte est analysé ; profil séparé par compte
    const mdAcc = buildMarkdown({ title: 'T', payload: { type: 'analyse_partie', compte_analyse: 'Moi#EUW', partie: { resultat: 'Victoire', file: 'x', duree: '1', date: 'x' }, joueur: { champion: 'Ahri' }, equipe: [], ennemis: [] } });
    assert.ok(mdAcc.includes('**Compte analysé : Moi#EUW**'));
    const profAcc = await buildProfileMarkdown({ games: hist, details: det, goals: [], account: 'Moi#EUW', roles: {} });
    assert.ok(profAcc.startsWith('# Mon profil de joueur (Rift Pulse) — compte Moi#EUW'));
    const { CoachProject } = require('../src/main/coachProject');
    const cp = new CoachProject('/tmp/x');
    assert.notStrictEqual(cp.profilePath('A#1'), cp.profilePath('B#2'));
    assert.ok(/plusieurs comptes/.test(cp.instructions()));
    {
      // Clips : un combat qui s'enchaîne = un seul clip ; au-delà de 3 min, la suite sans images en double
      const { ClipRecorder } = require('../src/main/clipRecorder');
      const rec = new ClipRecorder({}); rec.proc = {}; rec.session = { clips: [] };
      const T = 1e6;
      const a = rec.clip({ at: T, before: 8, after: 3, type: 'kill', label: 'Kill' });
      rec.clip({ at: T + 12000, before: 8, after: 3, type: 'death', label: 'Mort' });
      rec.clip({ at: T + 24000, before: 10, after: 5, type: 'fight', label: 'Combat' });
      rec.clip({ at: T + 36000, before: 12, after: 4, type: 'objective', label: 'Dragon' });
      assert.strictEqual(rec.pending.length, 1, 'actions enchaînées = 1 clip');
      assert.strictEqual(a.moments.length, 4); assert.strictEqual(a.to - a.from, 48000);
      rec.clip({ at: T + 120000, before: 8, after: 3, type: 'kill', label: 'Kill isolé' });
      assert.strictEqual(rec.pending.length, 2, 'action isolée = clip à part');
      for (let k = 1; k <= 20; k++) rec.clip({ at: T + 120000 + k * 12000, before: 8, after: 3, type: 'kill', label: 'K' });
      const long = rec.pending.slice(1);
      assert.ok(long.every((c) => c.to - c.from <= 180000), 'jamais plus de 3 min');
      assert.ok(long.length === 2 && long[1].from >= long[0].to, 'suite sans chevauchement');
      // Morceaux effacés de la mémoire tampon : jamais recomptés comme neufs (bug des clips de 2 s)
      const fsx2 = require('fs'); const tmpd = fsx2.mkdtempSync(require('path').join(require('os').tmpdir(), 'rp-seg-'));
      const r2 = new ClipRecorder({}); r2.tmp = tmpd;
      const csv = (n) => Array.from({ length: n }, (_, i) => `seg${String(i + 1).padStart(5, '0')}.mkv,${i * 2}.0,${i * 2 + 2}.0`).join('\n') + '\n';
      fsx2.writeFileSync(require('path').join(tmpd, 'list.csv'), csv(50)); r2._readList();
      r2.segments.splice(0, 45); // effacés par la mémoire tampon
      fsx2.writeFileSync(require('path').join(tmpd, 'list.csv'), csv(51)); r2._readList();
      assert.deepStrictEqual(r2.segments.map((x) => x.file).slice(-2), ['seg00050.mkv', 'seg00051.mkv']);
      assert.strictEqual(r2.segments.length, 6, 'aucun ancien morceau recompté');
    }
    console.log(`✓ Coaching : morts expliquées (or en poche, junglers, niveau), comparaison avec soi, objectifs de Claude importés, ${texts.length} rappels en jeu, profil du projet Claude`);
  }
  console.log('Tous les tests passent.');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
