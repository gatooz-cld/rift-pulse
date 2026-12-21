// Export pour Claude (claude.ai) : au lieu d'appeler une API payante, Rift Pulse
// prépare UN fichier Markdown autonome à glisser dans une conversation Claude.
// Il contient : les instructions de coaching, un résumé lisible et toutes les
// données chiffrées (JSON). Claude n'a besoin de rien d'autre.
const fs = require('fs');
const path = require('path');

const INSTRUCTIONS = `Tu es mon coach League of Legends. Ce fichier a été généré par Rift Pulse, mon tracker : il contient les statistiques chiffrées d'une ou plusieurs de mes parties. Analyse-les et dis-moi clairement ce qui va et ce qui ne va pas, comme un bon coach : honnête, précis, bienveillant, sans flatterie.

Règles :
- Réponds en français et tutoie-moi.
- Appuie chaque constat sur un chiffre du fichier (ex. « 5,8 CS/min contre 6,6 attendus »). N'invente aucune donnée ; si une information manque pour conclure, dis-le.
- Si des clips vidéo sont joints (voir « Clips vidéo »), regarde-les : chaque clip est nommé par l'heure de jeu et le moment (ma mort, un combat, un objectif). Sers-t'en pour juger mon placement, ma mini-carte, mes sorts et mes décisions juste avant le moment, et cite le clip concerné. Si tu ne peux pas lire les vidéos, dis-le et appuie-toi sur les chiffres.
- Sans clip pour un moment, tu ne l'as pas vu : ne prétends pas l'avoir vu. Pour mes morts, sers-toi alors de l'heure, du nombre d'ennemis impliqués et du côté de la carte.
- Les repères par rang sont des estimations : utilise-les comme ordre de grandeur. La comparaison avec mon adversaire direct et avec mes propres moyennes est plus fiable.
- Tiens compte de mon poste et de mon champion (un support ne farme pas, un tank fait peu de dégâts).
- Le poste indiqué entre parenthèses est vérifié par Rift Pulse (poste du client, Châtiment, position sur la carte) : fie-toi à lui, ne le déduis pas du champion (un champion peut se jouer à plusieurs postes). Mon adversaire direct est le joueur ennemi au même poste.
- Va à l'essentiel : priorise ce qui fait le plus gagner ou perdre.

Format de ta réponse :
## En bref
2 à 3 phrases : le verdict et la raison principale du résultat.
## Ce qui est bon
3 à 5 points chiffrés.
## Ce qui me coûte des parties
3 à 5 points chiffrés, avec pourquoi ça compte et ce qui s'est probablement passé.
## Mes 3 objectifs pour la prochaine partie
3 objectifs concrets et mesurables (ex. « 60 CS à 10 min »).

Pour une analyse de plusieurs parties, garde la même structure mais parle de récurrences (ce qui revient d'une partie à l'autre), des champions qui marchent ou non, et de l'évolution récente.

Ensuite, je te poserai sans doute des questions : réponds toujours à partir des données de ce fichier.`;

const num = (v, d = 0) => (v == null || Number.isNaN(v) ? '—' : Number(v).toLocaleString('fr-FR', { maximumFractionDigits: d }));
const signed = (v) => (v == null ? '—' : `${v >= 0 ? '+' : '−'}${num(Math.abs(v))}`);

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
  if (d.morts) {
    out.push('', `## Mes morts (${d.morts.length})`);
    for (const m of d.morts) out.push(`- ${m.temps} — tué par ${m.tue_par}, ${m.ennemis_impliques} ennemi(s) impliqué(s)${m.endroit ? `, ${m.endroit}` : ''}`);
    if (!d.morts.length) out.push('- Aucune');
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
  out.push('', '## Parties (de la plus récente à la plus ancienne)');
  for (const g of d.parties) {
    out.push(`- ${g.date} · ${g.resultat === 'V' ? 'Victoire' : 'Défaite'} · ${g.champion}${g.poste ? ` (${g.poste})` : ''} · ${g.file} · ${g.duree_min} min · KDA ${g.kda} · ${num(g.cs_min, 1)} CS/min · ${num(g.or_min)} or/min · vision ${num(g.vision_min, 1)}/min`);
  }
  return out.join('\n');
}

function buildMarkdown({ title, payload }) {
  const summary = payload.type === 'analyse_tendances' ? trendsSummary(payload) : gameSummary(payload);
  return `# Rift Pulse — ${title}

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
    const stamp = new Date().toISOString().slice(0, 16).replace(/[T:]/g, '-');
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
