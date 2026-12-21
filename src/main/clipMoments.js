// Repère les moments à filmer dans les données de la partie en direct
// (API du jeu, interrogée chaque seconde) :
//  - ta mort (10 s avant → 3 s après) ;
//  - tes kills et assistances, tes multi-kills ;
//  - les objectifs (dragon, Nashor, Héraut, larves, Atakhan) pris ou perdus ;
//  - les combats d'équipe : dès 3 kills en 20 s, le clip démarre 10 s avant
//    le premier kill (le placement avant le combat) et suit le combat.
const { findMe } = require('../shared/common');

const OBJECTIVES = {
  DragonKill: (e) => (e.DragonType === 'Elder' ? 'Dragon ancestral' : `Dragon${DRAGONS[e.DragonType] ? ` ${DRAGONS[e.DragonType]}` : ''}`),
  BaronKill: () => 'Nashor',
  HeraldKill: () => 'Héraut',
  HordeKill: () => 'Larves du Néant',
  AtakhanKill: () => 'Atakhan',
};
const DRAGONS = { Fire: 'infernal', Water: 'océanique', Earth: 'des montagnes', Air: 'des nuages', Hextech: 'hextech', Chemtech: 'chemtech' };

class MomentDetector {
  constructor() { this.reset(); }

  reset() {
    this.seen = new Set();
    this.kills = []; // heures (jeu) des derniers kills, pour les combats
    this.fightUntil = -1;
    this.startTime = null;
  }

  /**
   * @param data  allgamedata de l'API du jeu
   * @param opts  { moments: { deaths, kills, objectives, fights } }
   * @returns liste de moments { type, gameTime, label, before, after, maxLength }
   */
  update(data, opts = {}) {
    const on = { deaths: true, kills: true, objectives: true, fights: true, ...(opts.moments || {}) };
    const events = (data && data.events && data.events.Events) || [];
    const now = data && data.gameData ? data.gameData.gameTime : 0;
    // Événements d'avant le début de l'enregistrement : ignorés (pas d'images)
    // Un événement est reconnu par son contenu (type, heure, acteurs), pas seulement par son numéro
    const key = (e) => `${e.EventName}|${e.EventTime}|${e.KillerName || ''}|${e.VictimName || ''}`;
    if (this.startTime == null) { this.startTime = now; for (const e of events) this.seen.add(key(e)); return []; }
    const me = findMe(data);
    const players = (data && data.allPlayers) || [];
    const nameOf = (p) => (p.riotIdGameName || String(p.summonerName || '').split('#')[0] || '').toLowerCase();
    const isMe = (name) => me && name && String(name).toLowerCase() === nameOf(me);
    const teamOf = (name) => { const p = players.find((x) => nameOf(x) === String(name || '').toLowerCase()); return p ? p.team : null; };
    const champOf = (name) => { const p = players.find((x) => nameOf(x) === String(name || '').toLowerCase()); return p ? p.championName : name; };

    const out = [];
    for (const e of events) {
      if (this.seen.has(key(e))) continue;
      this.seen.add(key(e));
      const t = e.EventTime;
      if (e.EventName === 'ChampionKill') {
        if (on.deaths && isMe(e.VictimName)) {
          const helpers = (e.Assisters || []).length;
          out.push({ type: 'death', gameTime: t, before: 10, after: 3, label: `Ta mort (${champOf(e.KillerName)}${helpers ? ` + ${helpers}` : ''})` });
        } else if (on.kills && isMe(e.KillerName)) {
          out.push({ type: 'kill', gameTime: t, before: 8, after: 3, label: `Kill sur ${champOf(e.VictimName)}` });
        } else if (on.kills && (e.Assisters || []).some(isMe)) {
          out.push({ type: 'kill', gameTime: t, before: 8, after: 3, label: `Assistance sur ${champOf(e.VictimName)}` });
        }
        // Combat d'équipe : 3 kills ou plus en 20 s
        this.kills = this.kills.filter((k) => t - k <= 20);
        this.kills.push(t);
        if (on.fights && (this.kills.length >= 3 || t <= this.fightUntil)) {
          const first = t <= this.fightUntil ? t : this.kills[0];
          out.push({ type: 'fight', gameTime: first, before: 10, after: 5 + (t - first), label: 'Combat d\'équipe', maxLength: 60 });
          this.fightUntil = t + 15;
        }
      } else if (e.EventName === 'Multikill' && on.kills && isMe(e.KillerName) && e.KillStreak >= 2) {
        out.push({ type: 'multikill', gameTime: t, before: 12, after: 3, label: ['', '', 'Double kill', 'Triple kill', 'Quadra kill', 'Penta kill'][Math.min(5, e.KillStreak)] });
      } else if (OBJECTIVES[e.EventName] && on.objectives) {
        const mine = me && teamOf(e.KillerName) === me.team;
        const stolen = String(e.Stolen) === 'True';
        const what = OBJECTIVES[e.EventName](e);
        const verb = mine ? (stolen ? 'volé par ton équipe' : 'pris par ton équipe') : (stolen ? 'volé par l\'ennemi' : 'pris par l\'ennemi');
        out.push({ type: 'objective', gameTime: t, before: 12, after: 4, label: `${what} ${verb}` });
      }
    }
    // Rien de plus vieux que l'heure actuelle de la partie (relecture, pause)
    return out.filter((m) => m.gameTime <= now + 1 && m.gameTime >= this.startTime - 1);
  }
}

module.exports = { MomentDetector };
