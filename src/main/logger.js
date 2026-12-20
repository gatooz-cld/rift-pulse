// Journal d'erreurs : garde les avertissements et erreurs de l'app (process
// principal et fenêtres) dans un fichier, exportable depuis les Réglages pour
// comprendre un problème rencontré chez toi.
// Les Riot ID et identifiants de compte sont masqués avant écriture.
const fs = require('fs');
const path = require('path');
const os = require('os');

const MAX_BYTES = 512 * 1024;

class Logger {
  constructor(dir, appVersion) {
    this.dir = path.join(dir, 'logs');
    this.file = path.join(this.dir, 'rift-pulse.log');
    this.appVersion = appVersion;
    try { fs.mkdirSync(this.dir, { recursive: true }); } catch (_) { /* dossier inaccessible */ }
  }

  // Masque ce qui pourrait identifier un joueur (Riot ID, PUUID, jetons)
  static scrub(text) {
    return String(text)
      .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '<id>')
      // Un Riot ID peut contenir des espaces : on masque jusqu'à 3 mots avant le « # »
      .replace(/(?:[^\s#:/(),"'<>]+ ){0,2}[^\s#:/(),"'<>]+#[A-Za-z0-9]{2,5}\b/g, '<joueur>')
      .replace(/(token|password|riot:)[=:]\S+/gi, '$1=<masqué>');
  }

  write(level, source, ...args) {
    const msg = args.map((a) => (a instanceof Error ? `${a.message}\n${a.stack || ''}` : typeof a === 'string' ? a : JSON.stringify(a))).join(' ');
    const line = `${new Date().toISOString()} [${level}] [${source}] ${Logger.scrub(msg)}\n`;
    try {
      if (fs.existsSync(this.file) && fs.statSync(this.file).size > MAX_BYTES) fs.renameSync(this.file, `${this.file}.1`);
      fs.appendFileSync(this.file, line);
    } catch (_) { /* on n'interrompt jamais l'app pour le journal */ }
  }

  // Redirige console.warn / console.error et les erreurs non rattrapées
  install(processRef = process) {
    const origWarn = console.warn.bind(console);
    const origError = console.error.bind(console);
    console.warn = (...a) => { this.write('AVERT', 'app', ...a); origWarn(...a); };
    console.error = (...a) => { this.write('ERREUR', 'app', ...a); origError(...a); };
    processRef.on('uncaughtException', (e) => this.write('ERREUR', 'non rattrapée', e));
    processRef.on('unhandledRejection', (e) => this.write('ERREUR', 'promesse', e));
  }

  // Fichier à envoyer : en-tête (version, système) + journal (ancien puis récent)
  exportTo(destDir) {
    fs.mkdirSync(destDir, { recursive: true });
    const stamp = new Date().toISOString().slice(0, 16).replace(/[T:]/g, '-');
    const dest = path.join(destDir, `rift-pulse-journal-${stamp}.txt`);
    const read = (f) => { try { return fs.readFileSync(f, 'utf8'); } catch (_) { return ''; } };
    const body = read(`${this.file}.1`) + read(this.file);
    const header = `Rift Pulse ${this.appVersion} — ${os.type()} ${os.release()} (${os.arch()})\nExporté le ${new Date().toLocaleString('fr-FR')}\n${'-'.repeat(60)}\n`;
    fs.writeFileSync(dest, header + (body || '(journal vide : aucune erreur enregistrée)\n'));
    return dest;
  }
}

module.exports = { Logger };
