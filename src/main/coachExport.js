// Export pour Claude (claude.ai) : au lieu d'appeler une API payante, Rift Pulse
// prépare UN fichier Markdown autonome à glisser dans une conversation Claude.
// Il contient : les instructions de coaching, un résumé lisible et toutes les
// données chiffrées (JSON). Claude n'a besoin de rien d'autre.
const fs = require('fs');
const path = require('path');

const { COACH_INSTRUCTIONS } = require('./coachPrompt');

const INSTRUCTIONS = COACH_INSTRUCTIONS;

const num = (v, d = 0) => (v == null || Number.isNaN(v) ? '—' : Number(v).toLocaleString('fr-FR', { maximumFractionDigits: d }));
const signed = (v) => (v == null ? '—' : `${v >= 0 ? '+' : '−'}${num(Math.abs(v))}`);

// Moyennes lisibles (comparaison avec mes habitudes)
const METRIC_LABELS = {
  cs_min: ['CS/min', 1], cs10: ['CS à 10 min', 0], ecart_cs10: ['écart CS à 10 min', 0], ecart_or10: ['écart d\'or à 10 min', 0],
  morts: ['morts', 1], morts_avant_14min: ['morts avant 14 min', 1], kda: ['KDA', 1], participation_kills_pct: ['participation aux kills %', 0],
  part_degats_pct: ['part des dégâts %', 0], vision_min: ['vision/min', 2], or_min: ['or/min', 0],
};
function metricsLine(m) {
  if (!m) return '—';
  return Object.entries(METRIC_LABELS).filter(([k]) => m[k] != null).map(([k, [label, d]]) => `${label} ${num(m[k], d)}`).join(' · ');
}
function goalsSection(list) {
  const out = ['', '## Mes objectifs en cours'];
  for (const g of list) {
    const cur = typeof g.cette_partie === 'object' ? ` · cette partie : ${g.cette_partie.atteint ? '✓ tenu' : '✗ raté'} (${num(g.cette_partie.valeur, 2)})` : '';
    const last = typeof g.dernieres_parties === 'object' ? ` · dernières parties : ${g.dernieres_parties.atteint} (moyenne ${num(g.dernieres_parties.moyenne, 2)})` : ' · pas encore de partie';
    out.push(`- **${g.objectif}** (${g.poste}, fixé par ${g.fixe_par})${cur}${last}${g.pourquoi ? ` — ${g.pourquoi}` : ''}`);
  }
  return out;
}

function line(p) {
  if (!p) return '—';
  return `${p.champion}${p.poste ? ` (${p.poste})` : ''} — KDA ${p.kda}, ${num(p.cs)} CS (${num(p.cs_min, 1)}/min), ${num(p.or)} or (${num(p.or_min)}/min), ${num(p.degats_champions)} dégâts, vision ${num(p.vision)}`;
}

// Résumé lisible d'une partie (pour moi comme pour Claude)
function gameSummary(d) {
  const j = d.joueur;
  const out = [];
  out.push(`## Résumé de la partie`);
  out.push(`- **${d.partie.resultat}** en ${d.partie.file}, durée ${d.partie.duree}, le ${d.partie.date}`);
  out.push(`- Rang Solo/Duo : ${j.rang_solo}`);
  out.push(`- Moi : ${line(j)}`);
  out.push(`- Participation aux kills : ${num(j.participation_kills_pct)} % · part des dégâts de l'équipe : ${num(j.part_degats_equipe_pct)} %`);
  out.push(`- Vision : ${num(j.wards_posees)} wards posées, ${num(j.wards_detruites)} détruites, ${num(j.balises_controle_achetees)} balises de contrôle achetées`);
  if (j.objets_finaux && j.objets_finaux.length) out.push(`- Objets finaux : ${j.objets_finaux.join(', ')}`);
  out.push(`- Adversaire direct : ${line(d.adversaire_direct)}`);
  if (d.chronologie && Object.keys(d.chronologie).length) {
    out.push('', '## Chronologie (moi vs adversaire direct)');
    for (const [t, v] of Object.entries(d.chronologie)) {
      const vs = v.ecart_cs_vs_adversaire != null
        ? ` · écart CS ${signed(v.ecart_cs_vs_adversaire)}, or ${signed(v.ecart_or_vs_adversaire)}, XP ${signed(v.ecart_xp_vs_adversaire)}`
        : '';
      out.push(`- **${t}** : ${num(v.cs)} CS, ${num(v.or)} or, niveau ${num(v.niveau)}${vs}`);
    }
  }
  if (d.objectifs_en_cours && d.objectifs_en_cours.length) out.push(...goalsSection(d.objectifs_en_cours));
  else if (d.objectifs_en_cours) out.push('', '## Mes objectifs en cours', '- Aucun objectif en cours : c\'est ma première analyse, fixe-moi les premiers.');
  if (d.limites_des_donnees && d.limites_des_donnees.length) out.push('', '## Limites des données', ...d.limites_des_donnees.map((x) => `- ${x}`));
  const cmp = d.comparaison_avec_toi;
  if (cmp) {
    out.push('', '## Comparaison avec mes habitudes');
    out.push(`- **Cette partie** : ${metricsLine(cmp.cette_partie)}`);
    if (cmp.sur_ce_champion) out.push(`- **Mes moyennes sur ${j.champion}** (${cmp.sur_ce_champion.parties} parties, ${cmp.sur_ce_champion.victoires_pct} % de victoires) : ${metricsLine(cmp.sur_ce_champion.moyennes)}`);
    else out.push(`- Première partie sur ${j.champion} dans mon historique récent.`);
    if (cmp.a_ce_poste) out.push(`- **Mes moyennes à ce poste** (${cmp.a_ce_poste.parties} parties, ${cmp.a_ce_poste.victoires_pct} % de victoires) : ${metricsLine(cmp.a_ce_poste.moyennes)}`);
    if (cmp.victoires_vs_defaites) {
      out.push(`- **Mes victoires** à ce poste (${cmp.victoires_vs_defaites.victoires.parties}) : ${metricsLine(cmp.victoires_vs_defaites.victoires)}`);
      out.push(`- **Mes défaites** à ce poste (${cmp.victoires_vs_defaites.defaites.parties}) : ${metricsLine(cmp.victoires_vs_defaites.defaites)}`);
    }
  }
  if (d.morts) {
    out.push('', `## Mes morts (${d.morts.length})`);
    if (d.morts_resume) {
      const r = d.morts_resume;
      out.push(`- En résumé : ${r.en_phase_de_lane} en phase de lane, ${r.en_inferiorite_numerique} en infériorité numérique, ${r.avec_1000_or_ou_plus_non_depense} avec 1 000 or ou plus non dépensé, ${r.sans_ward_posee_dans_les_2_min != null ? `${r.sans_ward_posee_dans_les_2_min} sans ward posée dans les 2 min d'avant, ` : ''}${r.dans_la_moitie_ennemie} dans la moitié ennemie.`);
    }
    for (const m of d.morts) {
      const bits = [`${m.phase}`, `tué par ${m.tue_par}${m.tue_par_ton_adversaire_direct ? ' (mon adversaire direct)' : ''}`, `${m.ennemis_impliques} ennemi(s) contre ${m.allies_proches != null ? m.allies_proches : '?'} allié(s) proche(s)`];
      if (m.endroit) bits.push(m.endroit);
      if (m.ton_jungler) bits.push(`mon jungler ${m.ton_jungler}`);
      if (m.jungler_ennemi) bits.push(`jungler ennemi ${m.jungler_ennemi}`);
      if (m.niveau_toi_vs_tueur) bits.push(`niveau ${m.niveau_toi_vs_tueur}, écart d'or ${signed(m.ecart_or_total_vs_tueur)}`);
      if (m.or_non_depense != null) bits.push(`${m.or_non_depense_estime ? 'environ ' : ''}${num(m.or_non_depense)} or non dépensé${m.or_non_depense_estime ? ' (estimé)' : ''}`);
      if (m.dernier_achat_il_y_a_s != null) bits.push(`dernier achat il y a ${Math.floor(m.dernier_achat_il_y_a_s / 60)} min ${m.dernier_achat_il_y_a_s % 60} s`);
      if (m.wards_posees_2_min_avant != null) bits.push(`${m.wards_posees_2_min_avant} ward(s) posée(s) dans les 2 min d'avant`);
      out.push(`- **${m.temps}** — ${bits.join(' · ')}`);
    }
    if (!d.morts.length) out.push('- Aucune');
    out.push('- *Positions des joueurs relevées une fois par minute (± 30 s) : « proche » et « loin » sont des estimations.*');
  }
  if (d.objectifs_chronologie && d.objectifs_chronologie.length) {
    out.push('', '## Objectifs');
    for (const o of d.objectifs_chronologie) out.push(`- ${o.temps} — ${o.objectif} pris par l'équipe ${o.pris_par_equipe}${o.toi_implique ? ' (avec moi)' : ''}`);
  }
  if (d.clips_video && d.clips_video.clips.length) {
    out.push('', `## Clips vidéo (${d.clips_video.clips.length}, à joindre avec ce fichier)`);
    for (const c of d.clips_video.clips) out.push(`- ${c.heure_de_jeu || '?'} — ${c.moment} (${c.duree_s} s) : \`${c.fichier}\``);
  }
  out.push('', '## Équipes');
  out.push('**Alliés :**', ...(d.equipe || []).map((p) => `- ${line(p)}`));
  out.push('**Ennemis :**', ...(d.ennemis || []).map((p) => `- ${line(p)}`));
  return out.join('\n');
}

function trendsSummary(d) {
  const out = [`## Résumé : ${d.categorie}`];
  out.push(`- ${d.bilan.parties} parties : ${d.bilan.victoires} victoires, ${d.bilan.defaites} défaites`);
  out.push(`- Rang Solo/Duo : ${d.rang_solo}`);
  if (d.serie_recente) out.push(`- Série récente (la plus récente d'abord) : ${d.serie_recente}`);
  if (d.objectifs_en_cours && d.objectifs_en_cours.length) out.push(...goalsSection(d.objectifs_en_cours));
  if (d.par_poste && d.par_poste.length) {
    out.push('', '## Par poste');
    for (const p of d.par_poste) {
      out.push(`- **${p.poste}** (${p.parties} parties, ${p.victoires_pct} % de victoires) : ${metricsLine(p.moyennes)}`);
      if (p.victoires_vs_defaites) {
        out.push(`  - victoires (${p.victoires_vs_defaites.victoires.parties}) : ${metricsLine(p.victoires_vs_defaites.victoires)}`);
        out.push(`  - défaites (${p.victoires_vs_defaites.defaites.parties}) : ${metricsLine(p.victoires_vs_defaites.defaites)}`);
      }
    }
  }
  if (d.par_champion && d.par_champion.length) {
    out.push('', '## Par champion');
    for (const c of d.par_champion) out.push(`- **${c.champion}** : ${c.victoires}/${c.parties} victoires · ${metricsLine(c.moyennes)}`);
  }
  out.push('', '## Parties (de la plus récente à la plus ancienne)');
  for (const g of d.parties) {
    const early = [g.cs10 != null ? `${g.cs10} CS à 10 min` : null, g.ecart_cs10 != null ? `écart CS ${signed(g.ecart_cs10)}` : null, g.ecart_or10 != null ? `écart or ${signed(g.ecart_or10)}` : null, g.morts_avant_14min != null ? `${g.morts_avant_14min} mort(s) avant 14 min` : null].filter(Boolean).join(', ');
    out.push(`- ${g.date} · ${g.resultat === 'V' ? 'Victoire' : 'Défaite'} · ${g.champion}${g.poste ? ` (${g.poste})` : ''} · ${g.file} · ${g.duree_min} min · KDA ${g.kda} · ${num(g.cs_min, 1)} CS/min · ${num(g.or_min)} or/min · vision ${num(g.vision_min, 1)}/min${early ? ` · ${early}` : ''}`);
  }
  return out.join('\n');
}

function buildMarkdown({ title, payload }) {
  const summary = payload.type === 'analyse_tendances' ? trendsSummary(payload) : gameSummary(payload);
  const version = (() => { try { return require('../../package.json').version; } catch (_) { return '?'; } })();
  return `# Rift Pulse — ${title}

_Fichier préparé par Rift Pulse ${version}._
${payload.compte_analyse ? `\n**Compte analysé : ${payload.compte_analyse}**${(payload.joueur && payload.joueur.rang_solo && payload.joueur.rang_solo !== 'inconnu') || (payload.rang_solo && payload.rang_solo !== 'inconnu') ? ` (rang Solo/Duo : ${(payload.joueur && payload.joueur.rang_solo) || payload.rang_solo})` : ''} — toutes les données de ce fichier (partie, moyennes, objectifs) concernent uniquement ce compte. Utilise le profil de joueur de ce même compte.\n` : ''}
> **Pour Claude :** lis les instructions ci-dessous, puis analyse les données de ce fichier.

## Instructions pour Claude
${INSTRUCTIONS}

${summary}

## Données complètes (JSON)
\`\`\`json
${JSON.stringify(payload, null, 2)}
\`\`\`
`;
}

// Petit message à coller avec le fichier
const CHAT_MESSAGE = 'Voici l\'export Rift Pulse de mes parties de League of Legends. Analyse-le en suivant les instructions du fichier.';

function safeName(s) {
  return String(s)
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^A-Za-z0-9 _-]+/g, ' ').trim().replace(/\s+/g, '-').slice(0, 70) || 'analyse';
}

class CoachExport {
  constructor(dir) {
    this.dir = dir; // ex. Documents/Rift Pulse/Analyses
  }

  save({ title, payload, kind }) {
    fs.mkdirSync(this.dir, { recursive: true });
    // Heure locale (comme la date de la partie dans le titre)
    const d = new Date(); const p2 = (n) => String(n).padStart(2, '0');
    const stamp = `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}-${p2(d.getHours())}-${p2(d.getMinutes())}`;
    const file = path.join(this.dir, `${stamp}_${kind}_${safeName(title)}.md`);
    const content = buildMarkdown({ title, payload });
    fs.writeFileSync(file, content, 'utf8');
    return { file, name: path.basename(file), title, content, size: Buffer.byteLength(content) };
  }

  list() {
    if (!fs.existsSync(this.dir)) return [];
    return fs.readdirSync(this.dir).filter((f) => f.endsWith('.md')).map((name) => {
      const file = path.join(this.dir, name);
      const st = fs.statSync(file);
      let title = name;
      try { title = fs.readFileSync(file, 'utf8').split('\n')[0].replace(/^#\s*Rift Pulse —\s*/, ''); } catch (_) { /* nom du fichier */ }
      return { file, name, title, createdAt: st.mtimeMs, size: st.size };
    }).sort((a, b) => b.createdAt - a.createdAt);
  }

  // Lecture sûre : uniquement un fichier du dossier d'export
  read(name) {
    const file = path.join(this.dir, path.basename(String(name)));
    if (!file.endsWith('.md') || !fs.existsSync(file)) throw new Error('Fichier introuvable.');
    return { file, content: fs.readFileSync(file, 'utf8') };
  }

  remove(name) {
    const { file } = this.read(name);
    fs.unlinkSync(file);
  }
}

module.exports = { CoachExport, buildMarkdown, INSTRUCTIONS, CHAT_MESSAGE };
