// Vérifie l'enregistrement des clips sur la machine (utilisé par la compilation Windows) :
// FFmpeg présent, encodeurs et façons de filmer disponibles, puis un vrai clip de l'écran.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { ClipRecorder, ffmpegBinary } = require('../src/main/clipRecorder');

(async () => {
  const bin = ffmpegBinary();
  if (!bin || !fs.existsSync(bin)) { console.error('FFmpeg introuvable'); process.exit(1); }
  const txt = (args) => { try { return execFileSync(bin, args, { stdio: ['ignore', 'pipe', 'pipe'] }).toString(); } catch (e) { return String(e.stdout || ''); } };
  console.log(txt(['-hide_banner', '-version']).split('\n')[0]);
  console.log('Entrées :', ['gdigrab', 'x11grab', 'avfoundation'].filter((d) => txt(['-hide_banner', '-devices']).includes(d)).join(', ') || 'aucune');
  console.log('Filtre ddagrab :', /ddagrab/.test(txt(['-hide_banner', '-filters'])) ? 'oui' : 'non');
  console.log('Encodeurs H.264 compilés :', (txt(['-hide_banner', '-encoders']).match(/h264_\w+|libx264/g) || []).filter((v, i, a) => a.indexOf(v) === i).join(', '));

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rp-clips-'));
  const rec = new ClipRecorder({ baseDir: path.join(dir, 'Clips'), tmpDir: path.join(dir, 'tmp'), getSettings: () => ({ quality: '720p', fps: 30, maxGb: 1 }) });
  console.log('Encodeurs utilisables ici :', (await rec.detectEncoder()).join(', '));
  rec.on('status', (s) => console.log('Statut :', s.state, '-', s.message));
  rec.on('warn', (w) => console.log('Alerte :', w));
  await rec.start({ gameId: 1, champion: 'Test' });
  if (!rec.proc) { console.error('Impossible de filmer l\'écran ici'); process.exit(2); }
  console.log('Façon de filmer :', rec.inputKind, '· encodeur :', rec.encoder);
  await new Promise((r) => setTimeout(r, 7000));
  console.log('Morceaux en mémoire :', rec.segments.length, rec.segments.slice(-3).map((x) => `${x.file} ${Math.round((Date.now() - x.end) / 100) / 10}s`).join(' | '));
  try { console.log('list.csv :', fs.readFileSync(path.join(rec.tmp, 'list.csv'), 'utf8').trim().split(/\r?\n/).slice(-3).join(' ; ')); } catch (e) { console.log('list.csv illisible :', e.message); }
  rec.clip({ at: Date.now() - 1000, before: 4, after: 2, type: 'death', label: 'Test', gameTime: 60 });
  const s = await rec.stop();
  const c = s && s.clips[0];
  if (!c) { console.error('Aucun clip créé'); process.exit(3); }
  const info = (() => { try { execFileSync(bin, ['-hide_banner', '-i', path.join(s.dir, c.file)], { stdio: ['ignore', 'pipe', 'pipe'] }); return ''; } catch (e) { return String(e.stderr); } })();
  console.log('Clip :', c.file, `${c.seconds} s`, `${Math.round(c.size / 1024)} Ko`, (info.match(/Duration: [^,]+|\d{3,4}x\d{3,4}/g) || []).join(' '));
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
