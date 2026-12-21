// Poste réel de chaque joueur d'une partie de la Faille de l'invocateur.
//
// Le champ « lane / role » de l'historique Riot est deviné par le serveur à
// partir des déplacements du début de partie : un mid qui passe par la
// rivière ou la jungle peut y être noté « JUNGLE », un ADC « SUPPORT », etc.
// On combine donc plusieurs indices, du plus sûr au moins sûr :
//   1. le poste donné par le client pendant la sélection / la partie
//      (enregistré par Rift Pulse au moment où tu joues) ;
//   2. Châtiment (sort de jungle) ;
//   3. où le joueur se trouvait sur la carte entre 2 et 10 min ;
//   4. objet de support et sbires tués à 10 min (ADC ou support) ;
//   5. en dernier recours, le « lane / role » de Riot.
// Puis on répartit les 5 postes entre les 5 joueurs de chaque équipe (un
// poste chacun) en gardant la répartition la plus cohérente. Ainsi ton
// adversaire direct est bien le joueur d'en face au même poste.
const fs = require('fs');
const path = require('path');

const POSITIONS = ['TOP', 'JUNGLE', 'MIDDLE', 'BOTTOM', 'UTILITY'];
const SMITE = 11;
// Objets de support (Atlas mondial et ses évolutions, toutes versions)
const SUPPORT_ITEMS = new Set([3850, 3851, 3853, 3854, 3855, 3857, 3858, 3859, 3860, 3862, 3863, 3864, 3865, 3866, 3867, 3869, 3870, 3871, 3876, 3877]);

// Zone de la carte (coordonnées de 0 à ~14 800, base bleue en bas à gauche)
function zoneOf(pos) {
  if (!pos || pos.x == null || pos.y == null) return null;
  const { x, y } = pos;
  if (x + y < 3600 || x + y > 25800) return null; // dans une base : ne dit rien
  if ((x < 2300 && y > 4500) || (y > 12500 && x < 10300) || (x < 4200 && y > 10600)) return 'TOP';
  if ((y < 2300 && x > 4500) || (x > 12500 && y < 10300) || (x > 10600 && y < 4200)) return 'BOTTOM';
  if (Math.abs(x - y) < 1700) return 'MIDDLE';
  return 'JUNGLE';
}

// Poste annoncé par Riot (peu fiable, sert seulement d'appoint)
function riotPosition(p) {
  const tl = p.timeline || {};
  const lane = String(tl.lane || '').toUpperCase();
  const role = String(tl.role || '').toUpperCase();
  if (lane === 'BOTTOM' || lane === 'BOT') return role.includes('SUPPORT') ? 'UTILITY' : 'BOTTOM';
  return { TOP: 'TOP', JUNGLE: 'JUNGLE', MIDDLE: 'MIDDLE', MID: 'MIDDLE' }[lane] || null;
}

const isRift = (game) => (game.mapId == null || game.mapId === 11) && (!game.gameMode || game.gameMode === 'CLASSIC');

// Toutes les permutations de 5 postes (120), calculées une fois
const PERMS = (() => {
  const out = [];
  const rec = (rest, acc) => { if (!rest.length) out.push(acc); else rest.forEach((x, i) => rec(rest.filter((_, j) => j !== i), [...acc, x])); };
  rec(POSITIONS, []);
  return out;
})();

/**
 * @param game      détail de la partie (/lol-match-history/v1/games/{id})
 * @param timeline  chronologie (/lol-match-history/v1/game-timelines/{id}) ou null
 * @param hints     postes connus : { byPuuid: { puuid: pos }, byChampion: { "teamId:championId": pos } }
 * @returns { [participantId]: { position, source } } ; vide hors Faille de l'invocateur
 */
function assignPositions(game, timeline, hints = {}) {
  const out = {};
  if (!game || !isRift(game)) return out;
  const parts = game.participants || [];
  const puuidOf = {};
  for (const pi of game.participantIdentities || []) puuidOf[pi.participantId] = (pi.player || {}).puuid;
  const frames = (timeline && Array.isArray(timeline.frames)) ? timeline.frames : [];
  const f10 = frames[Math.min(10, frames.length - 1)];
  const minutes = (game.gameDuration || 0) / 60;

  const evidence = (p) => {
    const pid = p.participantId;
    const st = p.stats || {};
    const known = (hints.byPuuid || {})[puuidOf[pid]] || (hints.byChampion || {})[`${p.teamId}:${p.championId}`] || null;
    const smite = p.spell1Id === SMITE || p.spell2Id === SMITE;
    const zones = { TOP: 0, JUNGLE: 0, MIDDLE: 0, BOTTOM: 0 };
    let seen = 0;
    for (let k = 2; k <= 10 && k < frames.length; k++) {
      const pf = frames[k].participantFrames && frames[k].participantFrames[String(pid)];
      const z = pf && zoneOf(pf.position);
      if (z) { zones[z]++; seen++; }
    }
    const pf10 = f10 && f10.participantFrames && f10.participantFrames[String(pid)];
    const items = [0, 1, 2, 3, 4, 5, 6].map((i) => st[`item${i}`]);
    return {
      known: POSITIONS.includes(known) ? known : null,
      smite,
      zones: seen >= 3 ? Object.fromEntries(Object.entries(zones).map(([z, n]) => [z, n / seen])) : null,
      jungleCs10: pf10 ? pf10.jungleMinionsKilled || 0 : null,
      laneCs10: pf10 ? pf10.minionsKilled || 0 : null,
      csMin: minutes ? (st.totalMinionsKilled || 0) / minutes : null,
      supportItem: items.some((id) => SUPPORT_ITEMS.has(id)),
      riot: riotPosition(p),
    };
  };

  const score = (e, pos) => {
    let s = 0;
    if (e.known) {
      // Les joueurs peuvent échanger leurs postes en sélection : si la carte
      // montre clairement une autre lane, l'indice du client compte peu.
      const z = e.zones;
      const zk = (x) => (x === 'UTILITY' ? 'BOTTOM' : x);
      const contradicted = (z && (z[zk(e.known)] || 0) < 0.2 && Math.max(...Object.values(z)) > 0.6) || (e.known === 'JUNGLE' && !e.smite) || (e.known !== 'JUNGLE' && e.smite);
      const w = contradicted ? 4 : 40;
      s += e.known === pos ? w : -w / 4;
    }
    if (pos === 'JUNGLE') s += e.smite ? 12 : -8;
    else if (e.smite) s -= 4;
    if (e.zones) s += 8 * (e.zones[pos === 'UTILITY' ? 'BOTTOM' : pos] || 0);
    if (pos === 'JUNGLE' && e.jungleCs10 != null && e.jungleCs10 >= 24) s += 3;
    if (pos === 'UTILITY') s += e.supportItem ? 8 : -2;
    if (pos === 'BOTTOM' && e.supportItem) s -= 6;
    const lowCs = e.laneCs10 != null ? e.laneCs10 < 35 : (e.csMin != null && e.csMin < 2.5);
    if (pos === 'UTILITY') s += lowCs ? 3 : -3;
    if (pos !== 'UTILITY' && pos !== 'JUNGLE' && lowCs) s -= 2;
    if (e.riot === pos) s += 2;
    return s;
  };

  for (const teamId of [...new Set(parts.map((p) => p.teamId))]) {
    const team = parts.filter((p) => p.teamId === teamId);
    const ev = team.map(evidence);
    let pick = null;
    if (team.length === 5) {
      let best = -Infinity;
      for (const perm of PERMS) {
        const total = perm.reduce((s, pos, i) => s + score(ev[i], pos), 0);
        if (total > best) { best = total; pick = perm; }
      }
    } else {
      pick = ev.map((e) => POSITIONS.reduce((a, b) => (score(e, b) > score(e, a) ? b : a)));
    }
    team.forEach((p, i) => {
      const e = ev[i];
      const source = e.known === pick[i] ? 'client' : (e.zones || e.smite ? 'carte' : 'riot');
      out[p.participantId] = { position: pick[i], source };
    });
  }
  return out;
}

// ---------- Postes notés pendant tes parties ----------
// Le client donne le poste de chacun pendant la sélection et la partie, mais
// ne le garde pas dans l'historique : Rift Pulse le note ici (par partie).
class PositionHints {
  constructor(dir) {
    this.file = path.join(dir, 'position-hints.json');
    try { this.data = JSON.parse(fs.readFileSync(this.file, 'utf8')); } catch (_) { this.data = {}; }
  }

  get(gameId) { return this.data[String(gameId)] || {}; }

  // entry : { byPuuid: {...}, byChampion: {...} } (complète ce qui est déjà noté)
  add(gameId, entry) {
    if (!gameId) return;
    const key = String(gameId);
    const cur = this.data[key] || { byPuuid: {}, byChampion: {}, at: Date.now() };
    let changed = false;
    for (const k of ['byPuuid', 'byChampion']) {
      for (const [id, pos] of Object.entries(entry[k] || {})) {
        if (!POSITIONS.includes(pos) || !id || cur[k][id] === pos) continue;
        cur[k][id] = pos; changed = true;
      }
    }
    if (!changed) return;
    this.data[key] = cur;
    const keys = Object.keys(this.data);
    if (keys.length > 600) keys.sort((a, b) => (this.data[a].at || 0) - (this.data[b].at || 0)).slice(0, keys.length - 600).forEach((k) => delete this.data[k]);
    try { fs.mkdirSync(path.dirname(this.file), { recursive: true }); fs.writeFileSync(this.file, JSON.stringify(this.data)); } catch (_) { /* pas grave */ }
  }
}

const normPos = (p) => { const s = String(p || '').toUpperCase(); return s === 'MID' ? 'MIDDLE' : s === 'BOT' || s === 'ADC' ? 'BOTTOM' : s === 'SUPPORT' ? 'UTILITY' : s; };

module.exports = { assignPositions, zoneOf, riotPosition, PositionHints, normPos, POSITIONS };
