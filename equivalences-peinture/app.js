{
const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const norm = s => s.normalize('NFD').replace(/[\u0300-\u036f'’]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const KIND = {o: '', m: 'métallique', w: 'lavis ou transparent', c: 'contraste', x: 'effet spécial'};

// ---------- couleur ----------
function lab(hex) {
  const [r, g, b] = [0, 2, 4].map(i => { const v = parseInt(hex.slice(i, i + 2), 16) / 255; return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; });
  const f = t => t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 * t + 16) / 116;
  const x = f((.4124564 * r + .3575761 * g + .1804375 * b) / .95047), y = f(.2126729 * r + .7151522 * g + .072175 * b), z = f((.0193339 * r + .119192 * g + .9503041 * b) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}
// Écart perçu entre deux couleurs : CIEDE2000
function de(A, B) {
  const R = Math.PI / 180, [L1, a1, b1] = A, [L2, a2, b2] = B;
  const c7 = ((Math.hypot(a1, b1) + Math.hypot(a2, b2)) / 2) ** 7, G = .5 * (1 - Math.sqrt(c7 / (c7 + 25 ** 7)));
  const p1 = a1 * (1 + G), p2 = a2 * (1 + G), C1 = Math.hypot(p1, b1), C2 = Math.hypot(p2, b2);
  const h = (y, x) => x || y ? (Math.atan2(y, x) / R + 360) % 360 : 0, h1 = h(b1, p1), h2 = h(b2, p2);
  let dh = h2 - h1, H = h1 + h2;
  if (!(C1 * C2)) dh = 0;
  else { if (Math.abs(dh) > 180) { H += H < 360 ? 360 : -360; dh += dh > 0 ? -360 : 360; } H /= 2; }
  const L = (L1 + L2) / 2, C = (C1 + C2) / 2, dH = 2 * Math.sqrt(C1 * C2) * Math.sin(dh / 2 * R);
  const T = 1 - .17 * Math.cos((H - 30) * R) + .24 * Math.cos(2 * H * R) + .32 * Math.cos((3 * H + 6) * R) - .2 * Math.cos((4 * H - 63) * R);
  const l = (L - 50) ** 2, SL = 1 + .015 * l / Math.sqrt(20 + l), SC = 1 + .045 * C, SH = 1 + .015 * C * T;
  const RT = -2 * Math.sqrt(C ** 7 / (C ** 7 + 25 ** 7)) * Math.sin(60 * Math.exp(-(((H - 275) / 25) ** 2)) * R);
  const l1 = (L2 - L1) / SL, c1 = (C2 - C1) / SC, d1 = dH / SH;
  return Math.sqrt(l1 * l1 + c1 * c1 + d1 * d1 + RT * c1 * d1);
}

// ---------- catalogue ----------
const vGroup = r => /^Xpress/.test(r) ? 'Vallejo Xpress Color' : /^Game Color/.test(r) ? 'Vallejo Game Color' : /^Model Color|Model Wash|Panzer Aces/.test(r) ? 'Vallejo Model Color'
  : /Air|Mecha/.test(r) ? 'Vallejo Air' : 'Vallejo, autres gammes';
const used = {};
const P = PAINTS.map(([brand, range, name, hex, kind, code]) => {
  let id = norm(`${brand} ${range} ${name}`).replace(/ /g, '-');
  used[id] = (used[id] || 0) + 1;
  if (used[id] > 1) id += '-' + used[id];
  return {brand, range, name, hex, kind, code, id, lab: lab(hex), n: norm(name), all: norm(`${name} ${brand} ${range}`),
    codes: code.split(' / ').filter(Boolean).map(c => norm(c).replace(/ /g, '')), group: brand === 'Vallejo' ? vGroup(range) : brand};
});
const byId = new Map(P.map(p => [p.id, p]));
const FIRST = ['Citadel', 'Vallejo Game Color', 'Vallejo Xpress Color', 'Vallejo Model Color', 'Vallejo Air', 'Vallejo, autres gammes', 'Army Painter', 'AK Interactive', 'Scale75', 'Pro Acryl', 'Tamiya', 'Ammo Mig', 'Reaper', 'P3 Formula', 'Green Stuff World'];
const present = [...new Set(P.map(p => p.group))];
const GROUPS = [...FIRST.filter(g => present.includes(g)), ...present.filter(g => !FIRST.includes(g)).sort()];

// Lavis : la teinte mesurée dépend de la dilution, on place donc en tête les correspondances d'usage connues.
const WASHES = [
  ['Nuln Oil', 'Dark Tone', 'Black Wash'], ['Agrax Earthshade', 'Strong Tone', 'Umber Wash'],
  ['Reikland Fleshshade', 'Flesh Wash'], ['Seraphim Sepia', 'Soft Tone', 'Sepia Wash'],
  ['Biel-Tan Green', 'Green Tone', 'Green Wash'], ['Drakenhof Nightshade', 'Blue Tone', 'Blue Wash'],
  ['Druchii Violet', 'Purple Tone'], ['Carroburg Crimson', 'Red Tone', 'Red Wash']
].map(g => new Set(g.map(norm)));
const washOf = p => p.kind === 'w' && /^(Citadel|Army Painter|Vallejo Game Color)$/.test(p.group) ? WASHES.find(g => g.has(p.n.replace(/ gloss$/, ''))) : null;

// Xpress Color et Contrast : équivalents publiés, ignorés si les teintes sont vraiment différentes
const advised = (a, b) => [[a, b], [b, a]].some(([x, c]) => x.group === 'Vallejo Xpress Color' && c.brand === 'Citadel' && c.kind === 'c' && norm(XPRESS[x.code] || '') === c.n) && de(a.lab, b.lab) < 20;

// ---------- recherche ----------
function typo(a, b) { // distance d'édition
  let row = [...Array(b.length + 1).keys()];
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] !== b[j - 1]));
    row = next;
  }
  return row[b.length];
}
function search(text) {
  const q = norm(text), c = q.replace(/ /g, ''), words = q.split(' ');
  if (!q) return [];
  const digits = /\d/.test(c), hits = [];
  for (const p of P) {
    let s = 99;
    if (digits && p.codes.includes(c)) s = 0;
    else if (digits && c.length >= 3 && p.codes.some(k => k.startsWith(c) || (/^\d{3}$/.test(c) && k.length === 5 && k.endsWith(c)))) s = 1;
    else if (p.n === q) s = 1;
    else if (p.n.startsWith(q)) s = 2;
    else if (words.every(w => p.n.includes(w))) s = 3;
    else if (words.every(w => p.all.includes(w))) s = 4;
    if (s < 99) hits.push([s, p]);
  }
  if (!hits.length && c.length > 3 && !digits) for (const p of P) {
    const d = typo(q, p.n);
    if (d <= Math.max(1, Math.floor(q.length / 4))) hits.push([10 + d, p]);
  }
  return hits.sort((a, b) => a[0] - b[0] || GROUPS.indexOf(a[1].group) - GROUPS.indexOf(b[1].group) || a[1].n.length - b[1].n.length).slice(0, 40).map(h => h[1]);
}

// ---------- affichage ----------
const store = { get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} } };
const DEFAULT = GROUPS.filter(g => FIRST.includes(g) && g !== 'Vallejo, autres gammes');
const saved = store.get('marques');
let shown = new Set(Array.isArray(saved) ? saved.filter(g => GROUPS.includes(g)) : DEFAULT);
// Marque ajoutée depuis le dernier passage : visible, sans toucher aux autres choix enregistrés
if (saved && !store.get('xpress')) { shown.add('Vallejo Xpress Color'); store.set('marques', [...shown]); }
store.set('xpress', 1);
let cur = null;
const label = p => [p.code, p.range, KIND[p.kind]].filter(Boolean).join(', ');
// Dessin du pot : une forme par type de flacon, teinte réelle du catalogue, étiquette au nom du pot.
const SHAPES = {
  // pot à clapet
  flip: {box: '0 0 160 170', label: [24, 78, 112, 58, '#17181a', '#fff'], art: '<path d="M14 48h132l-9 116q-1 6-7 6H30q-6 0-7-6z" fill="#e9ecee"/><path d="M19 62h122l-8 98q0 4-5 4H32q-5 0-5-4z" fill="#C"/><path d="M12 50V34q0-14 14-14h108q14 0 14 14v16z" fill="#1d1e20"/><path d="M22 26h116" stroke="#fff4" stroke-width="3" stroke-linecap="round"/><path d="M58 20V9q0-5 5-5h34q5 0 5 5v11z" fill="#2c2d30"/>@<path d="M14 48h132l-9 116q-1 6-7 6H30q-6 0-7-6z" fill="url(#shine)"/>'},
  // flacon compte-gouttes
  drop: {box: '0 0 110 240', label: [8, 128, 94, 76, '#fff', '#151515'], art: '<path d="M46 6q9-6 18 0l9 60H37z" fill="#f3f3f1"/><path d="M37 34h36l5 38H32z" fill="#dcdcd9"/><rect x="28" y="70" width="54" height="14" rx="3" fill="#ececea"/><path d="M30 84h50q22 8 22 32v114q0 10-10 10H18q-10 0-10-10V116q0-24 22-32z" fill="#C"/>@<path d="M30 84h50q22 8 22 32v114q0 10-10 10H18q-10 0-10-10V116q0-24 22-32z" fill="url(#shine)"/><path d="M46 6q9-6 18 0l9 60H37z" fill="url(#shine)"/>'},
  // bocal en verre à couvercle vissé
  jar: {box: '0 0 150 160', label: [12, 78, 126, 56, '#fff', '#151515'], art: '<path d="M26 44h98q18 6 18 24v80q0 12-12 12H20q-12 0-12-12V68q0-18 18-24z" fill="#dfe6e8"/><path d="M28 56h94q14 4 14 18v70q0 10-10 10H24q-10 0-10-10V74q0-14 14-18z" fill="#C"/><rect x="18" y="4" width="114" height="42" rx="7" fill="#f4f4f2"/><path d="M30 10v30M42 10v30M54 10v30M66 10v30M78 10v30M90 10v30M102 10v30M114 10v30" stroke="#0002" stroke-width="3"/>@<path d="M26 44h98q18 6 18 24v80q0 12-12 12H20q-12 0-12-12V68q0-18 18-24z" fill="url(#shine)"/><rect x="18" y="4" width="114" height="42" rx="7" fill="url(#shine)"/>'},
  // petite boîte en métal
  tin: {box: '0 0 150 150', label: [12, 58, 126, 62, '#fff', '#151515'], art: '<path d="M12 24h126v112q0 12-63 12T12 136z" fill="#C"/><ellipse cx="75" cy="24" rx="66" ry="17" fill="#c9cccf"/><ellipse cx="75" cy="22" rx="56" ry="12" fill="#eceeef"/><ellipse cx="75" cy="23" rx="46" ry="8.500" fill="#C"/>@<path d="M12 24h126v112q0 12-63 12T12 136z" fill="url(#shine)"/>'}
};
const shapeOf = b => /^(Citadel|P3|Coat|Foundry)/.test(b) ? 'flip' : b === 'Tamiya' ? 'jar' : /^(Humbrol|Revell)/.test(b) ? 'tin' : 'drop';
function lines(name) { // nom coupé en 3 lignes au plus
  const out = [''], max = Math.max(11, ...name.split(' ').map(w => w.length));
  for (const w of name.split(' ')) { const l = out[out.length - 1]; if (l && (l + ' ' + w).length > max && out.length < 3) out.push(w); else out[out.length - 1] = (l + ' ' + w).trim(); }
  return out;
}
function pot(p, small) {
  const s = SHAPES[shapeOf(p.brand)], [x, y, w, h, paper, ink] = s.label;
  let text = '';
  if (small) text = `<path d="M${x + 10} ${y + h * .4}h${w * .6}M${x + 10} ${y + h * .68}h${w * .38}" stroke="${ink}" stroke-width="7"/>`;
  else {
    const L = lines(p.name), size = Math.min(17, (w - 14) / (.5 * Math.max(...L.map(l => l.length))), (h - 30) / L.length), mid = x + w / 2;
    text = `<g fill="${ink}" text-anchor="middle" font-family="Barlow Condensed,Arial Narrow,sans-serif"><text x="${mid}" y="${y + 12}" font-size="9">${esc(p.brand)}</text>`
      + L.map((l, i) => `<text x="${mid}" y="${y + 14 + (h - 28 - L.length * size) / 2 + size * (i + .85)}" font-size="${size}" font-weight="700">${esc(l)}</text>`).join('')
      + `<text x="${mid}" y="${y + h - 5}" font-size="9">${esc(p.code || p.range)}</text></g>`;
  }
  const label = `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${paper}"/>${text}`;
  return `<svg viewBox="${s.box}">${s.art.replace(/#C"/g, `#${p.hex}"`).replace('@', () => label)}</svg>`;
}
const word = d => d < 2 ? 'quasi identique' : d < 5 ? 'très proche' : d < 10 ? 'proche' : 'approchant';

const has = (g, k) => P.some(p => p.group === g && p.kind === k);
function matches(src, group) {
  const kind = src.kind === 'c' && !has(group, 'c') ? 'o' : src.kind; // pas de contraste dans la gamme : teinte opaque
  const wash = src.id && washOf(src), names = new Set(), out = [];
  const pool = P.filter(p => p.group === group && p.kind === kind && p !== src)
    .map(p => ({p, d: de(src.lab, p.lab), u: !!wash && wash === washOf(p) ? 'même usage' : src.id && advised(src, p) ? 'conseillé' : ''})).sort((a, b) => !!b.u - !!a.u || a.d - b.d);
  for (const m of pool) {
    if ((m.d > 18 && !m.u) || out.length === 4) break;
    const k = m.p.brand === 'Citadel' ? m.p.n : m.p.n + m.p.code;
    if (!names.has(k)) { names.add(k); out.push(m); }
  }
  return out;
}
function draw() {
  const h = cur.hex, dark = cur.lab[0] < 58, hero = $('hero');
  hero.style.background = '#' + h; hero.style.color = dark ? '#fff' : '#000';
  $('hb').textContent = cur.brand; $('hn').textContent = cur.name;
  $('hd').textContent = [label(cur), '#' + h].filter(Boolean).join(', ');
  $('pot').innerHTML = cur.id ? pot(cur) : '';
  $('photo').hidden = !cur.id;
  if (cur.id) $('photo').href = 'https://www.google.com/search?udm=2&q=' + encodeURIComponent([cur.brand.replace(/ \(.*/, ''), cur.range, cur.name, cur.code, 'paint'].filter(Boolean).join(' '));
  const prev = past[past.length - 1];
  $('back').hidden = !prev;
  if (prev) $('back').textContent = '← Retour à ' + prev.p.name;
  const left = $('chips').scrollLeft;
  $('chips').innerHTML = GROUPS.map((g, i) => `<button id="c${i}" data-g="${i}" aria-pressed="${shown.has(g)}">${esc(g)}</button>`).join('');
  $('chips').scrollLeft = left;
  const groups = GROUPS.filter(g => shown.has(g) && g !== cur.group && (g !== 'Vallejo Xpress Color' || cur.kind === 'c'));
  $('out').innerHTML = groups.map(g => {
    const m = matches(cur, g);
    return `<section><h3>${esc(g)}</h3>` + (m.length ? m.map(({p, d, u}) =>
      `<button class="m" data-id="${p.id}"><span class="pic">${pot(p, true)}</span><i style="background:linear-gradient(90deg,#${h} 50%,#${p.hex} 50%)"></i><span><b>${esc(p.name)}</b><small>${esc(label(p))}</small></span><em>${u ? u : cur.kind === 'c' && p.kind === 'o' ? 'teinte seule, opaque' : word(d)}</em></button>`).join('')
      : `<p class="no">${has(g, cur.kind) || cur.kind === 'c' ? 'Rien d\'assez proche dans cette gamme.' : `Aucun pot de type « ${KIND[cur.kind]} » répertorié ici pour cette gamme.`}</p>`) + '</section>';
  }).join('') || '<p class="no">Choisis au moins une marque ci-dessus.</p>';
}
const past = []; // pots consultés avant celui affiché, avec la position dans la page
function url(p, push) { try { history[push ? 'pushState' : 'replaceState'](null, '', '#' + (p.id || 'couleur')); } catch {} }
function show(p) { // nouvelle consultation
  if (cur && p !== cur) {
    if (cur.id || p.id) past.push({p: cur, y: scrollY}); // glisser dans le sélecteur de couleur = une seule étape
    if (past.length > 50) past.shift();
    url(p, !!(cur.id || p.id));
  }
  cur = p; draw();
}
function back(fromBrowser) {
  const b = past.pop(); if (!b) return;
  cur = b.p; if (!fromBrowser) url(cur);
  draw(); scrollTo({top: b.y});
}

let hits = [], sel = 0;
const close = () => { $('list').hidden = true; $('q').setAttribute('aria-expanded', 'false'); $('q').removeAttribute('aria-activedescendant'); };
function mark() {
  [...$('list').children].forEach((li, i) => { if (li.id) li.setAttribute('aria-selected', i === sel); });
  const li = $('o' + sel);
  if (li) { li.scrollIntoView({block: 'nearest'}); $('q').setAttribute('aria-activedescendant', li.id); }
}
function suggest() {
  const t = $('q').value;
  if (!norm(t)) return close();
  hits = search(t); sel = 0;
  $('list').innerHTML = hits.map((p, i) => `<li role="option" id="o${i}" data-i="${i}"><i style="background:#${p.hex}"></i><span>${esc(p.name)}<small>${esc([p.brand, label(p)].join(', '))}</small></span></li>`).join('')
    || '<li class="none">Aucun pot trouvé. Essaie le nom anglais écrit sur l\'étiquette, ou une partie du nom.</li>';
  $('list').hidden = false; $('q').setAttribute('aria-expanded', 'true');
  mark();
}
function choose(p) { if (!p) return; $('q').value = ''; close(); $('q').blur(); show(p); scrollTo({top: 0}); }

$('back').addEventListener('click', () => { back(); $($('back').hidden ? 'q' : 'back').focus({preventScroll: true}); });
$('q').addEventListener('input', suggest);
$('q').addEventListener('focus', suggest);
$('q').addEventListener('keydown', e => {
  if (e.key === 'Escape') return close();
  if (e.key === 'Enter') { e.preventDefault(); if (!$('list').hidden) choose(hits[sel]); return; }
  const d = {ArrowDown: 1, ArrowUp: -1}[e.key];
  if (d && hits.length) { e.preventDefault(); sel = (sel + d + hits.length) % hits.length; mark(); }
});
$('list').addEventListener('click', e => { const li = e.target.closest('[data-i]'); if (li) choose(hits[li.dataset.i]); });
document.addEventListener('pointerdown', e => { if (!e.target.closest('.box')) close(); });
$('chips').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  const g = GROUPS[b.dataset.g];
  shown.has(g) ? shown.delete(g) : shown.add(g);
  store.set('marques', [...shown]); draw(); $(b.id).focus();
});
$('out').addEventListener('click', e => { const b = e.target.closest('[data-id]'); if (b) { show(byId.get(b.dataset.id)); scrollTo({top: 0}); } });
$('colour').addEventListener('input', e => {
  const hex = e.target.value.slice(1).toUpperCase();
  show({brand: 'Couleur choisie', range: '', name: '#' + hex, hex, kind: 'o', code: '', lab: lab(hex)});
});
const fromHash = () => byId.get(location.hash.slice(1)); // les identifiants sont en ASCII
// Bouton ou geste « précédent » du navigateur
addEventListener('popstate', () => {
  const id = location.hash.slice(1), top = past[past.length - 1];
  if (top && (top.p.id || 'couleur') === id) return back(true);
  const p = fromHash(); if (p && p !== cur) { cur = p; draw(); }
});
cur = fromHash() || byId.get('citadel-base-mephiston-red') || P[0];
url(cur); draw();
// Téléchargement : appli.html est la version en un seul fichier. Le bouton n'apparaît que là où l'enregistrement est possible.
window.claude?.use?.('downloads').then(dl => {
  if (!dl) return;
  $('dl').hidden = false;
  $('dl').addEventListener('click', async () => {
    $('dl').disabled = true; $('dlmsg').textContent = '';
    try {
      const r = await fetch('appli.html');
      if (!r.ok) throw new Error(r.status);
      await dl.save({filename: 'equivalences-peinture.html', data: new Blob([await r.arrayBuffer()], {type: 'text/html'})});
      $('dlmsg').textContent = 'Fichier enregistré. Ouvre-le dans un navigateur : il marche sans connexion.';
    } catch { $('dlmsg').textContent = "Le fichier n'a pas été enregistré. Appuie de nouveau sur le bouton pour réessayer."; }
    $('dl').disabled = false;
  });
}).catch(() => {});
$('boot').remove();

// Version hébergée : installation sur l'écran d'accueil et usage hors ligne
if (/\.github\.io$|^localhost$/.test(location.hostname) && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
  let ask = null;
  const installed = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  $('add').hidden = !!installed;
  addEventListener('beforeinstallprompt', e => { e.preventDefault(); ask = e; });
  addEventListener('appinstalled', () => { $('add').hidden = true; $('dlmsg').textContent = "C'est fait : l'icône est sur ton écran d'accueil."; });
  $('add').addEventListener('click', () => {
    if (ask) { ask.prompt(); ask = null; return; }
    $('dlmsg').textContent = /iPhone|iPad|Macintosh/.test(navigator.userAgent)
      ? "Dans Safari, appuie sur Partager, puis sur « Sur l'écran d'accueil »."
      : "Ouvre le menu du navigateur (⋮), puis « Ajouter à l'écran d'accueil » ou « Installer l'application ».";
  });
}
window.APP = {de, search, matches, P, GROUPS};
}
