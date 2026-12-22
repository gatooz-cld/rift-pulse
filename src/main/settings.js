// Réglages persistants (fichier JSON dans le dossier de données de l'app)
const EventEmitter = require('events');
const fs = require('fs');
const path = require('path');

const DEFAULTS = {
  benchmark: 'AUTO', // AUTO | MINE | IRON..CHALLENGER
  overlayEnabled: true,
  overlayBounds: null,
  overlayOpacity: 0.92,
  overlayScale: 1, // taille de l'overlay (0,8 à 1,5)
  hotkeys: {}, // raccourcis personnalisés (sinon valeurs par défaut)
  overlaySections: { benchmarks: true, objectives: true, jungle: true, reminders: true },
  autoStartConfigured: false,
  autoBorderless: true, // passe le jeu en « Fenêtré sans bordure » pour que l'overlay soit visible
  previousWindowMode: null,
  roleBenchmark: 'LOBBY', // comparaison par poste : LOBBY (joueurs de tes parties), AUTO (ton rang) ou un rang
  goals: [], // objectifs de progression : [{ id, type, target }]
  translatorEmail: '', // facultatif : relève la limite de traduction MyMemory (saisi par l'utilisateur)
  autoApplyBuild: false, // applique la build dès que le champion est verrouillé
  lastBuildPosition: null,
  // Objectifs : 'auto' | 'on' | 'off' par objectif, temps d'apparition personnalisés,
  // et ce qui a été observé par saison (voir src/shared/objectives.js)
  objectiveModes: {},
  objectiveFirst: {},
  objectiveStats: {},
  currentPatch: null,
  // Clips vidéo des moments clés (src/main/clipRecorder.js)
  clips: { enabled: true, quality: '720p', fps: 30, maxGb: 10, moments: { deaths: true, kills: true, objectives: true, fights: true } },
};

class Settings extends EventEmitter {
  constructor(dir) {
    super();
    this.file = path.join(dir, 'settings.json');
    this.data = { ...DEFAULTS };
    try {
      const saved = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      this.data = { ...DEFAULTS, ...saved, overlaySections: { ...DEFAULTS.overlaySections, ...(saved.overlaySections || {}) } };
    } catch (_) { /* premier lancement */ }
  }

  get() { return { ...this.data }; }

  set(patch) {
    this.data = { ...this.data, ...patch };
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      fs.writeFileSync(this.file, JSON.stringify(this.data, null, 2));
    } catch (e) { console.warn('Réglages non sauvegardés', e.message); }
    this.emit('change', this.get());
    return this.get();
  }
}

module.exports = { Settings, DEFAULTS };
