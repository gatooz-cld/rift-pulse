// Coach IA : analyse tes parties avec l'API Claude d'Anthropic.
// - La clé API est chiffrée sur ton PC (safeStorage de Windows) et ne quitte
//   jamais le process principal.
// - Chaque analyse est une conversation : tu peux poser des questions ensuite.
// - Les conversations sont sauvegardées localement (dossier de données de l'app).
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const EventEmitter = require('events');
const Anthropic = require('@anthropic-ai/sdk').default;

const MODEL = 'claude-opus-5-5';
const PRICE = { input: 4 / 1e6, output: 20 / 1e6 }; // $ par token (Claude Opus 5.5)

const SYSTEM_PROMPT = `Tu es le coach League of Legends intégré à Rift Pulse. Tu analyses les données chiffrées d'un joueur et tu lui dis clairement ce qui va et ce qui ne va pas, comme un bon coach : honnête, précis, bienveillant, sans flatterie.

Règles :
- Réponds en français et tutoie le joueur.
- Appuie chaque constat sur un chiffre des données (ex. « 5,8 CS/min contre 6,6 attendus en Émeraude »). N'invente jamais une donnée absente ; si une information manque pour conclure, dis-le.
- Tu n'as ni la vidéo ni les positions fines : ne prétends pas avoir vu la partie. Pour les morts, sers-toi de l'heure, du nombre d'ennemis impliqués et du côté de la carte.
- Les repères par rang sont des estimations : utilise-les comme ordre de grandeur. La comparaison avec l'adversaire direct et avec les moyennes du joueur est plus fiable.
- Tiens compte du poste et du champion (un support ne farme pas, un tank fait peu de dégâts).
- Va à l'essentiel : priorise ce qui fait le plus gagner ou perdre.

Pour l'analyse d'une partie, utilise ce format Markdown :
## En bref
2 à 3 phrases : le verdict général et la raison principale du résultat.
## Ce qui est bon
3 à 5 puces chiffrées.
## Ce qui coûte des parties
3 à 5 puces chiffrées, avec pourquoi ça compte et ce qui s'est probablement passé.
## Tes 3 objectifs pour la prochaine partie
3 objectifs concrets et mesurables (ex. « 60 CS à 10 min », « pas de mort dans la moitié ennemie sans vision avant 15 min »).

Pour une analyse de tendances sur plusieurs parties, garde la même structure, mais parle de récurrences (ce qui revient d'une partie à l'autre), des champions qui marchent ou non, et de l'évolution récente.

Pour les questions de suivi, réponds directement et brièvement, toujours à partir des données.`;

class Coach extends EventEmitter {
  constructor({ dir, safeStorage, baseURL = null }) {
    super();
    this.baseURL = baseURL; // seulement pour la démo (faux serveur Anthropic)
    this.dir = path.join(dir, 'coach');
    this.keyFile = path.join(dir, 'coach-key.bin');
    this.safeStorage = safeStorage;
    this.conversations = new Map();
    this.client = null;
    fs.mkdirSync(this.dir, { recursive: true });
  }

  // ---------- Clé API ----------
  hasKey() { return fs.existsSync(this.keyFile); }

  _readKey() {
    const raw = fs.readFileSync(this.keyFile);
    if (raw.subarray(0, 6).toString() === 'PLAIN:') return raw.subarray(6).toString();
    return this.safeStorage.decryptString(raw);
  }

  async setKey(key) {
    key = String(key || '').trim();
    if (!key) throw new Error('Clé vide.');
    // Vérifie la clé avec une requête gratuite (infos du modèle)
    const client = this._newClient(key);
    try {
      await client.models.retrieve(MODEL);
    } catch (e) {
      if (e instanceof Anthropic.AuthenticationError) throw new Error('Clé API refusée par Anthropic : vérifie-la.');
      if (e instanceof Anthropic.PermissionDeniedError) throw new Error('Cette clé n\'a pas accès au modèle Claude Opus 5.5.');
      if (e instanceof Anthropic.APIConnectionError) throw new Error('Impossible de joindre Anthropic : vérifie ta connexion.');
      throw new Error(`Vérification impossible : ${e.message}`);
    }
    const data = this.safeStorage.isEncryptionAvailable()
      ? this.safeStorage.encryptString(key)
      : Buffer.from(`PLAIN:${key}`); // pas de trousseau système (rare sous Windows)
    fs.writeFileSync(this.keyFile, data, { mode: 0o600 });
    this.client = null;
    return true;
  }

  deleteKey() {
    if (fs.existsSync(this.keyFile)) fs.unlinkSync(this.keyFile);
    this.client = null;
  }

  _newClient(apiKey) {
    return new Anthropic({ apiKey, ...(this.baseURL ? { baseURL: this.baseURL } : {}) });
  }

  _client() {
    if (!this.client) {
      if (!this.hasKey()) throw new Error('Ajoute d\'abord ta clé API Anthropic.');
      this.client = this._newClient(this._readKey());
    }
    return this.client;
  }

  // ---------- Conversations ----------
  _file(id) { return path.join(this.dir, `${id}.json`); }

  _save(conv) {
    fs.writeFileSync(this._file(conv.id), JSON.stringify(conv));
  }

  _load(id) {
    if (this.conversations.has(id)) return this.conversations.get(id);
    if (!/^[a-f0-9-]{8,}$/.test(id) || !fs.existsSync(this._file(id))) return null;
    const conv = JSON.parse(fs.readFileSync(this._file(id), 'utf8'));
    conv.running = false;
    this.conversations.set(id, conv);
    return conv;
  }

  list() {
    return fs.readdirSync(this.dir).filter((f) => f.endsWith('.json')).map((f) => {
      try {
        const c = JSON.parse(fs.readFileSync(path.join(this.dir, f), 'utf8'));
        return { id: c.id, title: c.title, createdAt: c.createdAt, cost: c.cost || 0 };
      } catch (_) { return null; }
    }).filter(Boolean).sort((a, b) => b.createdAt - a.createdAt);
  }

  // Version affichable : texte de chaque échange (sans les données brutes)
  view(id) {
    const c = this._load(id);
    if (!c) return null;
    const last = c.messages[c.messages.length - 1];
    return {
      id: c.id, title: c.title, createdAt: c.createdAt, cost: c.cost || 0, turns: c.display,
      running: Boolean(c.running), needsRetry: !c.running && last && last.role === 'user',
    };
  }

  delete(id) {
    this.conversations.delete(id);
    if (/^[a-f0-9-]{8,}$/.test(id) && fs.existsSync(this._file(id))) fs.unlinkSync(this._file(id));
  }

  // Démarre une analyse à partir d'un résumé de données
  start({ title, payload, intro }) {
    const conv = {
      id: crypto.randomUUID(), title, createdAt: Date.now(), cost: 0,
      messages: [{
        role: 'user',
        content: `${intro}\n\nDonnées (JSON) :\n\`\`\`json\n${JSON.stringify(payload, null, 1)}\n\`\`\``,
      }],
      display: [{ role: 'user', text: intro }],
    };
    this.conversations.set(conv.id, conv);
    this._save(conv);
    this._run(conv); // en arrière-plan ; le résultat arrive par événements
    return conv.id;
  }

  ask(id, question) {
    const conv = this._load(id);
    if (!conv) throw new Error('Conversation introuvable.');
    if (conv.running) throw new Error('Le coach répond déjà, patiente un instant.');
    conv.messages.push({ role: 'user', content: String(question) });
    conv.display.push({ role: 'user', text: String(question) });
    this._save(conv);
    this._run(conv);
    return id;
  }

  // Relance une analyse dont la réponse a échoué (ex. coupure réseau)
  retry(id) {
    const conv = this._load(id);
    if (!conv) throw new Error('Conversation introuvable.');
    if (conv.running) return id;
    const last = conv.messages[conv.messages.length - 1];
    if (last && last.role === 'user') this._run(conv);
    return id;
  }

  async _run(conv) {
    conv.running = true;
    const send = (type, extra = {}) => this.emit('event', { id: conv.id, type, ...extra });
    send('start');
    let text = '';
    try {
      const stream = this._client().beta.messages.stream({
        model: MODEL,
        max_tokens: 16000,
        system: SYSTEM_PROMPT,
        output_config: { effort: 'medium' },
        // Si le modèle refuse (filtre de sécurité), l'API relance la requête sur un modèle de secours
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        messages: conv.messages,
      });
      for await (const event of stream) {
        if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') {
          text += event.delta.text;
          send('delta', { text: event.delta.text });
        }
      }
      const final = await stream.finalMessage();
      if (final.stop_reason === 'refusal') {
        throw new Error('Le modèle a refusé de répondre à cette demande. Reformule ta question.');
      }
      conv.messages.push({ role: 'assistant', content: final.content });
      if (!text) text = final.content.filter((b) => b.type === 'text').map((b) => b.text).join('\n');
      if (final.stop_reason === 'max_tokens') text += '\n\n*(réponse coupée : trop longue)*';
      conv.display.push({ role: 'assistant', text });
      const u = final.usage || {};
      const cost = (u.input_tokens || 0) * PRICE.input + (u.output_tokens || 0) * PRICE.output
        + (u.cache_read_input_tokens || 0) * PRICE.input * 0.05 + (u.cache_creation_input_tokens || 0) * PRICE.input * 1.25;
      conv.cost = (conv.cost || 0) + cost;
      conv.running = false;
      this._save(conv);
      send('done', { text, cost, totalCost: conv.cost });
    } catch (e) {
      conv.running = false;
      // On retire la question restée sans réponse pour pouvoir la reposer
      if (conv.messages.length && conv.messages[conv.messages.length - 1].role === 'user' && conv.messages.length > 1) {
        conv.messages.pop();
        conv.display.pop();
      }
      this._save(conv);
      send('error', { message: this._errorMessage(e) });
    }
  }

  _errorMessage(e) {
    if (e instanceof Anthropic.AuthenticationError) return 'Clé API invalide ou révoquée. Mets-la à jour dans l\'onglet Coach IA.';
    if (e instanceof Anthropic.PermissionDeniedError) return 'Ta clé n\'a pas accès à ce modèle.';
    if (e instanceof Anthropic.RateLimitError) return 'Trop de requêtes pour le moment (limite Anthropic). Réessaie dans une minute.';
    if (e instanceof Anthropic.BadRequestError && /credit|billing|balance/i.test(e.message)) return 'Crédit Anthropic épuisé : recharge ton compte sur console.anthropic.com.';
    if (e instanceof Anthropic.APIConnectionError) return 'Impossible de joindre Anthropic : vérifie ta connexion Internet.';
    if (e instanceof Anthropic.APIError) return `Erreur de l'API Anthropic (${e.status}) : ${e.message}`;
    return e.message || String(e);
  }
}

module.exports = { Coach, MODEL, SYSTEM_PROMPT };
