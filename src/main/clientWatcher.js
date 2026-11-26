// Détection du client League of Legends (LCU) et lecture de ses infos.
// Le client expose une API locale HTTPS protégée par un mot de passe que l'on
// récupère soit dans la ligne de commande du process LeagueClientUx, soit
// dans le fichier "lockfile" du dossier d'installation.

const { execFile } = require('child_process');
const EventEmitter = require('events');
const fs = require('fs');
const path = require('path');
const https = require('https');
const http = require('http');

const insecureAgent = new https.Agent({ rejectUnauthorized: false, keepAlive: true });

const DEFAULT_INSTALL_DIRS = {
  win32: [
    'C:\\Riot Games\\League of Legends',
    'D:\\Riot Games\\League of Legends',
    'E:\\Riot Games\\League of Legends',
    'C:\\Program Files\\Riot Games\\League of Legends',
  ],
  darwin: ['/Applications/League of Legends.app/Contents/LoL'],
  linux: [],
};

function run(cmd, args, timeout = 5000) {
  return new Promise((resolve) => {
    execFile(cmd, args, { timeout, windowsHide: true, maxBuffer: 1024 * 1024 }, (err, stdout) => {
      resolve(err ? '' : String(stdout));
    });
  });
}

function parseCommandLine(cmdline) {
  if (!cmdline) return null;
  const port = cmdline.match(/--app-port=(\d+)/);
  const token = cmdline.match(/--remoting-auth-token=([^"\s]+)/);
  const dir = cmdline.match(/--install-directory=([^"]+?)(?:"|\s--|$)/);
  const pid = cmdline.match(/--app-pid=(\d+)/);
  if (!port || !token) return null;
  return {
    port: Number(port[1]),
    token: token[1],
    installDir: dir ? dir[1].trim() : null,
    pid: pid ? Number(pid[1]) : null,
  };
}

function parseLockfile(content) {
  // Format : name:pid:port:password:protocol
  const parts = String(content).trim().split(':');
  if (parts.length < 5) return null;
  return { pid: Number(parts[1]), port: Number(parts[2]), token: parts[3], protocol: parts[4] };
}

// Test rapide (peu coûteux) : le process tourne-t-il ?
async function isClientRunning() {
  if (process.platform === 'win32') {
    const out = await run('tasklist', ['/FI', 'IMAGENAME eq LeagueClientUx.exe', '/NH', '/FO', 'CSV']);
    return out.toLowerCase().includes('leagueclientux.exe');
  }
  if (process.platform === 'darwin') {
    const out = await run('pgrep', ['-f', 'LeagueClientUx']);
    return out.trim().length > 0;
  }
  return false;
}

// Récupération des identifiants (plus coûteux, fait seulement à la détection)
async function readCredentials(extraDirs = []) {
  let cmdline = '';
  if (process.platform === 'win32') {
    cmdline = await run('powershell.exe', [
      '-NoProfile', '-NonInteractive', '-Command',
      "Get-CimInstance Win32_Process -Filter \"Name='LeagueClientUx.exe'\" | Select-Object -ExpandProperty CommandLine",
    ], 8000);
    if (!cmdline.trim()) {
      // Fallback WMIC (anciens Windows)
      cmdline = await run('wmic', ['PROCESS', 'WHERE', "name='LeagueClientUx.exe'", 'GET', 'commandline']);
    }
  } else if (process.platform === 'darwin') {
    cmdline = await run('ps', ['-A', '-o', 'args']);
    cmdline = cmdline.split('\n').find((l) => l.includes('LeagueClientUx')) || '';
  }

  const fromCmd = parseCommandLine(cmdline);
  if (fromCmd) return fromCmd;

  const dirs = [...extraDirs, ...(DEFAULT_INSTALL_DIRS[process.platform] || [])];
  for (const dir of dirs) {
    try {
      const lock = parseLockfile(fs.readFileSync(path.join(dir, 'lockfile'), 'utf8'));
      if (lock) return { ...lock, installDir: dir };
    } catch (_) { /* pas de lockfile ici */ }
  }
  return null;
}

function lcuRequest(creds, urlPath, timeout = 3000, { method = 'GET', body: payload } = {}) {
  // creds.baseUrl : mode démo (faux client en HTTP, sans mot de passe)
  const url = creds.baseUrl ? new URL(urlPath, creds.baseUrl) : null;
  const lib = url && url.protocol === 'http:' ? http : https;
  return new Promise((resolve, reject) => {
    const data = payload !== undefined ? JSON.stringify(payload) : null;
    const options = {
      method,
      timeout,
      headers: {
        ...(creds.token ? { Authorization: 'Basic ' + Buffer.from(`riot:${creds.token}`).toString('base64') } : {}),
        Accept: 'application/json',
        ...(data ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) } : {}),
      },
    };
    const onResponse = (res) => {
      let body = '';
      res.on('data', (c) => { body += c; });
      res.on('end', () => {
        if (res.statusCode < 200 || res.statusCode >= 300) {
          const err = new Error(`LCU ${urlPath} -> HTTP ${res.statusCode}`);
          err.status = res.statusCode;
          return reject(err);
        }
        try { resolve(body ? JSON.parse(body) : null); } catch (e) { reject(e); }
      });
    };
    const req = url
      ? lib.request(url, options, onResponse)
      : https.request({ host: '127.0.0.1', port: creds.port, path: urlPath, agent: insecureAgent, ...options }, onResponse);
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', reject);
    req.end(data || undefined);
  });
}

class ClientWatcher extends EventEmitter {
  constructor({ interval = 3000, extraDirs = [], mockUrl = null } = {}) {
    super();
    this.mockUrl = mockUrl;
    this.interval = interval;
    this.extraDirs = extraDirs;
    this.creds = null;
    this.connected = false;
    this.phase = null;
    this.summoner = null;
    this.ranked = null;
    this._timer = null;
    this._busy = false;
  }

  start() {
    if (this._timer) return;
    const loop = async () => {
      if (!this._busy) {
        this._busy = true;
        try { await this._tick(); } catch (e) { this.emit('error', e); }
        this._busy = false;
      }
      this._timer = setTimeout(loop, this.interval);
    };
    loop();
  }

  stop() {
    clearTimeout(this._timer);
    this._timer = null;
  }

  getState() {
    return { connected: this.connected, phase: this.phase, summoner: this.summoner, ranked: this.ranked };
  }

  // Requête LCU publique (null si le client n'est pas connecté)
  async request(urlPath, timeout, opts) {
    if (!this.creds) throw new Error('Client non connecté');
    return lcuRequest(this.creds, urlPath, timeout, opts);
  }

  async _tick() {
    const running = this.mockUrl ? true : await isClientRunning();
    if (!running) {
      if (this.connected) this._setDisconnected();
      this.creds = null;
      return;
    }

    if (!this.creds) this.creds = this.mockUrl ? { baseUrl: this.mockUrl } : await readCredentials(this.extraDirs);
    if (!this.creds) return; // le client démarre encore

    try {
      const phase = await lcuRequest(this.creds, '/lol-gameflow/v1/gameflow-phase');
      if (!this.connected) {
        this.connected = true;
        await this._refreshProfile();
        this.emit('connected', this.getState());
      }
      if (phase !== this.phase) {
        const previous = this.phase;
        this.phase = phase;
        this.emit('phase', { phase, previous });
        // Les LP / le rang changent après une partie
        if (previous === 'EndOfGame' || previous === 'PreEndOfGame') await this._refreshProfile(true);
      }
    } catch (e) {
      // Identifiants périmés (client redémarré) ou client pas encore prêt
      this.creds = null;
      if (this.connected) this._setDisconnected();
    }
  }

  async _refreshProfile(emit = false) {
    try {
      this.summoner = await lcuRequest(this.creds, '/lol-summoner/v1/current-summoner');
    } catch (_) { /* summoner indisponible pendant le login */ }
    try {
      const stats = await lcuRequest(this.creds, '/lol-ranked/v1/current-ranked-stats');
      const q = (stats && stats.queueMap) || {};
      this.ranked = {
        solo: q.RANKED_SOLO_5x5 || null,
        flex: q.RANKED_FLEX_SR || null,
      };
    } catch (_) { this.ranked = null; }
    if (emit) this.emit('profile', this.getState());
  }

  _setDisconnected() {
    this.connected = false;
    this.phase = null;
    this.summoner = null;
    this.ranked = null;
    this.emit('disconnected');
  }
}

module.exports = { ClientWatcher, parseCommandLine, parseLockfile, lcuRequest };
