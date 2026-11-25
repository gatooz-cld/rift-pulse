// Lecture de la "Live Client Data API" officielle de Riot.
// Pendant une partie, le jeu expose https://127.0.0.1:2999/liveclientdata/*
// (certificat auto-signé, aucune clé API nécessaire).

const EventEmitter = require('events');
const https = require('https');
const http = require('http');

const insecureAgent = new https.Agent({ rejectUnauthorized: false, keepAlive: true });

function getJson(baseUrl, urlPath, timeout = 1500) {
  const url = new URL(urlPath, baseUrl);
  const lib = url.protocol === 'http:' ? http : https;
  return new Promise((resolve, reject) => {
    const req = lib.get(url, {
      agent: url.protocol === 'http:' ? undefined : insecureAgent,
      timeout,
      headers: { Accept: 'application/json' },
    }, (res) => {
      let body = '';
      res.on('data', (c) => { body += c; });
      res.on('end', () => {
        if (res.statusCode !== 200) {
          const err = new Error(`HTTP ${res.statusCode}`);
          err.status = res.statusCode;
          return reject(err);
        }
        try { resolve(JSON.parse(body)); } catch (e) { reject(e); }
      });
    });
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', reject);
  });
}

// États : 'none' (pas de partie) | 'loading' (écran de chargement) | 'ingame'
class LiveGameWatcher extends EventEmitter {
  constructor({ baseUrl = 'https://127.0.0.1:2999', idleInterval = 2000, gameInterval = 1000 } = {}) {
    super();
    this.baseUrl = baseUrl;
    this.idleInterval = idleInterval;
    this.gameInterval = gameInterval;
    this.status = 'none';
    this.lastData = null;
    this._timer = null;
  }

  start() {
    if (this._timer) return;
    const loop = async () => {
      await this._tick();
      this._timer = setTimeout(loop, this.status === 'none' ? this.idleInterval : this.gameInterval);
    };
    loop();
  }

  stop() {
    clearTimeout(this._timer);
    this._timer = null;
  }

  _setStatus(status) {
    if (status === this.status) return;
    const previous = this.status;
    this.status = status;
    if (status === 'none') this.lastData = null;
    this.emit('status', { status, previous });
  }

  async _tick() {
    try {
      const data = await getJson(this.baseUrl, '/liveclientdata/allgamedata');
      // Pendant le chargement, l'API répond mais sans joueurs / gameTime ~ 0
      if (!data || !Array.isArray(data.allPlayers) || data.allPlayers.length === 0 || !data.activePlayer) {
        this._setStatus('loading');
        return;
      }
      this._setStatus('ingame');
      this.lastData = data;
      this.emit('data', data);
    } catch (e) {
      if (e.status) this._setStatus('loading'); // le serveur répond => jeu lancé, données pas prêtes
      else this._setStatus('none'); // connexion refusée => pas de partie
    }
  }
}

module.exports = { LiveGameWatcher, getJson };
