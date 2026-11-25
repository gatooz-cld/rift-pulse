// Tests rapides, sans Electron : parsing des identifiants LCU et cycle de vie d'une partie.
const assert = require('assert');
const http = require('http');
const { parseCommandLine, parseLockfile } = require('../src/main/clientWatcher');
const { LiveGameWatcher } = require('../src/main/liveGame');
const { buildGame } = require('./mock-live-server');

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
  console.log('Tous les tests passent.');
})().catch((e) => { console.error(e); process.exit(1); });
