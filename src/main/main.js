const { app, BrowserWindow, Tray, Menu, ipcMain, nativeImage, globalShortcut, shell, clipboard, net, Notification, screen } = require('electron');
const path = require('path');
const { ClientWatcher } = require('./clientWatcher');
const { LiveGameWatcher } = require('./liveGame');
const { LcuData } = require('./lcuData');
const { Settings, DEFAULTS } = require('./settings');
const { OverlayWindow } = require('./overlayWindow');
const { DisplayMode, BORDERLESS, MODE_LABELS } = require('./displayMode');
const { JUNGLE_CAMPS, effectiveRules, observeGame } = require('../shared/objectives');
const { OpggClient } = require('./opgg');
const { BuildAdvisor } = require('./builds');
const { Updater } = require('./updater');
const { PlayerStore } = require('./playerStore');
const { gameDetailsSummary, DETAILS_VERSION } = require('./gameStats');
const { PositionHints, normPos } = require('./positions');
const { ClipRecorder } = require('./clipRecorder');
const { CoachProject } = require('./coachProject');
const { MomentDetector } = require('./clipMoments');
const { ReminderEngine } = require('./reminders');
const { loadStatic } = require('./coachData');
const { Logger } = require('./logger');
const logger = new Logger(app.getPath('userData'), app.getVersion());
logger.install();
const { PoolAdvisor } = require('./poolAdvisor');
const Playstyle = require('../shared/playstyle');
const LaneCoach = require('../shared/laneCoach');
const Benchmarks = require('../shared/benchmarks');
const { POSITION_TO_OPGG } = require('./opgg');
const { Translator } = require('./translator');
const translator = new Translator({
  dir: app.getPath('userData'),
  fetchImpl: (url, opts) => net.fetch(url, opts),
  getEmail: () => (typeof settings !== 'undefined' ? String(settings.get().translatorEmail || '').trim() || null : null),
});
const { historyRates } = require('../shared/benchmarks');
const { findMe, groupGames } = require('../shared/common');
const { CsEstimator } = require('./csEstimator');
const csEstimator = new CsEstimator();
const fs = require('fs');
const { CoachExport, CHAT_MESSAGE } = require('./coachExport');
const { buildGamePayload, buildTrendsPayload } = require('./coachData');
const { TIER_LABELS } = require('../shared/benchmarks');

// Ajoute nos valeurs temps réel aux données du jeu (lues par les deux fenêtres)
function withRealtime(data) {
  return { ...data, riftPulse: { cs: csEstimator.value, csOfficial: csEstimator.official, csEstimated: csEstimator.estimated } };
}

const MOCK = process.argv.includes('--mock');
const FORCE_SHOW = process.argv.includes('--show');
// Lancé par Windows au démarrage de la session : on reste discret dans la zone de notification
const STARTED_HIDDEN = process.argv.includes('--hidden');
const LOGIN_ARGS = ['--hidden'];

const getAutoStart = () => app.getLoginItemSettings({ args: LOGIN_ARGS }).openAtLogin;
function setAutoStart(enabled) {
  app.setLoginItemSettings({ openAtLogin: Boolean(enabled), args: LOGIN_ARGS });
  refreshTray();
  return getAutoStart();
}
const ICON_PATH = path.join(__dirname, '..', '..', 'assets', 'icon.png');

// Raccourcis par défaut (modifiables dans Réglages -> settings.hotkeys)
const DEFAULT_HOTKEYS = {
  toggleOverlay: 'CommandOrControl+Shift+H',
  unlockOverlay: 'CommandOrControl+Shift+L',
  applyBuild: 'CommandOrControl+Shift+B',
  campModifier: 'CommandOrControl+Shift', // + 1 à 6 pour les camps de jungle
};
const HOTKEYS = {
  get toggleOverlay() { return currentHotkeys().toggleOverlay; },
  get unlockOverlay() { return currentHotkeys().unlockOverlay; },
  get applyBuild() { return currentHotkeys().applyBuild; },
  camp: (n) => `${currentHotkeys().campModifier}+${n}`,
};
function currentHotkeys() {
  return { ...DEFAULT_HOTKEYS, ...((typeof settings !== 'undefined' && settings.get().hotkeys) || {}) };
}
let hotkeyFailures = [];

let win = null;
let tray = null;
let quitting = false;
let userHidden = false;

if (!app.requestSingleInstanceLock()) app.quit();

const settings = new Settings(app.getPath('userData'));
const overlay = new OverlayWindow(settings);
const clientWatcher = new ClientWatcher({ mockUrl: MOCK ? (process.env.MOCK_LCU_URL || 'http://127.0.0.1:2998') : null });
const liveWatcher = new LiveGameWatcher({
  baseUrl: process.env.LIVE_CLIENT_URL || (MOCK ? 'http://127.0.0.1:2999' : 'https://127.0.0.1:2999'),
});
const lcu = new LcuData(clientWatcher);
// Builds méta : OP.GG via la pile réseau de Chromium (respecte le proxy système)
const opgg = new OpggClient({
  fetchImpl: (url, opts) => net.fetch(url, opts),
  url: process.env.RIFT_PULSE_OPGG_URL || (MOCK ? 'http://127.0.0.1:2996/mcp' : undefined),
});
const advisor = new BuildAdvisor({ watcher: clientWatcher, opgg, settings, translate: (t) => translator.toFrench(t) });
const pool = new PoolAdvisor({
  watcher: clientWatcher, opgg, builds: advisor, getProfile: () => currentProfile(),
  getHistory: () => ({ games: gamesWithPositions(), details: store.details() }),
});
const updater = new Updater({ app, enabled: app.isPackaged && !MOCK });
const store = new PlayerStore(app.getPath('userData'));
// Postes donnés par le client pendant tes parties (voir src/main/positions.js)
const positionHints = new PositionHints(app.getPath('userData'));
let pendingMyPosition = null; // poste attribué en sélection, noté quand la partie démarre
let currentGameId = null;
let liveHintsGameId = null;

async function recordSessionPositions() {
  try {
    const session = await clientWatcher.request('/lol-gameflow/v1/session');
    const gd = (session && session.gameData) || {};
    if (!gd.gameId) return;
    currentGameId = gd.gameId;
    if (clips) clips.setGameId(gd.gameId);
    const byPuuid = {};
    for (const p of [...(gd.teamOne || []), ...(gd.teamTwo || [])]) {
      const pos = normPos(p.selectedPosition);
      if (p.puuid && pos) byPuuid[p.puuid] = pos;
    }
    const me = (clientWatcher.getState().summoner || {}).puuid;
    if (me && pendingMyPosition && !byPuuid[me]) byPuuid[me] = pendingMyPosition;
    positionHints.add(gd.gameId, { byPuuid });
  } catch (_) { /* pas de session */ }
}

// L'API du jeu donne aussi le poste de chacun (par champion et équipe)
function recordLivePositions(data) {
  if (!currentGameId || liveHintsGameId === currentGameId) return;
  const players = (data.allPlayers || []).filter((p) => p.position);
  if (!players.length) return;
  liveHintsGameId = currentGameId;
  const gameId = currentGameId;
  championCatalog().then((cat) => {
    const byChampion = {};
    for (const p of players) {
      const alias = String(p.rawChampionName || '').split('displayname_')[1];
      const c = Object.values(cat).find((x) => x.alias === alias);
      const pos = normPos(p.position);
      if (c && pos) byChampion[`${p.team === 'CHAOS' ? 200 : 100}:${c.id}`] = pos;
    }
    positionHints.add(gameId, { byChampion });
  }).catch(() => { liveHintsGameId = null; });
}

// ---------- Style de jeu et statistiques ----------
let profileCache = null;
function gamesWithPositions() {
  const det = store.details();
  return store.games().map((g) => (det[g.gameId] && det[g.gameId].position ? { ...g, position: det[g.gameId].position } : g));
}
function championRoles() {
  const map = {};
  for (const c of Object.values(advisor.champions || {})) map[c.id] = c.roles || [];
  if (Object.keys(map).length) store.data.roles = map; // gardé pour le mode hors client
  return Object.keys(map).length ? map : (store.data.roles || {});
}
function ownTier() {
  const solo = (clientWatcher.getState().ranked || {}).solo;
  return solo && solo.tier && solo.tier !== 'NONE' ? solo.tier : null;
}
function currentProfile() {
  if (!profileCache) profileCache = Playstyle.computeProfile(gamesWithPositions(), { details: store.details(), roles: championRoles(), ownTier: ownTier() });
  return profileCache;
}
function statsPayload() {
  return { games: gamesWithPositions(), details: store.details(), lp: store.lp(), roles: championRoles(), ownTier: ownTier(), loadingDetails: detailsRunning };
}
function statsChanged() {
  profileCache = null;
  broadcast('stats:updated', statsPayload());
}

// ---------- Conseils de phase de lane ----------
// Catalogue des champions : liste du client League, sinon Data Dragon (client fermé)
let ddragonCatalog = null;
async function championCatalog() {
  try { const m = await advisor._championMap(); if (Object.keys(m).length) return m; } catch (_) { /* client fermé */ }
  if (ddragonCatalog) return ddragonCatalog;
  const versions = await (await net.fetch('https://ddragon.leagueoflegends.com/api/versions.json')).json();
  const data = await (await net.fetch(`https://ddragon.leagueoflegends.com/cdn/${versions[0]}/data/fr_FR/champion.json`)).json();
  ddragonCatalog = {};
  for (const c of Object.values(data.data || {})) ddragonCatalog[c.key] = { id: Number(c.key), alias: c.id, name: c.name, roles: (c.tags || []).map((t) => t.toLowerCase()) };
  return ddragonCatalog;
}

async function laneAdvice({ myId, oppId, position }) {
  const cat = await championCatalog();
  const me = cat[myId];
  const opp = cat[oppId];
  if (!me || !opp) throw new Error('Champion inconnu.');
  const pos = POSITION_TO_OPGG[position] || 'mid';
  const [mineJson, theirsJson] = await Promise.all([
    opgg.matchupRaw({ alias: me.alias, opponentAlias: opp.alias, position: pos }),
    opgg.matchupRaw({ alias: opp.alias, opponentAlias: me.alias, position: pos }).catch(() => null),
  ]);
  // Ton historique dans ce match-up
  const games = gamesWithPositions();
  const det = store.details();
  const atPos = games.filter((g) => Playstyle.positionOfGame(g) === position);
  const cs10s = atPos.map((g) => det[g.gameId] && det[g.gameId].cs10).filter((x) => x != null);
  const early = Playstyle.srGames(games).map((g) => det[g.gameId] && det[g.gameId].earlyDeaths).filter((x) => x != null);
  const lobby = Playstyle.lobbyRates(games, det)[position];
  const personal = {
    pair: Playstyle.pairRecord(games, det, me.id, opp.id),
    vs: Playstyle.matchupStats(games, det).find((m) => m.opponentId === opp.id) || null,
    earlyDeaths: early.length >= 5 ? early.reduce((a, b) => a + b, 0) / early.length : null,
    myCs10: cs10s.length >= 3 ? cs10s.reduce((a, b) => a + b, 0) / cs10s.length : null,
    lobbyCs: lobby && lobby.players >= 5 ? lobby.cs : null,
    benchCs: Benchmarks.getRates('AUTO', { role: position, ownTier: ownTier() }).rates.cs,
  };
  const advice = LaneCoach.buildAdvice({
    me: { ...me, enName: mineJson.my_champion }, opp: { ...opp, enName: mineJson.opponent_champion }, position,
    mine: mineJson.data || {}, theirs: (theirsJson && theirsJson.data) || {}, personal,
  });
  // Conseils OP.GG (anglais seulement) -> français
  await Promise.all(advice.watch.filter((w) => w.en).map(async (w) => {
    const fr = await translator.toFrench(w.text);
    if (fr) { w.text = fr; w.en = false; w.translated = true; }
  }));
  // Petite build pour la page Match-ups
  const b = await opgg.matchupBuild({ alias: me.alias, opponentAlias: opp.alias, position: pos }).catch(() => null);
  advice.build = b ? { runes: b.runePages[0] || null, core: b.core, boots: b.boots, starter: b.starter, spells: b.spells[0] || null, skills: b.skills } : null;
  return advice;
}

// Conseils automatiques : en sélection (adversaire connu ou deviné) et en partie
// (shared.lane est déclaré avec le reste de l'état partagé, plus bas)
let laneKey = null;
async function autoLane(context, myId, oppId, position) {
  const key = [context, myId, oppId, position].join('|');
  if (!myId || !oppId || !position || key === laneKey) return;
  laneKey = key;
  try {
    shared.lane = { context, advice: await laneAdvice({ myId, oppId, position }) };
    if (laneKey === key) broadcast('lane:advice', shared.lane);
  } catch (e) { console.warn('Conseils de lane', e.message); }
}

// ---------- Récap de fin de partie ----------
let pendingRecap = false;
async function buildRecap(gameId) {
  const puuid = clientWatcher.summoner && clientWatcher.summoner.puuid;
  const { payload, title } = await buildGamePayload(lcu, gameId, coachContext());
  let det = store.details()[gameId];
  if (!det || (det.v || 1) < DETAILS_VERSION) {
    det = (await gameDetailsSummary(clientWatcher, gameId, puuid, positionHints.get(gameId))) || { v: DETAILS_VERSION };
    store.setDetails(gameId, det);
  }
  const game = store.games().find((g) => String(g.gameId) === String(gameId)) || null;
  // Seulement les objectifs qui concernent le poste joué dans cette partie
  const allGoals = settings.get().goals || [];
  const goals = allGoals.filter((goal) => !game || Playstyle.goalAppliesTo(goal, game, det))
    .map((goal) => ({ goal, result: game ? Playstyle.evaluateGoal(goal, game, det) : null }));
  const otherRoleGoals = allGoals.length - goals.length;
  return { gameId, title, payload, details: det, game, goals, otherRoleGoals, at: Date.now() };
}

// Appelé après la mise à jour de l'historique : récap de la partie qui vient de finir
async function maybeAutoRecap(games) {
  if (!pendingRecap || !games.length) return;
  const newest = games[0];
  if (Date.now() - newest.createdAt - newest.duration * 1000 > 30 * 60e3) return; // pas la partie qui vient de finir
  pendingRecap = false;
  if (store.data.lastRecapGameId === newest.gameId || newest.remake) return;
  try {
    shared.recap = await buildRecap(newest.gameId);
    store.data.lastRecapGameId = newest.gameId;
    broadcast('recap', shared.recap);
    statsChanged();
    if (Notification.isSupported()) {
      const p = shared.recap.payload;
      const n = new Notification({ title: `Récap : ${p.partie.resultat} avec ${p.joueur.champion}`, body: `KDA ${p.joueur.kda} · ${p.joueur.cs} CS (${p.joueur.cs_min}/min). Clique pour voir le récap.`, icon: ICON_PATH, silent: true });
      n.on('click', () => { showWindow(); broadcast('recap:open', shared.recap); });
      n.show();
    }
  } catch (e) { console.warn('Récap impossible', e.message); }
}

// ---------- Profils OP.GG des autres joueurs ----------
// Sélection : tes alliés (noms visibles) ; en partie : les 10 joueurs.
const opggPlayers = { data: {}, region: null, running: false, queue: [] };
async function opggRegion() {
  if (opggPlayers.region) return opggPlayers.region;
  try {
    const r = await clientWatcher.request('/riotclient/region-locale');
    opggPlayers.region = String((r && (r.region || r.webRegion)) || '').replace(/\d+$/, '').toUpperCase() || null;
  } catch (_) { opggPlayers.region = null; }
  return opggPlayers.region;
}
function loadOpggPlayers(riotIds) {
  for (const id of riotIds) {
    const k = String(id || '').toLowerCase();
    if (k.includes('#') && !opggPlayers.data[k] && !opggPlayers.queue.includes(id)) opggPlayers.queue.push(id);
  }
  if (opggPlayers.running) return;
  opggPlayers.running = true;
  (async () => {
    const region = await opggRegion();
    while (opggPlayers.queue.length && region) {
      const id = opggPlayers.queue.shift();
      const [gameName, tagLine] = id.split('#');
      try {
        opggPlayers.data[id.toLowerCase()] = await opgg.summonerProfile({ gameName, tagLine, region });
      } catch (e) {
        opggPlayers.data[id.toLowerCase()] = { error: true };
      }
      broadcast('players:opgg', opggPlayers.data);
      await new Promise((r) => setTimeout(r, 250));
    }
  })().finally(() => { opggPlayers.running = false; });
}

// Lit en arrière-plan le détail des parties pas encore analysées (KP, écarts à 10 min…)
let detailsRunning = false;
async function loadMissingDetails() {
  const puuid = clientWatcher.summoner && clientWatcher.summoner.puuid;
  if (detailsRunning || !clientWatcher.connected || !puuid) return;
  detailsRunning = true;
  try {
    const todo = store.missingDetails(Playstyle.SR_QUEUES, 40, DETAILS_VERSION);
    let n = 0;
    for (const g of todo) {
      if (!clientWatcher.connected || shared.champSelect || liveWatcher.status === 'ingame') break; // jamais pendant une sélection ou une partie
      try { store.setDetails(g.gameId, (await gameDetailsSummary(clientWatcher, g.gameId, puuid, positionHints.get(g.gameId))) || { v: DETAILS_VERSION }); } catch (e) {
        console.warn('Détail de partie illisible', e.message);
        store.setDetails(g.gameId, { v: DETAILS_VERSION });
      }
      if (++n % 8 === 0) statsChanged();
      await new Promise((r) => setTimeout(r, 300));
    }
  } finally {
    detailsRunning = false;
    statsChanged();
  }
}

// Redémarre pour installer la mise à jour (refusé pendant une partie)
function installUpdate() {
  if (liveWatcher.status === 'ingame') return { ok: false, error: 'Partie en cours : la mise à jour s\'installera quand tu quitteras l\'app, ou réessaie après la partie.' };
  quitting = true;
  return { ok: updater.installNow() };
}
const display = new DisplayMode(clientWatcher);

// État partagé entre les fenêtres
const shared = {
  lane: null, // conseils de phase de lane du moment
  history: { games: [], rates: historyRates([]), loadedAt: null, error: null },
  champSelect: null,
  playersInfo: {},
  display: { mode: null, label: null, changed: false, error: null }, // mode d'affichage du jeu
  jungleTimers: {}, // campId -> { diedAt: gameTime }
};

function broadcast(channel, payload) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
  overlay.send(channel, payload);
}

// ---------- Fenêtre principale ----------
function createWindow() {
  win = new BrowserWindow({
    width: 1220,
    height: 820,
    minWidth: 940,
    minHeight: 620,
    show: false,
    backgroundColor: '#0a0f17',
    title: 'Rift Pulse',
    icon: ICON_PATH,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
  // Les liens externes s'ouvrent dans le navigateur, pas dans l'app
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith('file:')) { e.preventDefault(); if (/^https:\/\//.test(url)) shell.openExternal(url); }
  });
  win.on('close', (e) => {
    if (!quitting) {
      e.preventDefault();
      win.hide();
      userHidden = true;
    }
  });
}

function showWindow() {
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

// ---------- Zone de notification ----------
function buildTrayMenu() {
  const s = settings.get();
  const status = clientWatcher.connected
    ? (liveWatcher.status === 'ingame' ? '🟢 En partie' : '🟢 Client connecté')
    : '⚪ En attente du client';
  return Menu.buildFromTemplate([
    { label: `Rift Pulse — ${status}`, enabled: false },
    { type: 'separator' },
    { label: 'Afficher', click: () => { userHidden = false; showWindow(); } },
    {
      label: 'Overlay en jeu', type: 'checkbox', checked: s.overlayEnabled, accelerator: HOTKEYS.toggleOverlay,
      click: (item) => settings.set({ overlayEnabled: item.checked }),
    },
    { label: overlay.interactive ? 'Verrouiller l\'overlay' : 'Déverrouiller / déplacer l\'overlay', accelerator: HOTKEYS.unlockOverlay, click: () => overlay.setInteractive(!overlay.interactive) },
    { label: 'Remettre l\'overlay à sa place', click: () => overlay.resetPosition() },
    { type: 'separator' },
    updater.getState().status === 'ready'
      ? { label: `Redémarrer pour installer la v${updater.getState().version}`, click: () => installUpdate() }
      : { label: `Version ${app.getVersion()} — rechercher une mise à jour`, enabled: updater.enabled, click: () => updater.check() },
    { type: 'separator' },
    {
      label: 'Lancer au démarrage de Windows', type: 'checkbox', checked: getAutoStart(),
      click: (item) => { setAutoStart(item.checked); broadcast('autostart', getAutoStart()); },
    },
    { type: 'separator' },
    { label: 'Quitter', click: () => { quitting = true; app.quit(); } },
  ]);
}

function refreshTray() {
  if (tray) tray.setContextMenu(buildTrayMenu());
}

function createTray() {
  tray = new Tray(nativeImage.createFromPath(ICON_PATH).resize({ width: 16, height: 16 }));
  tray.setToolTip('Rift Pulse');
  tray.on('click', () => { userHidden = false; showWindow(); });
  refreshTray();
}

// ---------- Données du client ----------
async function refreshHistory() {
  if (!clientWatcher.connected) return shared.history;
  try {
    const games = await lcu.history(50);
    shared.history = { games, rates: historyRates(games), loadedAt: Date.now(), error: null };
    const puuid = clientWatcher.summoner && clientWatcher.summoner.puuid;
    store.setPlayer(puuid);
    store.mergeGames(games);
    maybeAutoRecap(games);
    advisor._championMap().catch(() => {}).finally(() => { statsChanged(); loadMissingDetails(); });
  } catch (e) {
    shared.history = { ...shared.history, error: e.message };
  }
  broadcast('history:updated', shared.history);
  return shared.history;
}

let champSelectTimer = null;
function startChampSelectPolling() {
  if (champSelectTimer) return;
  const poll = async () => {
    try {
      shared.champSelect = await lcu.champSelect();
      broadcast('champselect', shared.champSelect);
      const meCs = shared.champSelect.myTeam.find((p) => p.isMe);
      if (meCs && normPos(meCs.position)) pendingMyPosition = normPos(meCs.position);
      advisor.update(shared.champSelect).catch(() => {});
      loadOpggPlayers(shared.champSelect.myTeam.filter((p) => !p.isMe && p.name).map((p) => p.name));
      pool.update(shared.champSelect).catch(() => {});
    } catch (_) { /* session pas encore prête */ }
    champSelectTimer = setTimeout(poll, 2000);
  };
  poll();
}
function stopChampSelectPolling() {
  clearTimeout(champSelectTimer);
  champSelectTimer = null;
  if (shared.champSelect) {
    shared.champSelect = null;
    broadcast('champselect', null);
  }
  advisor.reset();
  pool.reset();
  broadcast('builds', advisor.getState());
  broadcast('pool', pool.getState());
}

// Raccourci Ctrl+Maj+B : applique la build proposée (le joueur est dans le client, pas dans l'app)
async function applyBuildFromHotkey() {
  if (!shared.champSelect) return;
  let title = 'Build appliquée ✓';
  let body = '';
  try {
    const st = await advisor.apply();
    const a = st.applied || { done: [], errors: [] };
    body = `${st.input.name}${st.build.opponent ? ` vs ${st.input.opponentName}` : ''} : ${a.done.join(', ') || 'rien'}`;
    if (a.errors.length) { title = 'Build appliquée en partie'; body += `\n${a.errors.join('\n')}`; }
  } catch (e) { title = 'Build non appliquée'; body = e.message; }
  if (Notification.isSupported()) new Notification({ title, body, icon: ICON_PATH, silent: true }).show();
}

// ---------- Version du jeu et objectifs qui existent vraiment ----------
async function refreshPatch() {
  try {
    const v = await clientWatcher.request('/lol-patch/v1/game-version');
    const major = String(v || '').split('.')[0];
    if (major && settings.get().currentPatch !== major) settings.set({ currentPatch: major });
  } catch (_) { /* version inconnue */ }
}

// Fin de partie : on note quels objectifs ont existé (pour masquer ceux qui ont disparu du jeu)
function learnObjectives(data) {
  if (!data || !data.gameData || data.gameData.gameMode !== 'CLASSIC') return;
  const s = settings.get();
  const patch = s.currentPatch || 'inconnu';
  const seen = observeGame(data, effectiveRules(s));
  const all = { ...(s.objectiveStats || {}) };
  const cur = { ...(all[patch] || {}) };
  for (const [key, v] of Object.entries(seen)) {
    const st = cur[key] || { games: 0, kills: 0 };
    cur[key] = { games: st.games + 1, kills: st.kills + (v.killed ? 1 : 0) };
  }
  all[patch] = cur;
  settings.set({ objectiveStats: all });
}

let loadingPlayers = false;
async function loadPlayersInfo() {
  if (!clientWatcher.connected || loadingPlayers) return;
  loadingPlayers = true;
  try {
    shared.playersInfo = await lcu.loadGamePlayers(liveWatcher.lastData);
    broadcast('players:info', shared.playersInfo);
  } catch (_) { /* rangs indisponibles */ }
  loadingPlayers = false;
}

// ---------- Timers de jungle ----------
function currentGameTime() {
  const d = liveWatcher.lastData;
  return d && d.gameData ? d.gameData.gameTime : null;
}

function toggleCamp(id) {
  const camp = JUNGLE_CAMPS.find((c) => c.id === id);
  const t = currentGameTime();
  if (!camp || t == null) return shared.jungleTimers;
  const running = shared.jungleTimers[id] && shared.jungleTimers[id].diedAt + camp.respawn > t;
  shared.jungleTimers = { ...shared.jungleTimers };
  if (running) delete shared.jungleTimers[id];
  else shared.jungleTimers[id] = { diedAt: t };
  broadcast('jungle:timers', shared.jungleTimers);
  return shared.jungleTimers;
}

function registerHotkeys() {
  globalShortcut.unregisterAll();
  hotkeyFailures = [];
  const reg = (acc, fn) => {
    try {
      if (!globalShortcut.register(acc, fn)) { hotkeyFailures.push(acc); console.warn('Raccourci déjà pris :', acc); }
    } catch (e) { hotkeyFailures.push(acc); console.warn('Raccourci invalide :', acc, e.message); }
  };
  reg(HOTKEYS.toggleOverlay, () => settings.set({ overlayEnabled: !settings.get().overlayEnabled }));
  reg(HOTKEYS.unlockOverlay, () => overlay.setInteractive(!overlay.interactive));
  for (const c of JUNGLE_CAMPS) reg(HOTKEYS.camp(c.hotkey), () => toggleCamp(c.id));
  reg(HOTKEYS.applyBuild, applyBuildFromHotkey);
  broadcast('hotkeys', hotkeysState());
}
function hotkeysState() {
  const h = currentHotkeys();
  return {
    toggleOverlay: h.toggleOverlay, unlockOverlay: h.unlockOverlay, applyBuild: h.applyBuild, campModifier: h.campModifier,
    camps: JUNGLE_CAMPS.map((c) => ({ id: c.id, label: c.label, key: HOTKEYS.camp(c.hotkey) })),
    failed: hotkeyFailures, defaults: DEFAULT_HOTKEYS,
  };
}

// ---------- Mode d'affichage du jeu (nécessaire pour voir l'overlay) ----------
function setDisplayState(patch) {
  shared.display = { ...shared.display, ...patch };
  shared.display.label = MODE_LABELS[shared.display.mode] || null;
  broadcast('display:mode', shared.display);
}

async function checkDisplayMode() {
  if (!clientWatcher.connected) return shared.display;
  const mode = await display.get().catch(() => null);
  setDisplayState({ mode, error: null });
  const s = settings.get();
  if (mode != null && mode !== BORDERLESS && s.autoBorderless) {
    return applyBorderless(mode);
  }
  return shared.display;
}

async function applyBorderless(previous = shared.display.mode) {
  const ok = await display.set(BORDERLESS);
  if (ok) {
    if (previous != null && previous !== BORDERLESS) settings.set({ previousWindowMode: previous });
    setDisplayState({ mode: BORDERLESS, changed: true, error: null });
  } else {
    setDisplayState({ error: 'Impossible de modifier le mode d\'affichage automatiquement.' });
  }
  return shared.display;
}

async function restoreWindowMode() {
  const prev = settings.get().previousWindowMode;
  if (prev == null) return shared.display;
  if (await display.set(prev)) setDisplayState({ mode: prev, changed: false, error: null });
  return shared.display;
}

// ---------- Coach IA ----------
let coachExport = null;
let coachProject = null;
function projectContext() {
  const c = coachContext();
  return { games: c.history.games, details: c.history.details, goals: c.goals, rankLabel: c.rankLabel, account: c.account, roles: championRoles() };
}
// Le profil du projet Claude suit tes parties : régénéré à chaque export
function refreshProjectProfile() {
  if (coachProject && coachProject.status(coachContext().account).exists) coachProject.generate(projectContext()).catch(() => {});
}

// ---------- Clips vidéo des moments clés ----------
let clips = null;
const moments = new MomentDetector();

// ---------- Rappels en jeu (overlay) ----------
const reminders = new ReminderEngine();
let itemStatic = null;
let itemStaticLoading = false;
function pushReminders(data) {
  if ((settings.get().overlaySections || {}).reminders === false) return;
  // Données des objets (Data Dragon), chargées au premier besoin
  if (!itemStatic && !itemStaticLoading) { itemStaticLoading = true; loadStatic().then((st) => { itemStatic = st; }).catch(() => {}).finally(() => { itemStaticLoading = false; }); }
  const list = reminders.update(withRealtime(data), {
    itemInfo: (id) => (itemStatic && itemStatic.itemInfo ? itemStatic.itemInfo[id] : null),
    laneAdvice: shared.lane && shared.lane.advice,
    goals: settings.get().goals || [],
  });
  for (const r of list) overlay.send('overlay:reminder', r);
}
function clipSettings() {
  const c = settings.get().clips || {};
  return { ...DEFAULTS.clips, ...c, moments: { ...DEFAULTS.clips.moments, ...(c.moments || {}) } };
}
function createClipRecorder() {
  clips = new ClipRecorder({
    baseDir: path.join(app.getPath('documents'), 'Rift Pulse', 'Clips'),
    tmpDir: path.join(app.getPath('temp'), 'rift-pulse-clips'),
    getSettings: clipSettings,
    getDisplay: () => {
      const d = screen.getPrimaryDisplay();
      const f = d.scaleFactor || 1;
      return { x: Math.round(d.bounds.x * f), y: Math.round(d.bounds.y * f), width: Math.round(d.bounds.width * f), height: Math.round(d.bounds.height * f) };
    },
  });
  clips.on('status', () => broadcast('clips:status', clipsStatus()));
  clips.on('clip', (c) => { broadcast('clips:new', c); broadcast('clips:status', clipsStatus()); });
  clips.on('warn', (w) => logger.write('AVERT', 'clips', w));
}
function clipsStatus() {
  if (!clips) return { available: false, status: { state: 'idle', message: '' }, usage: { games: 0, clips: 0, bytes: 0 } };
  return { available: clips.available(), status: clips.status, usage: clips.usage(), dir: clips.opts.baseDir, recordingClips: clips.session ? clips.session.clips.length : 0 };
}
function startClips(data) {
  if (!clips || !clipSettings().enabled || clips.proc || clips.status.state === 'starting') return;
  moments.reset();
  const me = data && findMe(data);
  clips.start({ gameId: currentGameId, champion: me ? me.championName : null }).catch((e) => clips.emit('warn', e.message));
}
// Rattache les clips à la partie : numéro donné par le client en fin de partie
async function linkClipsToGame() {
  if (!clips) return;
  if (currentGameId) { clips.setGameId(currentGameId); return; }
  try {
    const eog = await clientWatcher.request('/lol-end-of-game/v1/eog-stats-block');
    if (eog && eog.gameId) clips.setGameId(eog.gameId);
  } catch (_) { /* pas de récap de fin de partie */ }
}
// Clips d'une partie de l'historique (par numéro de partie, sinon par l'heure)
function clipsForGame(gameId) {
  if (!clips) return null;
  const direct = clips.forGame(gameId);
  if (direct) return direct;
  const g = store.games().find((x) => String(x.gameId) === String(gameId));
  if (!g || !g.createdAt) return null;
  const end = g.createdAt + (g.duration || 0) * 1000 + 10 * 60000;
  // Par l'heure : une séance sans numéro, ou avec un numéro qui ne correspond à aucune autre partie connue
  const known = new Set(store.games().map((x) => String(x.gameId)));
  return clips.listSessions().find((sess) => (!sess.gameId || !known.has(String(sess.gameId)))
    && sess.startedAt >= g.createdAt - 5 * 60000 && sess.startedAt <= end) || null;
}
function coachContext() {
  const st = clientWatcher.getState();
  const solo = st.ranked && st.ranked.solo;
  const rankLabel = solo && solo.tier && solo.tier !== 'NONE'
    ? `${TIER_LABELS[solo.tier] || solo.tier}${['MASTER', 'GRANDMASTER', 'CHALLENGER'].includes(solo.tier) ? '' : ' ' + solo.division} (${solo.leaguePoints} LP)`
    : null;
  const sm = st.summoner || {};
  const account = sm.gameName ? `${sm.gameName}#${sm.tagLine || ''}`.replace(/#$/, '') : (sm.displayName || null);
  return { puuid: sm.puuid, account, ownTier: solo && solo.tier !== 'NONE' ? solo.tier : null, rankLabel, mine: shared.history.rates, hints: (id) => positionHints.get(id),
    history: { games: gamesWithPositions(), details: store.details() }, goals: settings.get().goals || [] };
}

let lastGameData = null;
// ---------- Branchements ----------
function wireWatchers() {
  clientWatcher.on('connected', (state) => {
    broadcast('client:state', state);
    if (state.ranked) store.addLp(state.ranked.solo);
    userHidden = false;
    showWindow();
    refreshTray();
    refreshHistory();
    checkDisplayMode();
    advisor.champions = null; // liste des champions relue (nouveau patch, nouveau champion)
    refreshPatch();
  });
  clientWatcher.on('phase', ({ phase, previous }) => {
    broadcast('client:state', clientWatcher.getState());
    refreshTray();
    if (phase === 'ChampSelect') {
      startChampSelectPolling();
      if (!userHidden) showWindow();
    } else stopChampSelectPolling();
    if (phase === 'InProgress' || phase === 'GameStart') { loadPlayersInfo(); recordSessionPositions(); }
    if (phase === 'Lobby' || phase === 'None') { pendingMyPosition = null; currentGameId = null; }
    if (phase === 'EndOfGame' || (previous === 'InProgress' && phase !== 'InProgress')) setTimeout(refreshHistory, 3000);
    if (phase === 'EndOfGame') linkClipsToGame();
  });
  clientWatcher.on('profile', (state) => {
    broadcast('client:state', state);
    if (state.ranked) store.addLp(state.ranked.solo);
  });
  clientWatcher.on('disconnected', () => {
    broadcast('client:state', clientWatcher.getState());
    stopChampSelectPolling();
    refreshTray();
    if (liveWatcher.status === 'none' && !FORCE_SHOW && win) win.hide();
  });

  liveWatcher.on('status', ({ status, previous }) => {
    if (status === 'none' && previous === 'ingame') { learnObjectives(lastGameData); pendingRecap = true; }
    if (status === 'none') lastGameData = null;
    broadcast('game:status', status);
    refreshTray();
    overlay.update(status === 'ingame');
    if (status === 'ingame') {
      startClips(liveWatcher.lastData);
      if (!userHidden) showWindow();
      loadPlayersInfo();
      const d = liveWatcher.lastData;
      const meP = d && findMe(d);
      if (d) loadOpggPlayers(d.allPlayers.filter((p) => p !== meP && !p.isBot && p.riotId).map((p) => p.riotId));
    }
    if (status === 'none') {
      reminders.reset();
      if (clips && clips.proc) clips.stop().then(() => broadcast('clips:status', clipsStatus())).catch(() => {});
      if (shared.lane && shared.lane.context === 'ingame') { shared.lane = null; laneKey = null; broadcast('lane:advice', null); }
      shared.jungleTimers = {};
      csEstimator.reset();
      shared.playersInfo = {};
      lcu.resetGame();
      broadcast('jungle:timers', shared.jungleTimers);
      broadcast('players:info', shared.playersInfo);
    }
  });
  liveWatcher.on('data', (data) => {
    lastGameData = data;
    recordLivePositions(data);
    try { pushReminders(data); } catch (e) { logger.write('AVERT', 'rappels', e.message); }
    // Moments à filmer (heure de jeu → heure réelle)
    if (clips && clips.proc) {
      const cs = clipSettings();
      if (clips.session && !clips.session.champion) { const meC = findMe(data); if (meC) clips.setChampion(meC.championName); }
      if (clips.session && !clips.session.gameId) { if (currentGameId) clips.setGameId(currentGameId); else if (!recordSessionPositions.pending) { recordSessionPositions.pending = true; recordSessionPositions().finally(() => { recordSessionPositions.pending = false; }); } }
      for (const m of moments.update(data, cs)) {
        const at = Date.now() - (data.gameData.gameTime - m.gameTime) * 1000;
        clips.clip({ ...m, at });
      }
    } else if (clips && liveWatcher.status === 'ingame') startClips(data);
    if (!shared.lane || shared.lane.context !== 'ingame') {
      const meP = findMe(data);
      const oppP = meP && meP.position ? data.allPlayers.find((p) => p.team !== meP.team && p.position === meP.position) : null;
      const alias = (p) => String(p.rawChampionName || '').split('displayname_')[1];
      if (meP && oppP) {
        championCatalog().then((cat) => {
          const byAlias = (a) => Object.values(cat).find((c) => c.alias === a);
          const a = byAlias(alias(meP)); const b = byAlias(alias(oppP));
          if (a && b) autoLane('ingame', a.id, b.id, meP.position);
        }).catch(() => {});
      }
    }
    const me = findMe(data);
    if (me && me.scores) csEstimator.onOfficial(me.scores.creepScore);
    csEstimator.onGold(data.activePlayer && data.activePlayer.currentGold, data.gameData.gameTime);
    broadcast('game:data', withRealtime(data));
    // Rangs pas encore chargés (client connecté après le début de la partie)
    if (clientWatcher.connected && !Object.keys(shared.playersInfo).length && !loadingPlayers && Math.floor(data.gameData.gameTime) % 15 === 0) loadPlayersInfo();
  });

  // 4 fois par seconde : or du joueur + CS estimés en temps réel
  liveWatcher.on('tick', ({ gold, gameTime }) => {
    csEstimator.onGold(gold, gameTime);
    broadcast('game:tick', { gold, gameTime, cs: csEstimator.value, csOfficial: csEstimator.official, csEstimated: csEstimator.estimated });
  });

  let lastHotkeys = JSON.stringify(currentHotkeys());
  settings.on('change', (s) => {
    broadcast('settings', s);
    const hk = JSON.stringify(currentHotkeys());
    if (hk !== lastHotkeys) { lastHotkeys = hk; registerHotkeys(); }
    overlay.setScale(s.overlayScale || 1);
    overlay.update(liveWatcher.status === 'ingame');
    refreshTray();
  });
  overlay.onInteractiveChange = refreshTray;

  clientWatcher.start();
  liveWatcher.start();
}

// ---------- IPC ----------
ipcMain.handle('app:get-state', () => ({
  client: clientWatcher.getState(),
  gameStatus: liveWatcher.status,
  gameData: liveWatcher.lastData ? withRealtime(liveWatcher.lastData) : null,
  alwaysOnTop: win ? win.isAlwaysOnTop() : false,
  mock: MOCK,
  settings: settings.get(),
  history: shared.history,
  champSelect: shared.champSelect,
  playersInfo: shared.playersInfo,
  jungleTimers: shared.jungleTimers,
  overlayInteractive: overlay.interactive,
  autoStart: getAutoStart(),
  display: shared.display,
  packaged: app.isPackaged,
  builds: advisor.getState(),
  pool: pool.getState(),
  opggPlayers: opggPlayers.data,
  recap: shared.recap || null,
  lane: shared.lane || null,
  update: updater.getState(),
  hotkeys: hotkeysState(),
}));
ipcMain.handle('app:set-always-on-top', (_e, value) => {
  if (win) win.setAlwaysOnTop(Boolean(value), 'screen-saver');
  return win ? win.isAlwaysOnTop() : false;
});
ipcMain.handle('autostart:set', (_e, v) => setAutoStart(v));
ipcMain.handle('update:check', () => updater.check());
ipcMain.handle('update:install', () => installUpdate());
ipcMain.handle('stats:get', () => statsPayload());
ipcMain.handle('translator:status', () => translator.status());
ipcMain.handle('translator:reset', () => { translator.resetQuota(); return translator.status(); });
ipcMain.handle('lane:advice', async (_e, q) => { try { return { ok: true, advice: await laneAdvice(q || {}) }; } catch (e) { return { ok: false, error: e.message }; } });
ipcMain.handle('lane:champions', async () => {
  try {
    const seen = new Set(); // un champion = une entrée
    const list = Object.values(await championCatalog()).filter((c) => !seen.has(c.name) && seen.add(c.name))
      .map((c) => ({ id: c.id, name: c.name, alias: c.alias })).sort((a, b) => a.name.localeCompare(b.name, 'fr'));
    return { ok: true, list };
  } catch (e) { return { ok: false, error: e.message }; }
});
ipcMain.handle('recap:for-game', async (_e, gameId) => {
  try {
    if (!clientWatcher.connected) throw new Error('Le client League doit être ouvert pour lire le détail de la partie.');
    return { ok: true, recap: await buildRecap(gameId) };
  } catch (e) { return { ok: false, error: e.message }; }
});
ipcMain.handle('recap:dismiss', () => { shared.recap = null; return true; });
// Journal d'erreurs : erreurs des fenêtres + export
ipcMain.on('log:renderer', (e, level, msg) => logger.write(level === 'error' ? 'ERREUR' : 'AVERT', 'fenêtre', String(msg).slice(0, 2000)));
ipcMain.handle('log:export', () => {
  const file = logger.exportTo(path.join(app.getPath('documents'), 'Rift Pulse'));
  shell.showItemInFolder(file);
  return file;
});
ipcMain.handle('stats:pool-for-position', async (_e, position) => {
  try { return { ok: true, list: await pool.forPosition(position) }; } catch (e) { return { ok: false, error: e.message }; }
});
ipcMain.handle('pool:hover-ban', async (_e, id) => { try { return { ok: true, state: await pool.hoverBan(Number(id)) }; } catch (e) { return { ok: false, error: e.message }; } });
ipcMain.handle('pool:hover', async (_e, id) => { try { return { ok: true, state: await pool.hover(Number(id)) }; } catch (e) { return { ok: false, error: e.message }; } });
ipcMain.handle('builds:apply', async (_e, opts) => { try { return { ok: true, state: await advisor.apply(opts || {}) }; } catch (e) { return { ok: false, error: e.message }; } });
ipcMain.handle('builds:select-page', (_e, i) => advisor.selectPage(Number(i) || 0));
ipcMain.handle('builds:override', async (_e, o) => {
  const st = await advisor.setOverride(o || {});
  pool.lastKey = null;
  if (shared.champSelect) pool.update(shared.champSelect).catch(() => {});
  return st;
});
ipcMain.handle('coach:list', () => ({ dir: coachExport.dir, files: coachExport.list(), chatMessage: CHAT_MESSAGE }));
ipcMain.handle('coach:export-game', async (_e, gameId) => {
  try {
    if (!clientWatcher.connected) throw new Error('Le client League doit être ouvert pour lire le détail de la partie.');
    // Détail de la partie à jour (poste, écarts à 10 min) pour la comparaison avec tes moyennes
    const puuid = (clientWatcher.getState().summoner || {}).puuid;
    const det = store.details()[gameId];
    if (puuid && (!det || (det.v || 1) < DETAILS_VERSION)) {
      try { store.setDetails(gameId, (await gameDetailsSummary(clientWatcher, gameId, puuid, positionHints.get(gameId))) || { v: DETAILS_VERSION }); } catch (_) { /* partie illisible */ }
    }
    const { payload, title } = await buildGamePayload(lcu, gameId, coachContext());
    const sess = clipsForGame(gameId);
    if (sess) payload.clips_video = { dossier: sess.dir, clips: sess.clips.map((c) => ({ fichier: c.file, heure_de_jeu: c.gameTime != null ? `${Math.floor(c.gameTime / 60)}:${String(Math.floor(c.gameTime % 60)).padStart(2, '0')}` : null, moment: c.label, duree_s: c.seconds })) };
    const res = coachExport.save({ title, payload, kind: 'partie' });
    refreshProjectProfile();
    return { ok: true, ...res, clips: sess ? { dir: sess.dir, count: sess.clips.length } : null };
  } catch (e) { return { ok: false, error: e.message }; }
});
ipcMain.handle('coach:export-trends', async (_e, groupKey) => {
  try {
    if (!shared.history.games.length) throw new Error('Historique vide : ouvre le client League pour le charger.');
    const puuid = (clientWatcher.getState().summoner || {}).puuid;
    const games = gamesWithPositions();
    // Les 20 parties exportées ont besoin de leur poste vérifié (détail lu si besoin)
    if (clientWatcher.connected && puuid) {
      const det = store.details();
      const todo = groupGames(games, groupKey).filter((g) => !g.remake).slice(0, 20)
        .filter((g) => Playstyle.SR_QUEUES.includes(g.queueId) && (!det[g.gameId] || (det[g.gameId].v || 1) < DETAILS_VERSION));
      for (const g of todo) {
        try { store.setDetails(g.gameId, (await gameDetailsSummary(clientWatcher, g.gameId, puuid, positionHints.get(g.gameId))) || { v: DETAILS_VERSION }); } catch (_) { /* partie illisible */ }
      }
      if (todo.length) statsChanged();
    }
    const { payload, title } = await buildTrendsPayload(gamesWithPositions(), groupKey, coachContext());
    const res = coachExport.save({ title, payload, kind: 'tendances' });
    refreshProjectProfile();
    return { ok: true, ...res };
  } catch (e) { return { ok: false, error: e.message }; }
});
ipcMain.handle('coach:read', (_e, name) => { try { return { ok: true, ...coachExport.read(name) }; } catch (e) { return { ok: false, error: e.message }; } });
// Copie tout le contenu (à coller dans claude.ai) ou seulement le petit message
ipcMain.handle('coach:copy', (_e, name) => {
  try { clipboard.writeText(coachExport.read(name).content); return { ok: true }; } catch (e) { return { ok: false, error: e.message }; }
});
ipcMain.handle('coach:copy-message', () => { clipboard.writeText(CHAT_MESSAGE); return true; });
// Ouvre l'Explorateur avec le fichier sélectionné (pour le glisser dans claude.ai)
ipcMain.handle('coach:show', (_e, name) => {
  try { shell.showItemInFolder(coachExport.read(name).file); return { ok: true }; } catch (e) { return { ok: false, error: e.message }; }
});
ipcMain.handle('coach:open-folder', () => { fs.mkdirSync(coachExport.dir, { recursive: true }); shell.openPath(coachExport.dir); });
ipcMain.handle('coach:delete', (_e, name) => { try { coachExport.remove(name); } catch (_) { /* déjà supprimé */ } return coachExport.list(); });
ipcMain.handle('coach:open-claude', () => shell.openExternal('https://claude.ai/new'));
ipcMain.handle('app:open-external', (_e, url) => { if (/^https:\/\//.test(url)) shell.openExternal(url); });
ipcMain.handle('display:borderless', () => applyBorderless());
ipcMain.handle('display:auto', async (_e, enabled) => {
  settings.set({ autoBorderless: Boolean(enabled) });
  return enabled ? checkDisplayMode() : restoreWindowMode();
});
ipcMain.handle('settings:set', (_e, patch) => settings.set(patch || {}));
ipcMain.handle('clips:status', () => clipsStatus());
ipcMain.handle('project:status', () => (coachProject ? { ...coachProject.status(coachContext().account), account: coachContext().account } : { exists: false }));
ipcMain.handle('project:generate', async () => {
  try { return { ok: true, ...(await coachProject.generate(projectContext())) }; } catch (e) { return { ok: false, error: e.message }; }
});
ipcMain.handle('project:copy-instructions', () => { clipboard.writeText(coachProject.instructions()); return true; });
ipcMain.handle('project:show-profile', async () => {
  const account = coachContext().account;
  if (!coachProject.status(account).exists) await coachProject.generate(projectContext());
  shell.showItemInFolder(coachProject.status(account).profile); return true;
});
ipcMain.handle('clipboard:read', () => clipboard.readText());
ipcMain.handle('clips:for-game', (_e, gameId) => clipsForGame(gameId));
ipcMain.handle('clips:set', (_e, patch) => {
  const cur = clipSettings();
  const next = { ...cur, ...(patch || {}), moments: { ...cur.moments, ...((patch || {}).moments || {}) } };
  settings.set({ clips: next });
  if (!next.enabled && clips && clips.proc) clips.stop().catch(() => {});
  if (next.enabled && liveWatcher.status === 'ingame') startClips(liveWatcher.lastData);
  if (clips) clips.enforceLimit();
  return clipsStatus();
});
ipcMain.handle('clips:play', (_e, dir, file) => {
  const full = path.join(dir, file);
  if (!clips || !path.resolve(full).startsWith(path.resolve(clips.opts.baseDir))) return false;
  shell.openPath(full); return true;
});
ipcMain.handle('clips:show', (_e, dir, file) => {
  if (!clips || !path.resolve(dir).startsWith(path.resolve(clips.opts.baseDir))) return false;
  if (file) shell.showItemInFolder(path.join(dir, file)); else { fs.mkdirSync(dir, { recursive: true }); shell.openPath(dir); }
  return true;
});
ipcMain.handle('clips:open-folder', () => { if (!clips) return false; fs.mkdirSync(clips.opts.baseDir, { recursive: true }); shell.openPath(clips.opts.baseDir); return true; });
ipcMain.handle('history:refresh', () => refreshHistory());
ipcMain.handle('jungle:toggle', (_e, id) => toggleCamp(id));
ipcMain.handle('overlay:set-interactive', (_e, v) => overlay.setInteractive(v));
ipcMain.handle('overlay:reset-position', () => overlay.resetPosition());

// Double-clic sur l'icône alors que l'app tourne déjà : on affiche la fenêtre
app.on('second-instance', () => { userHidden = false; showWindow(); });
app.on('before-quit', () => { quitting = true; });
app.on('will-quit', () => globalShortcut.unregisterAll());
app.on('window-all-closed', (e) => e.preventDefault());

app.whenReady().then(() => {
  // Exports pour Claude : Documents\Rift Pulse\Analyses
  advisor.on('state', (st) => {
    broadcast('builds', st);
    const i = st.input;
    const POS = { top: 'TOP', jungle: 'JUNGLE', mid: 'MIDDLE', adc: 'BOTTOM', support: 'UTILITY' };
    if (i && i.opponentId) autoLane('champselect', i.championId, i.opponentId, POS[i.position]);
  });
  pool.on('state', (st) => broadcast('pool', st));
  updater.on('state', (st) => { broadcast('update:state', st); refreshTray(); });
  updater.on('ready', (version) => {
    if (Notification.isSupported()) {
      const n = new Notification({ title: `Rift Pulse ${version} est prêt`, body: 'Il s\'installera quand tu quitteras l\'app. Clique ici pour redémarrer maintenant.', icon: ICON_PATH, silent: true });
      n.on('click', () => installUpdate());
      n.show();
    }
  });
  updater.start();
  coachExport = new CoachExport(path.join(app.getPath('documents'), 'Rift Pulse', 'Analyses'));
  coachProject = new CoachProject(path.join(app.getPath('documents'), 'Rift Pulse', 'Projet Claude'));
  createClipRecorder();
  // L'ancienne version stockait une clé API Anthropic : on la supprime, elle ne sert plus
  try { fs.unlinkSync(path.join(app.getPath('userData'), 'coach-key.bin')); } catch (_) { /* pas de clé */ }
  createWindow();
  overlay.create();
  createTray();
  registerHotkeys();
  wireWatchers();
  // Version installée, premier lancement : démarrage automatique avec Windows activé
  if (app.isPackaged && !settings.get().autoStartConfigured) {
    setAutoStart(true);
    settings.set({ autoStartConfigured: true });
  }
  // Ouvert à la main (icône du Bureau) : on montre la fenêtre.
  // Ouvert par Windows au démarrage : on attend le client League en silence.
  if (FORCE_SHOW || !STARTED_HIDDEN) win.once('ready-to-show', showWindow);
});
