// Traduction anglais -> français des conseils d'OP.GG (fournis seulement en
// anglais et en coréen). Service public gratuit MyMemory, sans clé : seul le
// texte du conseil est envoyé. Chaque traduction est gardée sur ton PC : un
// même conseil n'est traduit qu'une fois. En cas d'échec (hors ligne, quota
// du jour atteint), le texte anglais est gardé.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ENDPOINT = 'https://api.mymemory.translated.net/get';
const MAX_CHARS = 480; // limite du service par requête

// Les touches de sort (Q), [W], (E), [R] doivent rester celles du texte d'origine :
// le traducteur les « adapte » parfois au clavier AZERTY (W -> A), ce qui serait faux.
const KEY_RE = /([([])([QWERAZ])([)\]])/g;
function restoreKeys(original, translated) {
  const keys = [...original.matchAll(/([([])([QWER])([)\]])/g)].map((m) => m[2]);
  let i = 0;
  const found = [...translated.matchAll(KEY_RE)].length;
  if (found !== keys.length) return translated;
  return translated.replace(KEY_RE, (_, a, _k, b) => `${a}${keys[i++]}${b}`);
}

// Découpe par phrases pour rester sous la limite du service
function chunks(text) {
  if (text.length <= MAX_CHARS) return [text];
  const out = [];
  let cur = '';
  for (const s of text.split(/(?<=[.!?])\s+/)) {
    if ((cur + ' ' + s).trim().length > MAX_CHARS && cur) { out.push(cur.trim()); cur = s; } else cur = `${cur} ${s}`;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

class Translator {
  constructor({ dir, fetchImpl, getEmail = () => null }) {
    this.file = path.join(dir, 'translations-fr.json');
    this.fetch = fetchImpl;
    // Facultatif, saisi par l'utilisateur dans les Réglages : MyMemory passe alors
    // d'environ 5 000 à 50 000 caractères traduits par jour
    this.getEmail = getEmail;
    this.cache = {};
    this.blockedUntil = 0; // quota du jour atteint
    try { this.cache = JSON.parse(fs.readFileSync(this.file, 'utf8')); } catch (_) { /* première fois */ }
  }

  _key(text) { return crypto.createHash('sha1').update(text).digest('hex').slice(0, 16); }

  _save() {
    try { fs.mkdirSync(path.dirname(this.file), { recursive: true }); fs.writeFileSync(this.file, JSON.stringify(this.cache)); } catch (_) { /* pas grave */ }
  }

  cached(text) { return text ? this.cache[this._key(text)] || null : null; }

  status() {
    return { cached: Object.keys(this.cache).length, quotaReached: Date.now() < this.blockedUntil, retryAt: this.blockedUntil || null };
  }

  // Nouvelle adresse saisie : on peut réessayer tout de suite
  resetQuota() { this.blockedUntil = 0; }

  // Renvoie la traduction française, ou null si impossible pour le moment
  async toFrench(text) {
    if (!text) return null;
    const k = this._key(text);
    if (this.cache[k]) return this.cache[k];
    if (Date.now() < this.blockedUntil) return null;
    try {
      const parts = [];
      for (const part of chunks(text)) {
        const email = this.getEmail();
        const res = await this.fetch(`${ENDPOINT}?langpair=en|fr&q=${encodeURIComponent(part)}${email ? `&de=${encodeURIComponent(email)}` : ''}`);
        const j = await res.json();
        if (j.quotaFinished || /MYMEMORY WARNING/i.test((j.responseData && j.responseData.translatedText) || '')) {
          this.blockedUntil = Date.now() + 6 * 3600e3; // on réessaiera plus tard
          return null;
        }
        if (Number(j.responseStatus) !== 200 || !j.responseData || !j.responseData.translatedText) return null;
        parts.push(j.responseData.translatedText);
      }
      const fr = restoreKeys(text, parts.join(' ')).replace(/&#39;/g, '\'').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
      this.cache[k] = fr;
      this._save();
      return fr;
    } catch (e) {
      console.warn('Traduction impossible', e.message);
      return null;
    }
  }
}

module.exports = { Translator, restoreKeys, chunks };
