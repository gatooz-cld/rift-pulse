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
const vGroup = r => /^Game Color/.test(r) ? 'Vallejo Game Color' : /^Model Color|Model Wash|Panzer Aces/.test(r) ? 'Vallejo Model Color'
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
const FIRST = ['Citadel', 'Vallejo Game Color', 'Vallejo Model Color', 'Vallejo Air', 'Vallejo, autres gammes', 'Army Painter', 'AK Interactive', 'Scale75', 'Pro Acryl', 'Tamiya', 'Ammo Mig', 'Reaper', 'P3 Formula', 'Green Stuff World'];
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
let cur = null;
const label = p => [p.code, p.range, KIND[p.kind]].filter(Boolean).join(', ');
const dropper = g => !/^(Citadel|Tamiya|P3|Humbrol|Revell|Coat|Foundry)/.test(g);
function pot(hex, bottle) {
  const body = bottle
    ? '<path d="M99 20h22l8 62H91z" fill="#f4f4f4"/><path d="M110 20h11l8 62h-19z" fill="#cfcfcf"/><rect x="80" y="82" width="60" height="22" rx="3" fill="#e4e4e4"/><path d="M80 104h60q24 8 24 38v118H56V142q0-30 24-38z" fill="#fff"/><path d="M62 150h96v110H62z" fill="#C"/><path d="M130 104h10q24 8 24 38v118h-34z" fill="#0002"/><rect x="56" y="176" width="108" height="54" fill="#fff"/><rect x="68" y="190" width="56" height="7" fill="#222"/><rect x="68" y="205" width="36" height="6" fill="#888"/>'
    : '<path d="M46 96h128v-26q0-14-14-14H60q-14 0-14 14z" fill="#2a2a2a"/><path d="M130 56h30q14 0 14 14v26h-44z" fill="#111"/><rect x="92" y="38" width="36" height="20" rx="4" fill="#2a2a2a"/><path d="M40 96h140l-12 164H52z" fill="#f2f2f2"/><path d="M45 112h130l-10.500 148H55.500z" fill="#C"/><path d="M140 96h40l-12 164h-28z" fill="#0002"/><path d="M47 150h126l-4 58H51z" fill="#161616"/><rect x="66" y="168" width="60" height="8" fill="#fff"/><rect x="66" y="184" width="38" height="6" fill="#aaa"/>';
  return `<svg viewBox="30 14 160 246"><ellipse cx="116" cy="260" rx="74" ry="7" fill="#0004"/>${body.replace(/#C"/g, `#${hex}"`)}</svg>`;
}
const word = d => d < 2 ? 'quasi identique' : d < 5 ? 'très proche' : d < 10 ? 'proche' : 'approchant';

const has = (g, k) => P.some(p => p.group === g && p.kind === k);
function matches(src, group) {
  const kind = src.kind === 'c' && !has(group, 'c') ? 'o' : src.kind; // pas de contraste dans la gamme : teinte opaque
  const wash = src.id && washOf(src), names = new Set(), out = [];
  const pool = P.filter(p => p.group === group && p.kind === kind && p !== src)
    .map(p => ({p, d: de(src.lab, p.lab), u: !!wash && wash === washOf(p)})).sort((a, b) => b.u - a.u || a.d - b.d);
  for (const m of pool) {
    if ((m.d > 18 && !m.u) || out.length === 4) break;
    const k = m.p.n + m.p.code;
    if (!names.has(k)) { names.add(k); out.push(m); }
  }
  return out;
}
function draw() {
  const h = cur.hex, dark = cur.lab[0] < 58, hero = $('hero');
  hero.style.background = '#' + h; hero.style.color = dark ? '#fff' : '#000';
  $('hb').textContent = cur.brand; $('hn').textContent = cur.name;
  $('hd').textContent = [label(cur), '#' + h].filter(Boolean).join(', ');
  $('pot').innerHTML = pot(h, dropper(cur.group || ''));
  const left = $('chips').scrollLeft;
  $('chips').innerHTML = GROUPS.map((g, i) => `<button id="c${i}" data-g="${i}" aria-pressed="${shown.has(g)}">${esc(g)}</button>`).join('');
  $('chips').scrollLeft = left;
  const groups = GROUPS.filter(g => shown.has(g) && g !== cur.group);
  $('out').innerHTML = groups.map(g => {
    const m = matches(cur, g);
    return `<section><h3>${esc(g)}</h3>` + (m.length ? m.map(({p, d, u}) =>
      `<button class="m" data-id="${p.id}"><i style="background:linear-gradient(90deg,#${h} 50%,#${p.hex} 50%)"></i><span><b>${esc(p.name)}</b><small>${esc(label(p))}</small></span><em>${u ? 'même usage' : cur.kind === 'c' && p.kind === 'o' ? 'teinte seule, opaque' : word(d)}</em></button>`).join('')
      : `<p class="no">${has(g, cur.kind) || cur.kind === 'c' ? 'Rien d\'assez proche dans cette gamme.' : `Aucun pot de type « ${KIND[cur.kind]} » répertorié ici pour cette gamme.`}</p>`) + '</section>';
  }).join('') || '<p class="no">Choisis au moins une marque ci-dessus.</p>';
}
function show(p, hash) {
  cur = p;
  if (hash) try { history.replaceState(null, '', '#' + p.id); } catch {}
  draw();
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
function choose(p) { if (!p) return; $('q').value = ''; close(); $('q').blur(); show(p, true); }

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
$('out').addEventListener('click', e => { const b = e.target.closest('[data-id]'); if (b) { show(byId.get(b.dataset.id), true); scrollTo({top: 0}); } });
$('colour').addEventListener('input', e => {
  const hex = e.target.value.slice(1).toUpperCase();
  show({brand: 'Couleur choisie', range: '', name: '#' + hex, hex, kind: 'o', code: '', lab: lab(hex)});
});
const fromHash = () => byId.get(decodeURIComponent(location.hash.slice(1)));
addEventListener('hashchange', () => { const p = fromHash(); if (p) show(p); });
show(fromHash() || byId.get('citadel-base-mephiston-red') || P[0]);
window.APP = {de, search, matches, P, GROUPS};
}
