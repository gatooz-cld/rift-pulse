// Projet Claude « Coach LoL » : à créer une fois sur claude.ai.
// - « Instructions du projet » : le coach (mêmes règles que dans chaque export).
// - « Mon profil de joueur.md » : ton rang, tes postes, ton champion pool, ton
//   style, tes moyennes par poste, tes match-ups et tes objectifs. Mis dans les
//   connaissances du projet, il donne à Claude le contexte de toutes tes analyses.
const fs = require('fs');
const path = require('path');
const Playstyle = require('../shared/playstyle');
const { POSITIONS } = require('../shared/common');
const { COACH_INSTRUCTIONS } = require('./coachPrompt');
const { loadStatic, champName, goalStatus } = require('./coachData');

const PROJECT_INTRO = `Ce projet est mon coaching League of Legends. Le fichier « Mon profil de joueur » (dans les connaissances du projet) résume mon niveau, mes postes, mes champions, mes moyennes et mes objectifs : sers-t'en comme contexte dans chaque conversation. Dans chaque conversation, je t'envoie un fichier d'analyse Rift Pulse (une partie ou plusieurs), parfois avec des clips vidéo.

J'ai peut-être plusieurs comptes. Chaque fichier d'analyse indique en tête le **compte analysé**, et chaque profil de joueur porte le nom de son compte. Mon rang, mes champions et ma façon de jouer ne sont pas forcément les mêmes d'un compte à l'autre : analyse chaque partie par rapport au rang et aux habitudes du compte qui l'a jouée. Utilise uniquement le profil du même compte que le fichier, ne mélange jamais les chiffres, objectifs ou habitudes de deux comptes, et rappelle le compte analysé dans la première ligne de ta réponse. S'il n'y a pas de profil pour ce compte, dis-le et base-toi seulement sur le fichier.

`;

const pct = (x) => (x == null ? '—' : `${Math.round(x * 100)} %`);
const n = (v, d = 1) => (v == null || Number.isNaN(v) ? '—' : Number(v).toLocaleString('fr-FR', { maximumFractionDigits: d }));

async function buildProfileMarkdown({ games, details, goals, rankLabel, roles, account }) {
  const s = await loadStatic();
  const sr = Playstyle.srGames(games);
  const prof = Playstyle.computeProfile(games, { details, roles: roles || {} });
  const out = [`# Mon profil de joueur (Rift Pulse)${account ? ` — compte ${account}` : ''}`, '', ...(account ? [`**Compte : ${account}.** Ce profil ne concerne que ce compte : n'utilise pas ces chiffres pour un fichier d'analyse d'un autre compte.`, ''] : []), `_Mis à jour le ${new Date().toLocaleDateString('fr-FR')} · ${sr.length} parties de la Faille analysées._`, ''];
  out.push('## Niveau', `- Rang Solo/Duo : ${rankLabel || 'non classé'}`);
  if (prof.games) out.push(`- Bilan récent : ${prof.wins} victoires sur ${prof.games} parties (${pct(prof.winRate)})`);
  if (prof.style) {
    out.push('', '## Mon style de jeu', `- **${prof.style.label}** : ${prof.style.summary}`);
    if (prof.style.strengths && prof.style.strengths.length) out.push(`- Forces : ${prof.style.strengths.join(' ; ')}`);
    if (prof.style.weaknesses && prof.style.weaknesses.length) out.push(`- Points à travailler : ${prof.style.weaknesses.join(' ; ')}`);
    if (prof.axes) out.push(`- Axes (0 à 100, 50 = moyenne des joueurs de mon niveau) : ${Playstyle.AXES.map((a) => `${a.label} ${prof.axes[a.key] != null ? prof.axes[a.key] : '—'}`).join(' · ')}`);
  }
  const posStats = Playstyle.perPositionStats(games).filter((p) => p.games);
  if (posStats.length) {
    out.push('', '## Mes postes');
    for (const p of posStats) {
      const b = Playstyle.selfBaseline(games, details, { position: p.position });
      out.push(`- **${POSITIONS[p.position]}** : ${p.games} parties, ${pct(p.winRate)} de victoires`);
      if (b.a_ce_poste) out.push(`  - moyennes : ${Object.entries(b.a_ce_poste.moyennes).map(([k, v]) => `${k.replace(/_/g, ' ')} ${n(v, 2)}`).join(' · ')}`);
      if (b.victoires_vs_defaites) {
        const w = b.victoires_vs_defaites.victoires; const l = b.victoires_vs_defaites.defaites;
        const keys = ['cs10', 'ecart_cs10', 'ecart_or10', 'morts_avant_14min', 'morts', 'participation_kills_pct', 'vision_min'].filter((k) => w[k] != null && l[k] != null);
        if (keys.length) out.push(`  - victoires vs défaites : ${keys.map((k) => `${k.replace(/_/g, ' ')} ${n(w[k], 2)} vs ${n(l[k], 2)}`).join(' · ')}`);
      }
    }
  }
  if (prof.champions && prof.champions.length) {
    out.push('', '## Mon champion pool (parties récentes)');
    for (const c of prof.champions.slice(0, 10)) {
      out.push(`- **${champName(s, c.championId)}**${c.mainPosition ? ` (${POSITIONS[c.mainPosition]})` : ''} : ${c.wins}/${c.games} victoires (${pct(c.winRate)}), KDA ${n(c.kda)}, ${n(c.csPerMin)} CS/min, vision ${n(c.visionPerMin, 2)}/min`);
    }
  }
  const mu = Playstyle.matchupStats(games, details).filter((m) => m.games >= 2);
  if (mu.length) {
    const line = (m) => `${champName(s, m.opponentId)} (${m.wins}/${m.games}${m.csDiff10 != null ? `, écart CS à 10 min ${m.csDiff10 >= 0 ? '+' : ''}${Math.round(m.csDiff10)}` : ''})`;
    const worst = mu.slice().sort((a, b) => a.winRate - b.winRate).slice(0, 5);
    const best = mu.slice().sort((a, b) => b.winRate - a.winRate).slice(0, 5);
    out.push('', '## Mes match-ups (adversaire direct de lane)', `- Les plus difficiles : ${worst.map(line).join(' · ')}`, `- Les meilleurs : ${best.map(line).join(' · ')}`);
  }
  if (goals && goals.length) {
    out.push('', '## Mes objectifs en cours');
    for (const g of goals) {
      const st = goalStatus(g, games, details, null);
      out.push(`- **${st.objectif}** (${st.poste}, fixé par ${st.fixe_par}) · ${typeof st.dernieres_parties === 'object' ? `atteint ${st.dernieres_parties.atteint}, moyenne ${n(st.dernieres_parties.moyenne, 2)}` : 'pas encore de partie'}${st.pourquoi ? ` — ${st.pourquoi}` : ''}`);
    }
  }
  return out.join('\n') + '\n';
}

class CoachProject {
  constructor(dir) { this.dir = dir; } // Documents/Rift Pulse/Projet Claude

  instructions() { return PROJECT_INTRO + COACH_INSTRUCTIONS; }

  // Un profil par compte : jamais de mélange entre deux comptes
  profilePath(account) {
    const safe = account ? String(account).replace(/[\\/:*?"<>|]/g, '-').trim() : '';
    return path.join(this.dir, safe ? `Mon profil de joueur - ${safe}.md` : 'Mon profil de joueur.md');
  }

  async generate(ctx) {
    fs.mkdirSync(this.dir, { recursive: true });
    const instr = path.join(this.dir, 'Instructions du projet.txt');
    const profile = this.profilePath(ctx.account);
    fs.writeFileSync(instr, this.instructions(), 'utf8');
    fs.writeFileSync(profile, await buildProfileMarkdown(ctx), 'utf8');
    return { dir: this.dir, instructions: instr, profile, updatedAt: Date.now() };
  }

  status(account) {
    const profile = this.profilePath(account);
    try { return { exists: true, dir: this.dir, profile, updatedAt: fs.statSync(profile).mtimeMs }; } catch (_) { return { exists: false, dir: this.dir }; }
  }
}

module.exports = { CoachProject, buildProfileMarkdown, PROJECT_INTRO };
