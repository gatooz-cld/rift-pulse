// Rappels en jeu, affichés quelques secondes dans l'overlay au bon moment :
//  - ton plan de lane et tes objectifs au début de la partie ;
//  - le premier gank possible du jungler ennemi (vers 2:50) ;
//  - niveau 2 et niveau 6 : qui l'atteint en premier entre toi et ton
//    adversaire direct (moment pour échanger, ou pour reculer) ;
//  - un objet légendaire terminé (le tien ou celui de ton adversaire) ;
//  - à 10:00, tes CS comparés à ton objectif.
const { findMe } = require('../shared/common');
const Playstyle = require('../shared/playstyle');

class ReminderEngine {
  constructor() { this.reset(); }

  reset() {
    this.done = new Set();
    this.items = {}; // nombre d'objets légendaires par joueur
    this.levels = {};
  }

  /**
   * @param data   allgamedata (avec data.riftPulse.cs : CS en temps réel)
   * @param ctx    { itemInfo(id) → { name, legendary }, laneAdvice, goals, position }
   * @returns rappels { id, kind: 'good'|'warn'|'info', text, ttl (s) }
   */
  update(data, ctx = {}) {
    const out = [];
    if (!data || !data.gameData) return out;
    const t = data.gameData.gameTime;
    const me = findMe(data);
    if (!me) return out;
    const players = data.allPlayers || [];
    const pos = me.position || ctx.position || null;
    const once = (id, r) => { if (this.done.has(id)) return; this.done.add(id); out.push({ id, ttl: 10, ...r }); };
    const enemies = players.filter((p) => p.team !== me.team);
    let opp = pos ? enemies.find((p) => p.position === pos) : null;
    if (!opp && ctx.laneAdvice && ctx.laneAdvice.opp) opp = enemies.find((p) => p.championName === ctx.laneAdvice.opp.name) || null;
    const oppName = opp ? opp.championName : null;
    const laner = pos && pos !== 'JUNGLE';

    // Début de partie : le plan et les objectifs
    if (t >= 5 && t < 90) {
      const plan = ctx.laneAdvice && ctx.laneAdvice.plan && ctx.laneAdvice.plan[0];
      if (plan) once('plan', { kind: plan.kind === 'bad' ? 'warn' : 'info', text: `🎯 Plan : ${plan.text}`, ttl: 16 });
      const goals = (ctx.goals || []).filter((g) => !g.position || g.position === 'ALL' || g.position === pos).slice(0, 3);
      if (goals.length) once('goals', { kind: 'info', text: `📌 Tes objectifs : ${goals.map(goalShort).join(' · ')}`, ttl: 14 });
    }
    // Premier gank possible
    if (laner && t >= 165 && t < 200) {
      const jg = enemies.find((p) => p.position === 'JUNGLE');
      once('gank', { kind: 'warn', text: `👀 Le jungler ennemi${jg ? ` (${jg.championName})` : ''} peut arriver entre 2:50 et 3:30 : surveille la mini-carte, ne pousse pas sans vision.`, ttl: 12 });
    }

    // Niveaux 2 et 6 (toi contre ton adversaire direct)
    if (opp && laner) {
      const lvl = (p) => p.level || 1;
      for (const L of [2, 6]) {
        if (L === 2 && t > 240) continue;
        const meUp = lvl(me) >= L; const oppUp = lvl(opp) >= L;
        if (meUp && !oppUp) once(`lv${L}-me`, { kind: 'good', text: L === 2 ? `⚡ Tu es niveau 2 avant ${oppName} : c'est le moment d'échanger.` : `🔥 Tu es niveau 6 avant ${oppName} : ton ultime te donne l'avantage, cherche l'échange ou le kill.` });
        if (oppUp && !meUp) once(`lv${L}-opp`, { kind: 'warn', text: L === 2 ? `⚡ ${oppName} est niveau 2 avant toi : recule, il peut engager.` : `⚠️ ${oppName} est niveau 6 et pas toi : son ultime est prêt, garde tes distances.` });
        if (meUp && oppUp && !this.done.has(`lv${L}-me`) && !this.done.has(`lv${L}-opp`) && L === 6) once('lv6-both', { kind: 'info', text: `⚔️ Vous êtes tous les deux niveau 6 : fais attention à l'ultime de ${oppName}.` });
        if (meUp && oppUp) { this.done.add(`lv${L}-me`); this.done.add(`lv${L}-opp`); }
      }
    }

    // Objets légendaires terminés
    const legendaries = (p) => (p.items || []).filter((it) => { const info = ctx.itemInfo ? ctx.itemInfo(it.itemID) : null; return info ? info.legendary : (it.price || 0) >= 2200 && !it.consumable; });
    for (const p of opp ? [me, opp] : [me]) {
      const key = p === me ? 'me' : 'opp';
      const list = legendaries(p);
      const before = this.items[key];
      this.items[key] = list.length;
      if (before == null || list.length <= before) continue; // première lecture : pas de rappel
      const it = list[list.length - 1];
      const name = (ctx.itemInfo && ctx.itemInfo(it.itemID) && ctx.itemInfo(it.itemID).name) || it.displayName || 'un objet';
      const nth = list.length === 1 ? '1er objet' : `${list.length}e objet`;
      out.push(key === 'me'
        ? { id: `item-me-${list.length}`, kind: 'good', ttl: 10, text: `✅ ${name} terminé (${nth}) : c'est un pic de puissance, va le jouer.` }
        : { id: `item-opp-${list.length}`, kind: 'warn', ttl: 10, text: `🛡️ ${oppName} a fini ${name} (${nth}) : il frappe plus fort, respecte-le.` });
    }

    // 10:00 : tes CS contre ton objectif
    if (t >= 600 && t < 630) {
      const cs = data.riftPulse && data.riftPulse.cs != null ? data.riftPulse.cs : (me.scores || {}).creepScore;
      const goal = (ctx.goals || []).find((g) => g.type === 'cs10' && (!g.position || g.position === 'ALL' || g.position === pos));
      if (cs != null && goal) once('cs10', { kind: cs >= goal.target ? 'good' : 'warn', text: cs >= goal.target ? `🎉 ${cs} CS à 10 min : objectif de ${goal.target} atteint !` : `📉 ${cs} CS à 10 min pour un objectif de ${goal.target} : priorise les vagues jusqu'au prochain objectif.` });
    }
    return out;
  }
}

function goalShort(g) {
  const t = Playstyle.GOAL_TYPES.find((x) => x.key === g.type);
  if (!t) return g.type;
  return `${t.label.replace(' (au plus)', '')} ${t.dir === 'max' ? '≤' : '≥'} ${g.target}${t.unit}`;
}

module.exports = { ReminderEngine };
