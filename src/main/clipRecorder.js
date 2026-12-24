// Clips vidéo des moments clés de tes parties.
//
// Pendant la partie, FFmpeg filme l'écran en continu dans une mémoire tampon :
// de petits morceaux de 2 secondes (.mkv) dans un dossier temporaire, dont on
// ne garde que la dernière minute et demie. Quand un moment intéressant arrive
// (ta mort, un kill, un objectif, un combat d'équipe), on recolle les morceaux
// qui couvrent « X secondes avant → Y secondes après » en un fichier .mp4,
// sans réencoder (instantané, aucune perte de qualité).
//
// FFmpeg utilise l'encodeur matériel de la carte graphique s'il y en a un
// (NVIDIA, AMD, Intel) et sinon le processeur, en priorité basse, pour gêner
// le jeu le moins possible.
const { spawn, execFile } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const EventEmitter = require('events');

const SEGMENT = 2; // secondes par morceau (une image clé toutes les 2 s)
const BUFFER_SECONDS = 90; // mémoire tampon gardée sur le disque
// Actions qui s'enchaînent (moins de 15 s entre deux) = un seul clip, jusqu'à 3 min
const CHAIN_GAP = 15;
const MAX_CLIP_SECONDS = 180;
// Taille maximale garantie d'un clip (FFmpeg arrête d'écrire au-delà)
const MAX_CLIP_BYTES = 400 * 1000 * 1000;

function ffmpegBinary() {
  try {
    const p = require('ffmpeg-static');
    return p ? p.replace('app.asar', 'app.asar.unpacked') : null;
  } catch (_) { return null; }
}

const QUALITIES = {
  '720p': { height: 720, bitrate: '4M' },
  '1080p': { height: 1080, bitrate: '8M' },
};

// Réglages de chaque encodeur (une image clé toutes les 2 s pour pouvoir couper)
function encoderArgs(enc, fps, q) {
  const gop = String(fps * SEGMENT);
  switch (enc) {
    case 'h264_nvenc': return ['-c:v', 'h264_nvenc', '-preset', 'p2', '-rc', 'vbr', '-cq', '27', '-b:v', q.bitrate, '-maxrate', q.bitrate, '-g', gop, '-forced-idr', '1'];
    case 'h264_amf': return ['-c:v', 'h264_amf', '-quality', 'speed', '-rc', 'vbr_peak', '-b:v', q.bitrate, '-maxrate', q.bitrate, '-g', gop];
    case 'h264_qsv': return ['-c:v', 'h264_qsv', '-preset', 'veryfast', '-b:v', q.bitrate, '-maxrate', q.bitrate, '-g', gop];
    default: return ['-c:v', 'libx264', '-preset', 'ultrafast', '-tune', 'zerolatency', '-crf', '26', '-maxrate', q.bitrate, '-bufsize', q.bitrate, '-g', gop, '-keyint_min', gop, '-sc_threshold', '0', '-threads', '2'];
  }
}
const ENCODER_LABELS = { h264_nvenc: 'carte graphique NVIDIA', h264_amf: 'carte graphique AMD', h264_qsv: 'puce graphique Intel', libx264: 'processeur' };

function run(bin, args, timeout = 15000) {
  return new Promise((resolve) => {
    execFile(bin, args, { timeout, windowsHide: true }, (err, stdout, stderr) => resolve({ ok: !err, out: String(stderr || '') + String(stdout || '') + (err && !stderr ? String(err.message || '') : '') }));
  });
}

class ClipRecorder extends EventEmitter {
  /**
   * @param opts.baseDir   dossier des clips (Documents/Rift Pulse/Clips)
   * @param opts.tmpDir    dossier de la mémoire tampon
   * @param opts.getSettings () => réglages des clips
   * @param opts.getDisplay  () => { x, y, width, height } de l'écran principal (pixels réels)
   * @param opts.input       entrée forcée (tests) : tableau d'arguments FFmpeg
   */
  constructor(opts) {
    super();
    this.opts = opts;
    this.bin = opts.ffmpeg || ffmpegBinary();
    this.proc = null;
    this.encoder = null;
    this.inputKind = null;
    this.segments = []; this._seen = new Set(); // { file, start (ms, horloge), end }
    this.pending = [];
    this.session = null; // { dir, gameId, clips: [] }
    this.status = { state: 'idle', message: 'En attente d\'une partie' };
    this._listSize = 0;
  }

  available() { return Boolean(this.bin && fs.existsSync(this.bin)); }

  _setStatus(state, message, extra = {}) {
    this.status = { state, message, encoder: this.encoder ? ENCODER_LABELS[this.encoder] || this.encoder : null, ...extra };
    this.emit('status', this.status);
  }

  // Encodeur matériel s'il marche, sinon le processeur (testé une fois)
  async detectEncoder() {
    if (this._encoders) return this._encoders;
    const candidates = process.platform === 'win32' ? ['h264_nvenc', 'h264_amf', 'h264_qsv', 'libx264'] : ['libx264'];
    const ok = [];
    for (const enc of candidates) {
      const fmt = enc === 'h264_qsv' ? 'nv12' : 'yuv420p';
      const r = await run(this.bin, ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=black:s=1280x720:r=30', '-frames:v', '10', '-vf', `format=${fmt}`, ...encoderArgs(enc, 30, QUALITIES['720p']), '-f', 'null', '-']);
      if (r.ok) ok.push(enc);
    }
    this._encoders = ok;
    return ok;
  }

  // Façons de filmer l'écran, de la plus légère à la plus compatible
  _inputs(fps) {
    if (this.opts.input) return [{ kind: 'test', args: this.opts.input }];
    const d = this.opts.getDisplay ? this.opts.getDisplay() : null;
    if (process.platform === 'win32') {
      const list = [{ kind: 'ddagrab', args: ['-f', 'lavfi', '-i', `ddagrab=output_idx=0:framerate=${fps}:draw_mouse=0`], hw: true }];
      const gdi = ['-f', 'gdigrab', '-framerate', String(fps), '-draw_mouse', '0'];
      if (d) gdi.push('-offset_x', String(d.x), '-offset_y', String(d.y), '-video_size', `${d.width}x${d.height}`);
      list.push({ kind: 'gdigrab', args: [...gdi, '-i', 'desktop'] });
      return list;
    }
    if (process.platform === 'darwin') return [{ kind: 'avfoundation', args: ['-f', 'avfoundation', '-framerate', String(fps), '-i', '1:none'] }];
    const size = d ? ['-video_size', `${d.width}x${d.height}`] : [];
    return [{ kind: 'x11grab', args: ['-f', 'x11grab', '-framerate', String(fps), ...size, '-i', `${process.env.DISPLAY || ':0'}.0`] }];
  }

  async start({ gameId, champion } = {}) {
    if (this.proc) return;
    if (!this.available()) { this._setStatus('error', 'FFmpeg introuvable : réinstalle Rift Pulse.'); return; }
    const st = this.opts.getSettings();
    const fps = st.fps || 30;
    const q = QUALITIES[st.quality] || QUALITIES['720p'];
    this._setStatus('starting', 'Démarrage de l\'enregistrement…');
    const encoders = await this.detectEncoder();
    if (!encoders.length) { this._setStatus('error', 'Aucun encodeur vidéo utilisable.'); return; }

    this.tmp = path.join(this.opts.tmpDir, `buffer-${Date.now()}`);
    fs.mkdirSync(this.tmp, { recursive: true });
    const stamp = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    const name = `${stamp.getFullYear()}-${pad(stamp.getMonth() + 1)}-${pad(stamp.getDate())} ${pad(stamp.getHours())}h${pad(stamp.getMinutes())}${champion ? ` ${champion.replace(/[^\p{L}\p{N} '.-]/gu, '')}` : ''}`;
    this.session = { dir: path.join(this.opts.baseDir, name), gameId: gameId || null, champion: champion || null, startedAt: Date.now(), clips: [] };

    // Essaie chaque façon de filmer × chaque encodeur jusqu'à ce que ça tourne
    for (const input of this._inputs(fps)) {
      for (const enc of encoders) {
        const fmt = enc === 'h264_qsv' ? 'nv12' : 'yuv420p';
        const vf = `${input.hw ? 'hwdownload,format=bgra,' : ''}scale=-2:'min(${q.height},ih)',fps=${fps},format=${fmt}`;
        const args = ['-hide_banner', '-loglevel', 'error', '-y', ...input.args, '-vf', vf, ...encoderArgs(enc, fps, q), '-an',
          '-f', 'segment', '-segment_time', String(SEGMENT), '-reset_timestamps', '1', '-segment_format', 'matroska',
          '-segment_list', path.join(this.tmp, 'list.csv'), '-segment_list_type', 'csv', path.join(this.tmp, 'seg%05d.mkv')];
        if (await this._launch(args)) {
          this.encoder = enc; this.inputKind = input.kind;
          this._setStatus('recording', 'Enregistrement en cours (mémoire tampon de 90 s)');
          return;
        }
      }
    }
    this._setStatus('error', `Impossible de filmer l'écran${this._lastError ? ` : ${this._lastError}` : ''}`);
    this.session = null;
  }

  // Lance FFmpeg ; réussi si le premier morceau arrive en moins de 8 s
  _launch(args) {
    return new Promise((resolve) => {
      this.segments = []; this._seen = new Set(); this._listSize = 0; this._lastError = null;
      const proc = spawn(this.bin, args, { windowsHide: true, stdio: ['pipe', 'ignore', 'pipe'] });
      let err = '';
      proc.stderr.on('data', (b) => { err = (err + b).slice(-2000); });
      try { os.setPriority(proc.pid, os.constants.priority.PRIORITY_BELOW_NORMAL); } catch (_) { /* pas grave */ }
      let settled = false;
      const done = (ok) => { if (settled) return; settled = true; clearInterval(poll); resolve(ok); };
      proc.on('exit', (code) => {
        if (!settled) { this._lastError = err.trim().split('\n').pop(); done(false); return; }
        if (this.proc === proc) { // arrêt inattendu pendant la partie
          this.proc = null;
          clearInterval(this._timer);
          this._setStatus('error', `L'enregistrement s'est arrêté (${err.trim().split('\n').pop() || `code ${code}`})`);
        }
      });
      const t0 = Date.now();
      const poll = setInterval(() => {
        this._readList();
        if (this.segments.length) { this.proc = proc; this._timer = setInterval(() => this._tick(), 500); done(true); }
        else if (Date.now() - t0 > 8000) { this._lastError = err.trim().split('\n').pop() || 'pas d\'image'; proc.kill(); done(false); }
      }, 250);
    });
  }

  // Liste des morceaux terminés (FFmpeg ajoute une ligne quand un morceau est fini).
  // L'heure réelle d'un morceau = le moment où sa ligne apparaît (sa fin),
  // moins sa durée : on ne dépend pas des horodatages internes de FFmpeg
  // (sous Windows, la capture GDI les compte depuis l'heure du système).
  _readList() {
    let txt;
    try { txt = fs.readFileSync(path.join(this.tmp, 'list.csv'), 'utf8'); } catch (_) { return; }
    if (txt.length === this._listSize) return;
    this._listSize = txt.length;
    const rows = txt.split(/\r?\n/).filter(Boolean).map((l) => { const [file, s, e] = l.split(','); return { file, dur: Math.max(0, Number(e) - Number(s)) || SEGMENT }; }).filter((r) => r.file);
    // Les morceaux déjà vus (même effacés de la mémoire tampon) ne sont jamais recomptés :
    // sinon, après 90 s, d'anciens morceaux revenaient comme « neufs » et cassaient les clips
    if (!this._seen) this._seen = new Set();
    const fresh = rows.filter((r) => !this._seen.has(r.file));
    if (!fresh.length) return;
    for (const r of fresh) this._seen.add(r.file);
    // Plusieurs nouveaux morceaux d'un coup : on les place bout à bout jusqu'à maintenant
    let end = Date.now();
    const placed = [];
    for (const r of fresh.slice().reverse()) {
      const prev = this.segments.length ? this.segments[this.segments.length - 1].end : null;
      placed.unshift({ file: r.file, start: end - r.dur * 1000, end });
      end -= r.dur * 1000;
      if (prev != null && end < prev) end = prev;
    }
    // Continuité : un morceau commence où le précédent finit
    for (const seg of placed) {
      const prev = this.segments[this.segments.length - 1];
      if (prev && Math.abs(seg.start - prev.end) < 1500) seg.start = prev.end;
      this.segments.push(seg);
    }
  }

  _tick() {
    this._readList();
    const now = Date.now();
    const lastEnd = this.segments.length ? this.segments[this.segments.length - 1].end : 0;
    // Clips prêts : tous les morceaux nécessaires sont terminés
    // On attend un peu après la dernière action : si une autre arrive, elle rejoint le même clip
    if (this._stopping) return; // l'arrêt termine lui-même les clips en attente
    for (const c of this.pending.slice()) if (lastEnd >= c.to + CHAIN_GAP * 1000) this._track(this._finish(c));
    // Mémoire tampon : on efface ce qui est trop vieux et ne sert à aucun clip en attente
    const keepFrom = Math.min(now - BUFFER_SECONDS * 1000, ...this.pending.map((c) => c.from - 3000));
    while (this.segments.length > 2 && this.segments[0].end < keepFrom) {
      const s = this.segments.shift();
      fs.promises.unlink(path.join(this.tmp, s.file)).catch(() => {});
    }
  }

  /**
   * Demande un clip autour d'un moment (heure réelle en ms).
   * Les moments proches se fusionnent en un seul clip (un combat = un clip).
   */
  clip({ at, before = 8, after = 4, type, label, gameTime }) {
    if (!this.proc || !this.session) return null;
    let from = at - before * 1000;
    const to = at + after * 1000;
    const gap = CHAIN_GAP * 1000;
    const touching = (c) => from <= c.to + gap && to >= c.from - gap;
    const merge = this.pending.find((c) => touching(c) && (Math.max(c.to, to) - Math.min(c.from, from)) <= MAX_CLIP_SECONDS * 1000);
    // Trop long pour un seul clip : la suite commence là où le précédent s'arrête (pas d'images en double)
    const prev = merge ? null : this.pending.find(touching);
    if (prev) from = Math.max(from, prev.to);
    if (merge) {
      merge.from = Math.min(merge.from, from);
      merge.to = Math.max(merge.to, to);
      merge.moments.push({ type, label, gameTime });
      merge.type = rank(type) > rank(merge.type) ? type : merge.type;
      return merge;
    }
    const c = { from, to, type, gameTime, moments: [{ type, label, gameTime }] };
    this.pending.push(c);
    return c;
  }

  // Clips en cours d'assemblage : l'arrêt les attend avant d'effacer la mémoire tampon
  _track(promise) {
    if (!this._inflight) this._inflight = new Set();
    const p = Promise.resolve(promise).catch((e) => this.emit('warn', `Clip non créé : ${e.message}`)).finally(() => this._inflight.delete(p));
    this._inflight.add(p);
    return p;
  }

  async _finish(c) {
    this.pending = this.pending.filter((x) => x !== c);
    const session = this.session;
    if (!session) return;
    const parts = this.segments.filter((s) => s.end > c.from && s.start < c.to);
    if (!parts.length) {
      const span = this.segments.length ? `${new Date(this.segments[0].start).toISOString()} → ${new Date(this.segments[this.segments.length - 1].end).toISOString()}` : 'aucun';
      this.emit('warn', `Clip « ${summarize(c.moments)} » sans images (morceaux disponibles : ${span})`);
      return;
    }
    fs.mkdirSync(session.dir, { recursive: true });
    const mm = (t) => (t == null ? '' : `${String(Math.floor(t / 60)).padStart(2, '0')}m${String(Math.floor(t % 60)).padStart(2, '0')}`);
    const label = summarize(c.moments);
    const file = `${mm(c.moments[0].gameTime)} ${label}`.replace(/[\\/:*?"<>|]/g, '').slice(0, 90).trim() + '.mp4';
    const listFile = path.join(this.tmp, `concat-${Date.now()}.txt`);
    fs.writeFileSync(listFile, parts.map((s) => `file '${path.join(this.tmp, s.file).replace(/\\/g, '/').replace(/'/g, "'\\''")}'`).join('\n'));
    const out = path.join(session.dir, file);
    const r = await run(this.bin, ['-hide_banner', '-loglevel', 'warning', '-y', '-f', 'concat', '-safe', '0', '-i', listFile, '-c', 'copy', '-fs', String(MAX_CLIP_BYTES), '-movflags', '+faststart', out], 120000);
    fs.promises.unlink(listFile).catch(() => {});
    if (!r.ok) { this.emit('warn', `Clip non créé : ${r.out.trim().split('\n').slice(-3).join(' ')}`); return; }
    const entry = {
      file, type: c.type, label, gameTime: c.moments[0].gameTime,
      moments: c.moments, seconds: Math.round((parts[parts.length - 1].end - parts[0].start) / 1000),
      size: fs.statSync(out).size,
    };
    session.clips.push(entry);
    this._saveIndex(session);
    this.emit('clip', { ...entry, dir: session.dir, gameId: session.gameId });
  }

  _saveIndex(session) {
    const index = { gameId: session.gameId, champion: session.champion, startedAt: session.startedAt, clips: session.clips.slice().sort((a, b) => (a.gameTime || 0) - (b.gameTime || 0)) };
    try { fs.writeFileSync(path.join(session.dir, 'clips.json'), JSON.stringify(index, null, 2)); } catch (_) { /* pas grave */ }
  }

  // Champion connu un peu après le début : il sert au nom du dossier de la partie
  setChampion(champion) {
    if (!this.session || this.session.champion || !champion) return;
    this.session.champion = champion;
    if (!this.session.clips.length) this.session.dir = `${this.session.dir} ${champion.replace(/[^\p{L}\p{N} '.-]/gu, '')}`;
    else this._saveIndex(this.session);
  }

  // Numéro de la partie : peut arriver tard (même après la fin de l'enregistrement)
  setGameId(gameId) {
    const session = this.session || this.lastSession;
    if (!session || !gameId || session.gameId) return;
    session.gameId = gameId;
    if (session.clips.length) this._saveIndex(session);
  }

  // Fin de partie : on termine les clips en attente puis on arrête FFmpeg
  async stop() {
    const proc = this.proc;
    if (!proc) { this.session = null; return; }
    this._stopping = true;
    // Laisse le temps aux clips en attente d'avoir leurs dernières secondes
    const wait = Math.max(0, ...this.pending.map((c) => c.to - Date.now())) + SEGMENT * 1000;
    if (this.pending.length) await new Promise((r) => setTimeout(r, Math.min(wait, 15000)));
    clearInterval(this._timer);
    this.proc = null;
    await new Promise((resolve) => {
      const t = setTimeout(() => { try { proc.kill(); } catch (_) {} resolve(); }, 4000);
      proc.once('exit', () => { clearTimeout(t); resolve(); });
      try { proc.stdin.write('q'); } catch (_) { proc.kill(); }
    });
    clearInterval(this._timer);
    this._readList();
    // Clips déjà en cours d'assemblage, puis ceux encore en attente
    if (this._inflight && this._inflight.size) await Promise.all([...this._inflight]);
    for (const c of this.pending.slice()) await this._track(this._finish(c));
    this._stopping = false;
    const session = this.session;
    this.session = null;
    this.lastSession = session;
    fs.promises.rm(this.tmp, { recursive: true, force: true }).catch(() => {});
    this._setStatus('idle', session && session.clips.length ? `${session.clips.length} clip(s) enregistré(s) pendant la dernière partie` : 'En attente d\'une partie');
    this.enforceLimit();
    return session;
  }

  // ---------- Clips enregistrés ----------
  listSessions() {
    let dirs = [];
    try { dirs = fs.readdirSync(this.opts.baseDir, { withFileTypes: true }).filter((d) => d.isDirectory()); } catch (_) { return []; }
    return dirs.map((d) => {
      const dir = path.join(this.opts.baseDir, d.name);
      try {
        const idx = JSON.parse(fs.readFileSync(path.join(dir, 'clips.json'), 'utf8'));
        const clips = (idx.clips || []).filter((c) => fs.existsSync(path.join(dir, c.file)));
        return { name: d.name, dir, ...idx, clips };
      } catch (_) { return null; }
    }).filter((s) => s && s.clips.length).sort((a, b) => (b.startedAt || 0) - (a.startedAt || 0));
  }

  forGame(gameId) { return this.listSessions().find((s) => String(s.gameId) === String(gameId)) || null; }

  // Place maximale : on efface les parties les plus anciennes
  enforceLimit() {
    const maxBytes = (this.opts.getSettings().maxGb || 10) * 1024 ** 3;
    const sessions = this.listSessions();
    let total = sessions.reduce((s, x) => s + x.clips.reduce((a, c) => a + (c.size || 0), 0), 0);
    for (const s of sessions.slice().reverse()) {
      if (total <= maxBytes) break;
      total -= s.clips.reduce((a, c) => a + (c.size || 0), 0);
      fs.promises.rm(s.dir, { recursive: true, force: true }).catch(() => {});
    }
  }

  usage() {
    const sessions = this.listSessions();
    return { games: sessions.length, clips: sessions.reduce((s, x) => s + x.clips.length, 0), bytes: sessions.reduce((s, x) => s + x.clips.reduce((a, c) => a + (c.size || 0), 0), 0) };
  }
}

const RANKS = { kill: 1, objective: 2, death: 3, multikill: 4, fight: 5 };
const rank = (t) => RANKS[t] || 0;

// Nom lisible d'un clip à partir de ses moments
function summarize(moments) {
  const types = moments.map((m) => m.type);
  const deaths = types.filter((t) => t === 'death').length;
  const kills = types.filter((t) => t === 'kill' || t === 'multikill').length;
  const objective = moments.find((m) => m.type === 'objective');
  if (types.includes('fight')) {
    const parts = [];
    if (kills) parts.push(`${kills} kill${kills > 1 ? 's' : ''}`);
    if (deaths) parts.push('ta mort');
    if (objective) parts.push(objective.label);
    return `Combat d'équipe${parts.length ? ` (${parts.join(', ')})` : ''}`;
  }
  if (moments.length === 1) return moments[0].label;
  return moments.map((m) => m.label).filter((v, i, a) => a.indexOf(v) === i).slice(0, 3).join(' + ');
}

module.exports = { ClipRecorder, ffmpegBinary, summarize, ENCODER_LABELS, QUALITIES };
