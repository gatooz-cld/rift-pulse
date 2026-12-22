/* global DDragon, Common, Objectives, Benchmarks */
const api = window.riftPulse;
const $ = (id) => document.getElementById(id);
const { esc, fmtTime, fmtGold, playerName, findMe, riotKey, POSITIONS, QUEUES } = Common;
const { TIER_LABELS } = Benchmarks;

const PHASES = {
  None: 'Dans le client', Lobby: 'Dans un salon', Matchmaking: 'Recherche de partie…',
  ReadyCheck: 'Partie trouvée !', ChampSelect: 'Sélection des champions', GameStart: 'Lancement de la partie',
  InProgress: 'En partie', Reconnect: 'Reconnexion requise', WaitingForStats: 'Attente des stats',
  PreEndOfGame: 'Fin de partie', EndOfGame: 'Fin de partie',
};
const TIER_SHORT = {
  IRON: 'Fer', BRONZE: 'Bronze', SILVER: 'Argent', GOLD: 'Or', PLATINUM: 'Plat', EMERALD: 'Éme',
  DIAMOND: 'Diam', MASTER: 'Maître', GRANDMASTER: 'GM', CHALLENGER: 'Chall',
};
const OBJ_ICONS = { dragon: '🐉', grubs: '🪲', herald: '👁️', atakhan: '🌑', baron: '👑' };

const state = {
  tab: 'live', client: { connected: false }, gameStatus: 'none', data: null, csHistory: [], alwaysOnTop: false,
  settings: {}, history: { games: [], rates: null }, champSelect: null, playersInfo: {}, jungleTimers: {}, hotkeys: null,
};

const imgTag = (src, cls, alt) => (src ? `<img class="${cls}" src="${esc(src)}" alt="${esc(alt)}">` : `<span class="${cls} ph"></span>`);
const isApex = (tier) => ['MASTER', 'GRANDMASTER', 'CHALLENGER'].includes(tier);

function show(viewId) {
  for (const v of document.querySelectorAll('#tab-live .view')) v.classList.toggle('hidden', v.id !== viewId);
}
function setPill(el, on, text) {
  el.textContent = text;
  el.classList.toggle('on', on);
  el.classList.toggle('off', !on);
}
function rankBadge(q) {
  if (!q) return '<span class="rank-badge unranked">Non classé</span>';
  const total = (q.wins || 0) + (q.losses || 0);
  const wr = total ? Math.round((q.wins / total) * 100) : null;
  return `<span class="rank-badge tier-${esc(q.tier.toLowerCase())}">${esc(TIER_SHORT[q.tier] || q.tier)}${isApex(q.tier) ? '' : ' ' + esc(q.division)}</span>`
    + (wr != null ? ` <span class="wr ${wr >= 55 ? 'good' : wr < 47 ? 'bad' : ''}">${wr}% <small>(${total})</small></span>` : '');
}

// ===================== RENDU GLOBAL =====================
function render() {
  const { client, gameStatus } = state;
  setPill($('pill-client'), client.connected, client.connected ? 'Client : connecté' : 'Client : non détecté');
  setPill($('pill-game'), gameStatus === 'ingame', gameStatus === 'ingame' ? 'En partie' : gameStatus === 'loading' ? 'Chargement…' : 'Aucune partie');
  $('game-clock').classList.toggle('hidden', gameStatus !== 'ingame');
  for (const t of document.querySelectorAll('.tab')) t.classList.toggle('active', t.dataset.tab === state.tab);
  for (const p of document.querySelectorAll('.tab-page')) p.classList.toggle('hidden', p.id !== `tab-${state.tab}`);

  renderDisplayBanner();
  if (state.tab === 'live') {
    if (gameStatus === 'ingame' && state.data) { show('view-game'); renderGame(state.data); }
    else if (gameStatus === 'loading') show('view-loading');
    else if (client.connected) { show('view-lobby'); renderLobby(client); }
    else show('view-waiting');
  } else if (state.tab === 'history') renderHistory();
  else if (state.tab === 'settings') renderSettings();
  else if (state.tab === 'coach') renderCoach();
  else if (state.tab === 'stats') renderStats();
  else if (state.tab === 'matchups') initMatchupsTab();
}

// ===================== LOBBY + SÉLECTION =====================
function rankHtml(label, q) {
  if (!q || !q.tier || q.tier === 'NONE') return `<div class="muted small">${label}</div><div class="rank-tier">Non classé</div>`;
  const total = (q.wins || 0) + (q.losses || 0);
  const wr = total ? Math.round((q.wins / total) * 100) : 0;
  return `<div class="muted small">${label}</div>
    <div class="rank-tier tier-${esc(q.tier.toLowerCase())}">${esc(TIER_LABELS[q.tier] || q.tier)}${isApex(q.tier) ? '' : ' ' + esc(q.division)} · ${q.leaguePoints} LP</div>
    <div class="small">${q.wins}V ${q.losses}D · <b>${wr}%</b> de victoires</div>`;
}

function renderLobby(client) {
  const s = client.summoner || {};
  $('sum-name').textContent = s.gameName ? `${s.gameName}#${s.tagLine}` : (s.displayName || 'Invocateur');
  $('sum-level').textContent = s.summonerLevel ? `Niveau ${s.summonerLevel}` : '';
  const icon = s.profileIconId != null ? DDragon.profileIcon(s.profileIconId) : '';
  $('sum-icon').src = icon;
  $('sum-icon').style.visibility = icon ? 'visible' : 'hidden';
  $('rank-solo').innerHTML = rankHtml('Classé Solo/Duo', client.ranked && client.ranked.solo);
  $('rank-flex').innerHTML = rankHtml('Classé Flex', client.ranked && client.ranked.flex);
  $('phase-label').textContent = PHASES[client.phase] || client.phase || '—';

  const recent = (state.history.games || []).filter((g) => !g.remake).slice(0, 10);
  if (recent.length) {
    const w = recent.filter((g) => g.win).length;
    $('recent-form').innerHTML = `<div class="muted small">Forme récente (${recent.length} parties)</div>
      <div class="form-dots">${recent.map((g) => `<i class="${g.win ? 'w' : 'l'}" title="${esc(DDragon.championName(g.championId))}"></i>`).join('')}</div>
      <div class="small"><b class="${w / recent.length >= 0.5 ? 'good' : 'bad'}">${Math.round((w / recent.length) * 100)}%</b> de victoires</div>`;
  } else $('recent-form').innerHTML = '<div class="muted small">Forme récente</div><div class="rank-tier">—</div>';

  renderChampSelect();
  renderRecapCard();
}

function renderChampSelect() {
  const cs = state.champSelect;
  $('champselect').classList.toggle('hidden', !cs);
  renderPool();
  renderBansAndDuo();
  renderBuild();
  renderLaneCards();
  if (!cs) return;
  $('cs-timer').textContent = cs.timer && cs.timer.left ? `· ${Math.ceil(cs.timer.left / 1000)} s` : '';
  const champ = (p) => (p.championId
    ? `${imgTag(DDragon.championIconById(p.championId), 'cs-icon', '')}<span class="${p.locked ? '' : 'muted'}">${esc(DDragon.championName(p.championId))}${p.locked ? '' : ' (intention)'}</span>`
    : '<span class="cs-icon ph"></span><span class="muted">—</span>');
  $('cs-my').innerHTML = cs.myTeam.map((p) => `
    <div class="cs-row${p.isMe ? ' me' : ''}">
      <span class="cs-pos">${esc(POSITIONS[p.position] || '')}</span>
      <span class="cs-champ">${champ(p)}</span>
      <span class="cs-name">${esc(p.isMe ? 'Toi' : (p.name || 'Joueur masqué'))}</span>
      <span class="cs-rank">${p.info ? rankBadge(p.info.solo) : ''}${p.isMe ? '' : opggChampLine(p.name, p.championId)}</span>
    </div>`).join('');
  $('cs-their').innerHTML = cs.theirTeam.map((p) => `
    <div class="cs-row">
      <span class="cs-pos">${esc(POSITIONS[p.position] || '')}</span>
      <span class="cs-champ">${champ(p)}</span>
    </div>`).join('') || '<div class="muted small">Picks adverses pas encore visibles</div>';
}


// ===================== BUILD RECOMMANDÉE (sélection des champions) =====================
const POS_LABEL = { top: 'Top', jungle: 'Jungle', mid: 'Mid', adc: 'ADC', support: 'Support' };
const pctTxt = (x) => (x != null ? `${(x * 100).toFixed(1).replace('.', ',')} %` : '—');

function runePageHtml(p, i, selected) {
  const [ks, ...rest] = p.perkIds;
  const primary = rest.slice(0, 3);
  const secondary = rest.slice(3, 5);
  const shards = rest.slice(5);
  const icon = (id, cls) => imgTag(DDragon.runeIcon(id), cls, DDragon.runeName(id));
  return `<button class="rune-page${selected ? ' active' : ''}" data-page="${i}" title="${esc(p.perkIds.map((id) => DDragon.runeName(id)).join(' · '))}">
    <span class="rp-keystone">${icon(ks, 'rune-ks')}</span>
    <span class="rp-runes">
      <span class="rp-row">${icon(p.primaryStyleId, 'rune-style')}${primary.map((id) => icon(id, 'rune-sm')).join('')}</span>
      <span class="rp-row">${icon(p.subStyleId, 'rune-style')}${secondary.map((id) => icon(id, 'rune-sm')).join('')}</span>
    </span>
    <span class="rp-info"><b>${esc(DDragon.runeName(ks))}</b><small>${esc(p.primaryName || DDragon.runeName(p.primaryStyleId))} + ${esc(p.subName || DDragon.runeName(p.subStyleId))}</small>
      <small>${shards.map((id) => esc(DDragon.runeName(id))).join(' · ')}</small>
      <small>${pctTxt(p.winRate)} victoires · ${pctTxt(p.pickRate)} des joueurs</small></span>
  </button>`;
}

function itemsRow(label, block) {
  if (!block || !block.ids) return '';
  const names = block.names && typeof block.names[0] === 'string' ? block.names : block.ids.map((id) => DDragon.itemName(id));
  return `<div class="b-row"><span class="b-label">${label}</span><span class="b-items">${block.ids.map((id, k) => `<span class="item lg" title="${esc(names[k] || '')}">${imgTag(DDragon.itemIcon(id), '', names[k] || '')}</span>`).join('<i class="arrow">›</i>')}</span>
    <span class="small muted">${block.winRate != null ? `${pctTxt(block.winRate)} vict.` : ''}</span></div>`;
}

function renderBuild() {
  const b = state.builds || {};
  const inCs = Boolean(state.champSelect);
  $('build-card').classList.toggle('hidden', !inCs);
  if (!inCs) return;
  const input = b.input;
  $('build-auto').checked = Boolean(state.settings.autoApplyBuild);
  if (!input) {
    $('build-status').textContent = 'Survole ou verrouille ton champion : la build recommandée s\'affichera ici.';
    $('build-body').innerHTML = ''; $('build-tip').classList.add('hidden');
    $('build-source').textContent = ''; $('build-stats').textContent = '';
    $('build-apply').disabled = true;
    return;
  }
  $('build-position').value = input.position;
  const opts = [`<option value="">Auto${input.opponentId && input.opponentGuessed ? ` (${esc(input.opponentName)} probable)` : ''}</option>`]
    .concat(input.candidates.map((c) => `<option value="${c.id}">${esc(c.name)}</option>`))
    .concat(['<option value="0">Aucun — build méta générale</option>']);
  $('build-opponent').innerHTML = opts.join('');
  $('build-opponent').value = state.buildOverride != null ? String(state.buildOverride) : '';
  if (b.status === 'loading') $('build-status').textContent = `Recherche de la build ${esc(input.name)} ${POS_LABEL[input.position] || ''}${input.opponentName ? ` contre ${input.opponentName}` : ''}…`;
  else if (b.status === 'error') $('build-status').textContent = `⚠️ ${b.error}`;
  else $('build-status').textContent = '';
  const build = b.status === 'ready' ? b.build : null;
  $('build-apply').disabled = !build;
  if (!build) { $('build-body').innerHTML = ''; $('build-tip').classList.add('hidden'); return; }

  $('build-source').textContent = build.source === 'matchup' ? `contre ${input.opponentName || build.opponent}` : 'méta du patch';
  $('build-source').className = `build-badge ${build.source}`;
  $('build-stats').textContent = build.source === 'matchup'
    ? `${input.name} vs ${input.opponentName} : ${pctTxt(build.winRate)} de victoires sur ${(build.games || 0).toLocaleString('fr-FR')} parties`
    : `${input.name} ${POS_LABEL[input.position]} : ${pctTxt(build.winRate)} de victoires · ${pctTxt(build.pickRate)} de présence`;

  const tips = [];
  if (build.laneAdvantage) tips.push(`Avantage en lane : <b>${esc(build.laneAdvantage === build.champion ? input.name : (build.laneAdvantage === build.opponent ? input.opponentName : build.laneAdvantage))}</b>`);
  if (build.playStyle) tips.push(`Style conseillé : <b>${esc({ aggressive: 'agressif', even: 'équilibré', passive: 'prudent', defensive: 'prudent' }[build.playStyle] || build.playStyle)}</b>`);
  if (build.tip) tips.push(`💡 ${esc(build.tip)} <span class="muted small">(conseil OP.GG${build.tipTranslated ? ', traduit automatiquement' : ', en anglais : traduction indisponible pour le moment'})</span>`);
  $('build-tip').classList.toggle('hidden', !tips.length);
  $('build-tip').innerHTML = tips.join('<br>');

  const spells = (build.spells || []).slice(0, 2).map((sp, k) => `<span class="b-spells${k === 0 ? ' main' : ''}">${sp.ids.map((id) => `<span title="${esc(DDragon.spellName(id))}">${imgTag(DDragon.spellIcon(id), 'spell-icon', '')}</span>`).join('')}<small>${pctTxt(sp.pickRate)}</small></span>`).join('');
  const skills = build.skills && build.skills.order ? `<div class="b-row"><span class="b-label">Compétences</span><span class="b-skills">${build.skills.order.slice(0, 15).map((k) => `<i class="sk sk-${k}">${k}</i>`).join('')}</span></div>` : '';
  $('build-body').innerHTML = `
    <div class="b-section-title">Pages de runes <span class="muted small">(clique pour choisir celle à appliquer)</span></div>
    <div class="rune-pages">${(build.runePages || []).map((p, i) => runePageHtml(p, i, i === (b.pageIndex || 0))).join('')}</div>
    <div class="b-row"><span class="b-label">Sorts</span>${spells}</div>
    ${itemsRow('Départ', build.starter)}
    ${itemsRow('Principaux', build.core)}
    ${itemsRow('Bottes', build.boots)}
    ${build.situational && build.situational.length ? `<div class="b-row"><span class="b-label">Selon la partie</span><span class="b-items">${build.situational.map((x) => x.ids.map((id) => `<span class="item lg" title="${esc((x.names || [])[0] || DDragon.itemName(id))}">${imgTag(DDragon.itemIcon(id), '', '')}</span>`).join('')).join('')}</span></div>` : ''}
    ${skills}`;

  const a = b.applied;
  $('build-result').innerHTML = a ? (a.errors.length
    ? `<span class="bad">⚠️ ${esc(a.errors.join(' · '))}</span>${a.done.length ? ` <span class="good">(appliqué : ${esc(a.done.join(', '))})</span>` : ''}`
    : `<span class="good">✓ Appliqué dans le client : ${esc(a.done.join(', '))}</span>`) : '';
}

$('build-body').addEventListener('click', async (e) => {
  const page = e.target.closest('[data-page]');
  if (page) { state.builds = await api.builds.selectPage(Number(page.dataset.page)); renderBuild(); }
});
$('build-position').addEventListener('change', (e) => api.builds.override({ position: e.target.value }));
$('build-opponent').addEventListener('change', (e) => {
  const v = e.target.value;
  state.buildOverride = v === '' ? null : Number(v);
  api.builds.override({ opponentId: v === '' ? null : Number(v) });
});
$('build-apply').addEventListener('click', async () => {
  $('build-apply').disabled = true;
  const res = await api.builds.apply();
  if (res.ok) state.builds = res.state;
  else $('build-result').innerHTML = `<span class="bad">⚠️ ${esc(res.error)}</span>`;
  renderBuild();
});
$('build-auto').addEventListener('change', (e) => api.setSettings({ autoApplyBuild: e.target.checked }));
api.builds.onState((st) => { state.builds = st; if (!st || st.status === 'idle') state.buildOverride = null; renderBuild(); });




// ===================== RÉCAP DE FIN DE PARTIE =====================
function openModal(html) { $('modal-body').innerHTML = html; $('modal').classList.remove('hidden'); fillRecapClips(); }

// ---------- Clips vidéo ----------
const fmtBytes = (b) => (b >= 1024 ** 3 ? `${(b / 1024 ** 3).toFixed(1).replace('.', ',')} Go` : `${Math.max(1, Math.round(b / 1024 ** 2))} Mo`);
const CLIP_ICONS = { death: '💀', kill: '⚔️', multikill: '🔥', objective: '🐉', fight: '💥' };
function clipListHtml(sess) {
  return sess.clips.map((c) => `<div class="clip-row">
      <span class="clip-icon">${CLIP_ICONS[c.type] || '🎬'}</span>
      <span class="clip-time">${c.gameTime != null ? fmtTime(c.gameTime) : ''}</span>
      <span class="clip-label">${esc(c.label)}</span>
      <span class="muted small">${c.seconds} s</span>
      <button class="btn small-btn" data-clip-play="${esc(c.file)}" data-clip-dir="${esc(sess.dir)}">▶ Voir</button>
    </div>`).join('');
}
async function fillRecapClips() {
  const el = document.querySelector('[data-rc-clips]');
  if (!el) return;
  const sess = await api.clips.forGame(el.dataset.rcClips);
  const box = document.querySelector('[data-rc-clips]');
  if (!box) return;
  box.innerHTML = sess && sess.clips.length
    ? `<div class="row-between"><h4>🎬 Clips de la partie (${sess.clips.length})</h4><button class="btn small-btn" data-clip-folder="${esc(sess.dir)}">📂 Ouvrir le dossier</button></div><div class="clip-list">${clipListHtml(sess)}</div>`
    : '';
}
document.addEventListener('click', (e) => {
  const play = e.target.closest('[data-clip-play]');
  if (play) { api.clips.play(play.dataset.clipDir, play.dataset.clipPlay); return; }
  const folder = e.target.closest('[data-clip-folder]');
  if (folder) api.clips.show(folder.dataset.clipFolder);
});
api.clips.onNew(() => fillRecapClips());

async function renderClipsSettings(st) {
  st = st || await api.clips.status();
  const c = Object.assign({ enabled: true, quality: '720p', maxGb: 10, moments: {} }, state.settings.clips || {});
  const m = Object.assign({ deaths: true, kills: true, objectives: true, fights: true }, c.moments || {});
  $('clips-enabled').checked = c.enabled !== false;
  document.querySelectorAll('[data-clip-moment]').forEach((x) => { x.checked = m[x.dataset.clipMoment] !== false; x.disabled = !$('clips-enabled').checked; });
  if (document.activeElement !== $('clips-quality')) $('clips-quality').value = c.quality || '720p';
  if (document.activeElement !== $('clips-max')) $('clips-max').value = String(c.maxGb || 10);
  const s = st.status || {};
  const rec = s.state === 'recording';
  $('clips-rec').classList.toggle('hidden', !rec);
  const parts = [];
  if (!st.available) parts.push('⚠️ Outil vidéo (FFmpeg) introuvable : réinstalle Rift Pulse.');
  else if (s.state === 'error') parts.push(`⚠️ ${s.message}`);
  else parts.push(rec ? `🔴 ${s.message}${st.recordingClips ? ` · ${st.recordingClips} clip(s) dans cette partie` : ''}.` : (c.enabled !== false ? `Prêt : l'enregistrement démarre tout seul au début de ta prochaine partie.${s.state === 'idle' && /clip/.test(s.message || '') ? ` ${s.message}.` : ''}` : 'Désactivé.'));
  if (s.encoder) parts.push(`Encodage : ${s.encoder}.`);
  if (st.usage) parts.push(`${st.usage.clips} clip(s) de ${st.usage.games} partie(s), ${fmtBytes(st.usage.bytes)} utilisés.`);
  $('clips-status').textContent = parts.join(' ');
}
api.clips.onStatus((st) => { if (state.settings) renderClipsSettings(st); });
async function saveClips(patch) {
  const st = await api.clips.set(patch);
  state.settings = { ...state.settings, clips: Object.assign({}, state.settings.clips || {}, patch, { moments: Object.assign({}, (state.settings.clips || {}).moments || {}, patch.moments || {}) }) };
  renderClipsSettings(st);
}
$('clips-enabled').addEventListener('change', (e) => saveClips({ enabled: e.target.checked }));
document.querySelectorAll('[data-clip-moment]').forEach((x) => x.addEventListener('change', () => saveClips({ moments: { [x.dataset.clipMoment]: x.checked } })));
$('clips-quality').addEventListener('change', (e) => saveClips({ quality: e.target.value }));
$('clips-max').addEventListener('change', (e) => saveClips({ maxGb: Number(e.target.value) }));
$('clips-folder').addEventListener('click', () => api.clips.openFolder());
function closeModal() { $('modal').classList.add('hidden'); }
$('modal-close').addEventListener('click', closeModal);
$('modal').addEventListener('click', (e) => { if (e.target.id === 'modal') closeModal(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeModal(); });

function recapHtml(r) {
  const p = r.payload; const j = p.joueur; const d = r.details || {}; const g = r.game || {};
  const pos = d.position || null;
  const lobby = state.stats ? Playstyle.lobbyRates(state.stats.games, state.stats.details) : {};
  const ref = pos && lobby[pos] && lobby[pos].players >= 5 ? { rates: lobby[pos], label: 'joueurs de tes parties' } : { rates: Benchmarks.getRates('AUTO', { role: pos, ownTier: state.client.ranked && state.client.ranked.solo && state.client.ranked.solo.tier }).rates, label: 'ton rang (estimation)' };
  const vsRef = (mine, refv, digits) => { const ratio = refv ? mine / refv : 1; const cls = ratio >= 1 ? 'good' : ratio >= 0.85 ? 'ok' : 'bad'; return `<span class="${cls}">${Math.round(ratio * 100)} %</span> de la moyenne (${refv.toFixed(digits)})`; };
  const minutes = g.duration ? g.duration / 60 : null;
  const tile = (label, value, sub) => `<div class="rc-tile"><div class="muted small">${label}</div><div class="rc-val">${value}</div><div class="small">${sub || ''}</div></div>`;
  const signed = (v, unit = '') => (v == null ? '—' : `<span class="${v >= 0 ? 'good' : 'bad'}">${v >= 0 ? '+' : ''}${Math.round(v)}${unit}</span>`);
  const goals = (r.goals || []).map((x) => `<div class="rc-goal">${x.result ? (x.result.hit ? '<b class="good">✓</b>' : '<b class="bad">✗</b>') : '<span class="muted">—</span>'} ${esc(goalText(x.goal))}${x.result ? ` <span class="muted small">(${Math.round(x.result.value * 100) / 100})</span>` : ' <span class="muted small">(donnée indisponible)</span>'}</div>`).join('');
  const deaths = (p.morts || []).map((m) => `<li><b>${esc(m.temps)}</b> — tué par ${esc(m.tue_par)}, ${m.ennemis_impliques} ennemi${m.ennemis_impliques > 1 ? 's' : ''}${m.endroit ? `, <span class="${/ennemie/.test(m.endroit) ? 'bad' : ''}">${esc(m.endroit)}</span>` : ''}</li>`).join('');
  const objs = (p.objectifs_chronologie || []).filter((o) => o.objectif !== 'TOWER_BUILDING').map((o) => `<li>${esc(o.temps)} — ${esc(o.objectif.replace(/_/g, ' ').toLowerCase())} <span class="${o.pris_par_equipe === 'alliée' ? 'good' : 'bad'}">(${esc(o.pris_par_equipe)})</span></li>`).join('');
  return `<div class="recap">
    <div class="rc-head ${j.victoire ? 'win' : 'loss'}">
      ${imgTag(DDragon.championIconById(g.championId), 'rc-icon', '')}
      <div><div class="rc-result">${esc(p.partie.resultat)} · ${esc(j.champion)}${j.poste ? ` <span class="muted">(${esc(j.poste)})</span>` : ''}</div>
      <div class="muted small">${esc(p.partie.file)} · ${esc(p.partie.duree)} · ${esc(p.partie.date)}</div></div>
      <div class="rc-kda"><b>${esc(j.kda)}</b><small class="muted">KDA</small></div>
    </div>
    <div class="rc-tiles">
      ${tile('CS', `${j.cs} <small>(${j.cs_min}/min)</small>`, minutes ? vsRef(j.cs_min, ref.rates.cs, 1) : '')}
      ${tile('CS à 10 min', d.cs10 != null ? d.cs10 : '—', d.csDiff10 != null ? `${signed(d.csDiff10)} vs ton adversaire` : '')}
      ${tile('Or à 10 min', d.goldDiff10 != null ? signed(d.goldDiff10, ' or') : '—', 'écart avec ton adversaire')}
      ${tile('Participation aux kills', `${j.participation_kills_pct} %`, `${j.part_degats_equipe_pct} % des dégâts de l'équipe`)}
      ${tile('Vision', `${j.vision} <small>(${minutes ? (j.vision / minutes).toFixed(2) : '—'}/min)</small>`, minutes ? vsRef(j.vision / minutes, ref.rates.vision, 2) : '')}
      ${tile('Morts', (p.morts || []).length, d.earlyDeaths != null ? `${d.earlyDeaths} avant 14 min` : '')}
    </div>
    <div class="muted small">Comparaison : ${esc(ref.label)} au même poste.</div>
    ${p.adversaire_direct ? `<div class="rc-vs">Face à <b>${esc(p.adversaire_direct.champion)}</b> : ${esc(p.adversaire_direct.kda)} KDA, ${p.adversaire_direct.cs} CS (${p.adversaire_direct.cs_min}/min), ${p.adversaire_direct.or} or</div>` : ''}
    <div class="rc-cols">
      <div><h4>Tes morts</h4>${deaths ? `<ul class="rc-list">${deaths}</ul>` : '<div class="muted small">Aucune 👏</div>'}</div>
      <div><h4>Objectifs de la partie</h4>${objs ? `<ul class="rc-list">${objs}</ul>` : '<div class="muted small">—</div>'}</div>
    </div>
    ${goals ? `<h4>Tes objectifs${pos ? ` en ${esc(Playstyle.POSITION_LABELS[pos])}` : ''}</h4>${goals}` : `<div class="muted small">${r.otherRoleGoals ? `Aucun objectif pour ce poste (${r.otherRoleGoals} pour d'autres postes).` : 'Ajoute tes objectifs de progression dans l\'onglet Statistiques pour les voir vérifiés ici.'}</div>`}
    <div class="rc-clips" data-rc-clips="${r.gameId}"></div>
    <div class="rc-actions"><button class="btn primary" data-recap-claude="${r.gameId}">🤖 Faire analyser par Claude</button></div>
  </div>`;
}

function renderRecapCard() {
  const r = state.recap;
  $('recap-card').classList.toggle('hidden', !r);
  if (!r) return;
  const j = r.payload.joueur;
  $('recap-card').innerHTML = `<div class="row-between"><div class="section-title">📋 Ta dernière partie</div><button class="cc-del" id="recap-dismiss" title="Masquer">✕</button></div>
    <div class="recap-mini"><span class="${j.victoire ? 'good' : 'bad'}"><b>${esc(r.payload.partie.resultat)}</b></span> avec <b>${esc(j.champion)}</b> · ${esc(j.kda)} · ${j.cs} CS (${j.cs_min}/min)${r.details && r.details.csDiff10 != null ? ` · ${r.details.csDiff10 >= 0 ? '+' : ''}${r.details.csDiff10} CS à 10 min` : ''}
    ${(r.goals || []).length ? ` · objectifs : <b>${r.goals.filter((x) => x.result && x.result.hit).length}/${r.goals.length}</b>` : ''}
    <button class="btn small-btn" id="recap-open">Voir le récap</button></div>`;
}

document.addEventListener('click', async (e) => {
  if (e.target.id === 'recap-open' && state.recap) { openModal(recapHtml(state.recap)); return; }
  if (e.target.id === 'recap-dismiss') { state.recap = null; api.recap.dismiss(); renderRecapCard(); return; }
  const btn = e.target.closest('[data-recap-game]');
  if (btn) {
    btn.disabled = true;
    const res = await api.recap.forGame(Number(btn.dataset.recapGame));
    btn.disabled = false;
    openModal(res.ok ? recapHtml(res.recap) : `<div class="msg error">⚠️ ${esc(res.error)}</div>`);
    return;
  }
  const cl = e.target.closest('[data-recap-claude]');
  if (cl) { closeModal(); prepareExport(api.coach.exportGame(Number(cl.dataset.recapClaude))); }
});
api.recap.onNew((r) => { state.recap = r; renderRecapCard(); });
api.recap.onOpen((r) => { state.recap = r; state.tab = 'live'; render(); openModal(recapHtml(r)); });

// ===================== INFOS OP.GG DES AUTRES JOUEURS =====================
// « 34 parties · 56 % » sur le champion qu'il joue, série de victoires 🔥
function opggChampLine(riotId, championId) {
  const pr = riotId && state.opggPlayers && state.opggPlayers[String(riotId).toLowerCase()];
  if (!pr || pr.error) return '';
  const parts = [];
  const c = championId ? (pr.champions || []).find((x) => String(x.id) === String(championId)) : null;
  if (c) parts.push(`<span class="${c.wins / c.games >= 0.5 ? 'good' : 'bad'}">${c.games} parties · ${Math.round((c.wins / c.games) * 100)} %</span> sur ce champion`);
  else if (championId && (pr.champions || []).length) parts.push('<span class="ok">peu joué cette saison</span>');
  if (pr.solo && pr.solo.hotStreak) parts.push('🔥 série de victoires');
  return parts.length ? `<div class="opgg-line small">${parts.join(' · ')}</div>` : '';
}
api.onOpggPlayers((d) => { state.opggPlayers = d || {}; if (state.champSelect || state.gameStatus === 'ingame') render(); });

// ===================== BANS CONSEILLÉS ET DUO BOT =====================
function renderBansAndDuo() {
  const p = state.pool || {};
  const inCs = Boolean(state.champSelect);
  const bans = p.bans;
  const showBans = inCs && bans && !bans.done && bans.list && bans.list.length;
  $('bans-card').classList.toggle('hidden', !showBans);
  if (showBans) {
    $('bans-ctx').textContent = bans.basedOn.length ? `contre tes champions : ${bans.basedOn.join(', ')}` : 'champions forts ce patch à ton poste';
    $('bans-list').innerHTML = bans.list.map((b) => `<div class="ban-item">
      ${imgTag(DDragon.championIconById(b.championId), 'pool-icon', b.name)}
      <div class="pool-main"><b>${esc(b.name)}</b><div class="pool-reasons">${b.reasons.map((r) => `<span class="reason ${r.kind}">${esc(r.text)}</span>`).join('')}</div></div>
      <button class="btn small-btn" data-ban-hover="${b.championId}">Survoler</button>
    </div>`).join('');
  }
  const duo = p.duo;
  const showDuo = inCs && duo && duo.mode && duo.mode !== 'waiting' && duo.list && duo.list.length;
  $('duo-card').classList.toggle('hidden', !showDuo);
  if (showDuo) {
    const pct = (x) => (x == null ? '—' : `${(x * 100).toFixed(1).replace('.', ',')} %`);
    $('duo-title').textContent = duo.mode === 'partners' ? `Meilleurs ${duo.partnerRole}s avec ${duo.myChampion}` : `Ce qui va bien avec ${duo.partnerChampion}`;
    $('duo-pair').innerHTML = duo.pair ? `Votre duo <b>${esc(duo.myChampion)} + ${esc(duo.pair.name || duo.partnerChampion)}</b> : ${duo.pair.winRate != null ? `<b class="${duo.pair.winRate >= 0.5 ? 'good' : 'bad'}">${pct(duo.pair.winRate)}</b> de victoires sur ${(duo.pair.games || 0).toLocaleString('fr-FR')} parties` : 'pas assez de parties ensemble pour juger'}` : '';
    $('duo-list').innerHTML = duo.list.map((x) => `<div class="duo-item${duo.pair && duo.pair.championId === x.championId ? ' active' : ''}">
      ${imgTag(DDragon.championIconById(x.championId), 'pool-icon', x.name)}
      <div><b>${esc(DDragon.championName(x.championId) || x.name)}</b><small class="muted">${x.games.toLocaleString('fr-FR')} parties</small></div>
      <b class="${x.winRate >= 0.5 ? 'good' : 'bad'}">${pct(x.winRate)}</b></div>`).join('');
  }
}
document.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-ban-hover]');
  if (!b) return;
  b.disabled = true;
  const r = await api.pool.hoverBan(Number(b.dataset.banHover));
  if (!r.ok) $('bans-ctx').textContent = `⚠️ ${r.error}`;
  else b.textContent = 'Survolé ✓';
});


// ===================== CONSEILS DE PHASE DE LANE =====================
function powerChart(lengths, meName, oppName) {
  const me = lengths.me || []; const opp = lengths.opp || [];
  if (me.length < 3) return '';
  const all = [...me, ...opp].map((g) => g.rate);
  const lo = Math.min(0.45, ...all) - 0.01; const hi = Math.max(0.55, ...all) + 0.01;
  const W = 300; const H = 90;
  const x = (i, n) => 20 + (i / (n - 1)) * (W - 30);
  const y = (r) => H - 6 - ((r - lo) / (hi - lo)) * (H - 12);
  const line = (l, cls) => `<polyline class="${cls}" points="${l.map((g, i) => `${x(i, l.length).toFixed(1)},${y(g.rate).toFixed(1)}`).join(' ')}"/>`;
  const labels = ['<25', '25', '30', '35', '40+'];
  return `<div class="pw-chart"><svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">
    <line x1="20" x2="${W - 10}" y1="${y(0.5).toFixed(1)}" y2="${y(0.5).toFixed(1)}" class="pw-mid"/>
    ${line(me, 'pw-me')}${opp.length >= 3 ? line(opp, 'pw-opp') : ''}
  </svg><div class="pw-axis">${me.map((_, i) => `<span>${labels[i] || ''}</span>`).join('')}</div><div class="pw-legend small"><span class="pw-k me"></span>${esc(meName)} <span class="pw-k opp"></span>${esc(oppName)} <span class="muted">— % de victoires selon la durée de la partie (min), la ligne = 50 %</span></div></div>`;
}

function laneAdviceHtml(a, { title = true, withBuild = false } = {}) {
  const v = a.verdict;
  const lvl = { favorable: ['Favorable', 'good'], equal: ['Équilibré', 'ok'], hard: ['Difficile', 'bad'] }[v.level];
  const li = (x) => `<li class="la-${x.kind || 'neutral'}">${x.label ? `<b>${esc(x.label)} :</b> ` : ''}${esc(x.text)}${x.translated ? ' <span class="muted small">(conseil OP.GG, traduit automatiquement)</span>' : x.en ? ' <span class="muted small">(conseil OP.GG, en anglais : traduction indisponible pour le moment)</span>' : ''}</li>`;
  const styleFr = { aggressive: 'agressif', even: 'équilibré', passive: 'prudent', defensive: 'prudent' }[v.style];
  const build = withBuild && a.build ? `<div class="la-build">
      <h4>Build conseillée dans ce match-up</h4>
      <div class="b-row">${a.build.runes ? `${imgTag(DDragon.runeIcon(a.build.runes.perkIds[0]), 'rune-ks-sm', '')}<b>${esc(DDragon.runeName(a.build.runes.perkIds[0]))}</b> <span class="muted small">${esc(a.build.runes.primaryName || '')} + ${esc(a.build.runes.subName || '')}</span>` : ''}</div>
      ${a.build.core ? `<div class="b-row"><span class="b-label">Objets</span><span class="b-items">${[...(a.build.starter ? [a.build.starter.ids[0]] : []), ...a.build.core.ids, ...(a.build.boots ? a.build.boots.ids : [])].map((id) => `<span class="item lg" title="${esc(DDragon.itemName(id))}">${imgTag(DDragon.itemIcon(id), '', '')}</span>`).join('')}</span></div>` : ''}
      ${a.build.skills ? `<div class="b-row"><span class="b-label">Compétences</span><span class="b-skills">${a.build.skills.order.slice(0, 15).map((k) => `<i class="sk sk-${k}">${k}</i>`).join('')}</span></div>` : ''}
      <div class="muted small">Pour l'appliquer en un clic, utilise la carte « Build recommandée » pendant la sélection des champions.</div>
    </div>` : '';
  return `${title ? `<div class="row-between"><div class="section-title">📘 Conseils de lane : ${esc(a.me.name)} contre ${esc(a.opp.name)}</div></div>` : ''}
    <div class="la-head">
      ${imgTag(DDragon.championIconById(a.me.id), 'pool-icon-lg', a.me.name)}<span class="la-vs">VS</span>${imgTag(DDragon.championIconById(a.opp.id), 'pool-icon-lg', a.opp.name)}
      <div class="la-verdict"><span class="la-pill ${lvl[1]}">${lvl[0]}</span>
        ${v.winRate != null ? `<b class="${lvl[1]}">${pctFr(v.winRate)}</b> de victoires pour ${esc(a.me.name)} sur ${(v.games || 0).toLocaleString('fr-FR')} parties` : ''}
        <div class="small">${esc(v.text)}${styleFr ? ` Style conseillé : <b>${styleFr}</b>.` : ''}</div></div>
    </div>
    ${powerChart(a.lengths || {}, a.me.name, a.opp.name)}
    <div class="la-grid">
      <div><h4>🗺️ Plan de jeu</h4><ul class="la-list">${a.plan.map(li).join('')}</ul></div>
      <div><h4>⏱️ Moments forts</h4><ul class="la-time">${a.timeline.map((t) => `<li class="${t.who}"><b>${esc(t.when)}</b> ${esc(t.text)}</li>`).join('')}</ul></div>
      <div><h4>⚠️ Attention</h4><ul class="la-list">${a.watch.map(li).join('') || '<li class="muted">—</li>'}</ul></div>
      <div><h4>📊 Toi dans ce match-up</h4><ul class="la-list">${a.mine.map(li).join('')}</ul>
        ${a.goal ? `<div class="la-goal">🎯 Objectif conseillé : <b>${esc(a.goal.text)}</b> <button class="btn small-btn" data-lane-goal='${esc(JSON.stringify({ type: a.goal.type, target: a.goal.target, position: a.position }))}'>Ajouter à mes objectifs</button></div>` : ''}</div>
    </div>${build}`;
}
const pctFr = (x) => `${(Math.round(x * 1000) / 10).toString().replace('.', ',')} %`;

function renderLaneCards() {
  const l = state.lane;
  const cs = l && l.context === 'champselect' && state.champSelect;
  const game = l && l.context === 'ingame' && state.gameStatus === 'ingame';
  $('lane-card').classList.toggle('hidden', !cs);
  $('lane-card-game').classList.toggle('hidden', !game);
  if (cs) $('lane-card').innerHTML = laneAdviceHtml(l.advice);
  if (game) $('lane-card-game').innerHTML = `<details class="lane-details" open><summary>📘 Conseils de lane : ${esc(l.advice.me.name)} contre ${esc(l.advice.opp.name)}</summary>${laneAdviceHtml(l.advice, { title: false })}</details>`;
}
api.lane.onAdvice((l) => { state.lane = l; renderLaneCards(); });

document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-lane-goal]');
  if (!b) return;
  const g = JSON.parse(b.dataset.laneGoal);
  const goals = state.settings.goals || [];
  if (!goals.some((x) => x.type === g.type && x.position === g.position && x.target === g.target)) {
    api.setSettings({ goals: [...goals, { id: `g${Date.now().toString(36)}`, ...g }] });
  }
  b.textContent = 'Ajouté ✓';
  b.disabled = true;
});

// ---------- Onglet Match-ups ----------
// Sélecteur de champion avec recherche : on tape, la liste se filtre (sans
// tenir compte des accents ni de la ponctuation, nom français ou anglais),
// flèches + Entrée au clavier, ou clic. Les icônes aident à repérer.
const normName = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/g, '');
const SEARCH_ALIASES = { MonkeyKing: 'wukong singe monkey' };
let muChampions = [];

function makeChampPicker(root) {
  const input = root.querySelector('.cp-input');
  const listEl = root.querySelector('.cp-list');
  let matches = [];
  let active = 0;
  let typed = false; // tant qu'on n'a rien tapé, on montre toute la liste
  const picker = {
    value: null,
    set(id) {
      const c = muChampions.find((x) => x.id === Number(id));
      if (!c) return;
      picker.value = c.id;
      input.value = c.name;
      root.dataset.value = String(c.id);
      root.style.setProperty('--cp-icon', '');
      const icon = DDragon.championIconById(c.id);
      root.classList.toggle('has-icon', Boolean(icon));
      if (icon) root.style.setProperty('--cp-icon', `url("${icon}")`);
    },
  };
  const score = (c, q) => {
    const n = normName(c.name); const a = normName(c.alias); const extra = SEARCH_ALIASES[c.alias] || '';
    if (n.startsWith(q)) return 0;
    if (a.startsWith(q)) return 1;
    if (c.name.split(/[\s'.&]+/).some((w) => normName(w).startsWith(q))) return 2;
    if (n.includes(q) || a.includes(q) || normName(extra).includes(q)) return 3;
    return -1;
  };
  function show() {
    const q = typed ? normName(input.value) : '';
    matches = muChampions.map((c) => ({ c, sc: q ? score(c, q) : 0 })).filter((x) => x.sc >= 0)
      .sort((x, y) => x.sc - y.sc || x.c.name.localeCompare(y.c.name, 'fr')).map((x) => x.c);
    active = Math.min(active, Math.max(0, matches.length - 1));
    listEl.innerHTML = matches.length
      ? matches.slice(0, typed ? 60 : matches.length).map((c, i) => `<div class="cp-item${i === active ? ' active' : ''}" data-cp="${c.id}">${imgTag(DDragon.championIconById(c.id), 'cp-icon', '')}<span class="cp-name">${esc(c.name)}</span></div>`).join('')
      : '<div class="cp-empty muted small">Aucun champion trouvé</div>';
    listEl.classList.remove('hidden');
    const el = listEl.querySelector('.cp-item.active');
    if (el) el.scrollIntoView({ block: 'nearest' });
  }
  const hide = () => listEl.classList.add('hidden');
  const choose = (id) => { picker.set(id); hide(); input.blur(); };
  input.addEventListener('focus', () => {
    typed = false; input.select();
    active = Math.max(0, muChampions.findIndex((c) => c.id === picker.value));
    show();
  });
  input.addEventListener('input', () => { typed = true; active = 0; show(); });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); active = Math.min(active + 1, Math.min(matches.length, typed ? 60 : matches.length) - 1); show(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); active = Math.max(active - 1, 0); show(); }
    else if (e.key === 'Enter') { e.preventDefault(); if (matches[active]) choose(matches[active].id); }
    else if (e.key === 'Escape') { if (picker.value) picker.set(picker.value); hide(); input.blur(); }
  });
  // mousedown (avant la perte de focus) pour que le clic soit bien pris en compte
  listEl.addEventListener('mousedown', (e) => { const it = e.target.closest('[data-cp]'); if (it) { e.preventDefault(); choose(Number(it.dataset.cp)); } });
  input.addEventListener('blur', () => setTimeout(() => { hide(); if (picker.value) picker.set(picker.value); }, 120));
  return picker;
}
const muPickers = { me: makeChampPicker($('mu-me')), opp: makeChampPicker($('mu-opp')) };

let muReady = false;
async function initMatchupsTab() {
  if (muReady) return;
  const r = await api.lane.champions();
  if (!r.ok) { $('mu-status').textContent = `⚠️ ${r.error}`; return; }
  muReady = true;
  muChampions = r.list;
  // Par défaut : ton champion le plus joué, ton poste principal, ton match-up le plus difficile
  const prof = state.stats ? Playstyle.computeProfile(state.stats.games, { details: state.stats.details, roles: state.stats.roles }) : null;
  const top = prof && prof.champions && prof.champions[0];
  muPickers.me.set(top ? top.championId : muChampions[0].id);
  if (prof && prof.mainRole) $('mu-pos').value = prof.mainRole;
  const worst = prof && prof.games ? Playstyle.matchupStats(state.stats.games, state.stats.details).filter((m) => m.games >= 2).sort((a, b) => a.winRate - b.winRate)[0] : null;
  muPickers.opp.set(worst ? worst.opponentId : (muChampions[1] || muChampions[0]).id);
}

$('mu-swap').addEventListener('click', () => { const a = muPickers.me.value; muPickers.me.set(muPickers.opp.value); muPickers.opp.set(a); });
$('mu-go').addEventListener('click', async () => {
  const q = { myId: muPickers.me.value, oppId: muPickers.opp.value, position: $('mu-pos').value };
  if (!q.myId || !q.oppId) { $('mu-status').textContent = 'Choisis les deux champions.'; return; }
  if (q.myId === q.oppId) { $('mu-status').textContent = 'Choisis deux champions différents.'; return; }
  $('mu-status').textContent = 'Analyse du match-up…';
  $('mu-go').disabled = true;
  const r = await api.lane.advice(q);
  $('mu-go').disabled = false;
  $('mu-status').textContent = r.ok ? '' : `⚠️ ${r.error}`;
  $('mu-result').innerHTML = r.ok ? `<div class="card lane-card">${laneAdviceHtml(r.advice, { title: false, withBuild: true })}</div>` : '';
});

// ===================== CHAMPIONS CONSEILLÉS (sélection) =====================
function poolItemHtml(c, { hover = false } = {}) {
  const pct = (x) => `${Math.round(x * 100)} %`;
  const badge = c.comfort === 'valeur-sure' ? '<span class="pool-badge sure">valeur sûre</span>' : c.comfort === 'a-essayer' ? '<span class="pool-badge try">à essayer</span>' : '';
  return `<div class="pool-item${state.pool && state.pool.hovered === c.championId ? ' hovered' : ''}">
    ${imgTag(DDragon.championIconById(c.championId), 'pool-icon-lg', c.name)}
    <div class="pool-main">
      <div class="pool-name"><b>${esc(c.name)}</b> ${badge}</div>
      <div class="pool-score"><i style="width:${Math.round(c.score * 100)}%"></i></div>
      <div class="pool-reasons">${c.reasons.map((r) => `<span class="reason ${r.kind}">${esc(r.text)}</span>`).join('')}</div>
    </div>
    <div class="pool-side">
      <b class="pool-pct">${pct(c.score)}</b><small class="muted">adapté</small>
      ${hover ? `<button class="btn small-btn" data-pool-hover="${c.championId}">Survoler</button>` : ''}
    </div>
  </div>`;
}

function renderPool() {
  const p = state.pool || {};
  const show = Boolean(state.champSelect) && p.status && p.status !== 'idle' && p.status !== 'locked';
  $('pool-card').classList.toggle('hidden', !show);
  if (!show) return;
  const pos = Playstyle.POSITION_LABELS[p.position] || '';
  $('pool-ctx').textContent = `${pos}${p.opponentName ? ` · contre ${p.opponentName}${p.opponentGuessed ? ' (probable)' : ''}` : ''}`;
  $('pool-style').textContent = p.style ? `Ton style : ${p.style}` : '';
  $('pool-style').classList.toggle('hidden', !p.style);
  $('pool-status').textContent = p.status === 'loading' ? 'Calcul des champions conseillés…' : p.status === 'error' ? `⚠️ ${p.error}` : (!p.list || !p.list.length ? 'Pas assez de données pour ce poste.' : '');
  $('pool-list').innerHTML = (p.list || []).map((c) => poolItemHtml(c, { hover: true })).join('');
}

$('pool-list').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-pool-hover]');
  if (!b) return;
  b.disabled = true;
  const r = await api.pool.hover(Number(b.dataset.poolHover));
  if (r.ok) state.pool = r.state;
  else $('pool-status').textContent = `⚠️ ${r.error}`;
  renderPool();
});
api.pool.onState((st) => { state.pool = st; renderPool(); renderBansAndDuo(); });


// ===================== CS PAR POSTE vs RANG =====================
// Tableau réutilisé dans Statistiques et Historique. Le rang de comparaison
// est un réglage partagé (settings.roleBenchmark) : « Mon rang » ou un rang précis.
function roleTierChoices() {
  return [{ value: 'LOBBY', label: 'Joueurs de mes parties' }, ...Benchmarks.choices().filter((c) => c.value !== 'MINE')];
}

function renderRoleTable(el, games, title) {
  // Menu « Comparé à » ouvert : on ne redessine pas (il se refermerait)
  if (el.contains(document.activeElement) && document.activeElement.tagName === 'SELECT') return;
  const rows = Playstyle.perPositionStats(games);
  const choice = state.settings.roleBenchmark || 'LOBBY';
  const solo = state.client && state.client.ranked && state.client.ranked.solo;
  const ownTier = solo && solo.tier && solo.tier !== 'NONE' ? solo.tier : null;
  // Moyennes réelles : autres joueurs de toutes tes parties mémorisées, poste par poste
  const lobby = choice === 'LOBBY' && state.stats ? Playstyle.lobbyRates(state.stats.games, state.stats.details) : null;
  const tierLabel = choice === 'LOBBY' ? 'des joueurs de tes parties' : Benchmarks.getRates(choice, { ownTier }).label;
  const ratesFor = (pos) => {
    if (lobby && lobby[pos] && lobby[pos].players >= 5) return { rates: lobby[pos], note: `${lobby[pos].players} joueurs` };
    return { rates: Benchmarks.getRates(choice === 'LOBBY' ? 'AUTO' : choice, { role: pos, ownTier }).rates, note: choice === 'LOBBY' ? 'estimation (pas encore assez de parties)' : '' };
  };
  const select = `<select class="select" data-role-bench>${roleTierChoices().map((c) => `<option value="${c.value}"${c.value === choice ? ' selected' : ''}>${esc(c.label)}</option>`).join('')}</select>`;
  if (!rows.length) {
    el.innerHTML = `<div class="row-between"><h3>${title}</h3>${select}</div><div class="muted small">Aucune partie de la Faille avec un poste connu.</div>`;
    return;
  }
  const line = (r) => {
    const { rates, note } = ratesFor(r.position);
    const cell = (mine, ref, digits, unit = '') => {
      const ratio = ref ? mine / ref : 1;
      const cls = ratio >= 1 ? 'good' : ratio >= 0.85 ? 'ok' : 'bad';
      const diff = Number((mine - ref).toFixed(digits)); // arrondi d'abord : pas de « −0.0 »
      return `<td><b>${mine.toFixed(digits)}</b>${unit} <span class="muted small">/ ${ref.toFixed(digits)}</span>
        <div class="role-bar"><i class="bg-${cls}" style="width:${Math.min(ratio / 1.5, 1) * 100}%"></i></div>
        <span class="small ${cls}">${diff >= 0 ? '+' : '−'}${Math.abs(diff).toFixed(digits)} (${Math.round(ratio * 100)} %)</span></td>`;
    };
    return `<tr>
      <td><b>${esc(r.label)}</b><div class="muted small">${r.games} partie${r.games > 1 ? 's' : ''} · <span class="${r.winRate >= 0.5 ? 'good' : 'bad'}">${Math.round(r.winRate * 100)} %</span></div>${note ? `<div class="muted small">réf. : ${esc(note)}</div>` : ''}</td>
      ${cell(r.csPerMin, rates.cs, 1)}
      ${cell(r.goldPerMin, rates.gold, 0)}
      ${cell(r.visionPerMin, rates.vision, 2)}
    </tr>`;
  };
  el.innerHTML = `<div class="row-between"><h3>${title}</h3><label class="small muted">Comparé à ${select}</label></div>
    <table class="role-table"><thead><tr><th>Poste</th><th>CS / min</th><th>Or / min</th><th>Vision / min</th></tr></thead>
    <tbody>${rows.map(line).join('')}</tbody></table>
    <div class="muted small">Toi / moyenne ${esc(tierLabel)} au même poste. ${choice === 'LOBBY' ? 'Moyennes réelles : les autres joueurs (alliés et ennemis) de tes parties, donc des joueurs de ton niveau.' : 'Moyennes par rang estimées (un support farme environ 6 fois moins qu\'un ADC).'} Les CS comptent sbires et monstres.</div>`;
}

document.addEventListener('change', (e) => {
  const sel = e.target.closest('[data-role-bench]');
  if (sel) api.setSettings({ roleBenchmark: sel.value });
});


// ===================== OBJECTIFS DE PROGRESSION =====================
function goalText(goal) {
  const t = Playstyle.GOAL_TYPES.find((x) => x.key === goal.type);
  if (!t) return goal.type;
  return `${t.label.replace(' (au plus)', '')} ${t.dir === 'max' ? '≤' : '≥'} ${goal.target}${t.unit}`;
}
const GOAL_ROLES = [['ALL', 'Tous les postes'], ...Playstyle.POSITIONS.map((p) => [p, Playstyle.POSITION_LABELS[p]])];
const roleOptions = (sel) => GOAL_ROLES.map(([v, l]) => `<option value="${v}"${v === sel ? ' selected' : ''}>${esc(l)}</option>`).join('');

function goalItemHtml(goal, games, details) {
  const t = Playstyle.GOAL_TYPES.find((x) => x.key === goal.type) || { digits: 0, unit: '' };
  const p = Playstyle.goalProgress(goal, games, details, 10);
  const dots = p.results.slice().reverse().map((r) => `<i class="goal-dot ${r.hit ? 'hit' : 'miss'}" title="${esc(DDragon.championName(r.championId))} : ${r.value.toFixed(t.digits)}${t.unit}"></i>`).join('');
  const last = p.results[0];
  const where = goal.position && goal.position !== 'ALL' ? `en ${Playstyle.POSITION_LABELS[goal.position]}` : '';
  return `<div class="goal-item">
    <div class="goal-main"><b>${esc(goalText(goal))}</b>${goal.source === 'claude' ? '<span class="goal-src" title="Objectif fixé par Claude">Claude</span>' : ''}${goal.note ? `<div class="goal-note muted">${esc(goal.note)}</div>` : ''}
      <div class="small muted">${p.total ? `atteint <b class="${p.rate >= 0.6 ? 'good' : p.rate >= 0.3 ? 'ok' : 'bad'}">${p.hits}/${p.total}</b> sur tes dernières parties ${where} · moyenne ${p.avgValue.toFixed(t.digits)}${t.unit}${last ? ` · dernière : <span class="${last.hit ? 'good' : 'bad'}">${last.hit ? '✓' : '✗'} ${last.value.toFixed(t.digits)}${t.unit}</span>` : ''}` : `pas encore de partie ${where || ''} avec cette donnée`}</div>
      <div class="goal-dots">${dots}</div></div>
    <select class="select goal-role" data-goal-role="${esc(goal.id)}" title="Poste concerné">${roleOptions(goal.position || 'ALL')}</select>
    <button class="cc-del" data-goal-del="${esc(goal.id)}" title="Supprimer">✕</button>
  </div>`;
}

// Exemples de valeurs selon le type d'objectif
const GOAL_PLACEHOLDER = { cs10: 'ex. 70', csPerMin: 'ex. 7,5', csd10: 'ex. 5', gd10: 'ex. 200', deaths: 'ex. 4', earlyDeaths: 'ex. 1', visionPerMin: 'ex. 1,2', wardsPlaced: 'ex. 15', kp: 'ex. 55' };

// Formulaire construit une seule fois (jamais redessiné : la saisie n'est pas effacée)
(function initGoalForm() {
  const f = $('goal-form');
  f.elements.position.innerHTML = roleOptions('ALL');
  f.elements.type.innerHTML = Playstyle.GOAL_TYPES.map((t) => `<option value="${t.key}">${esc(t.label)}</option>`).join('');
  const setPh = () => { f.elements.target.placeholder = GOAL_PLACEHOLDER[f.elements.type.value] || 'valeur'; };
  setPh();
  f.elements.type.addEventListener('change', setPh);
  f.elements.position.addEventListener('change', () => { state.goalFormTouched = true; });
  f.addEventListener('submit', (e) => {
    e.preventDefault();
    const raw = String(f.elements.target.value).trim().replace(',', '.');
    const target = Number(raw);
    if (!raw || !Number.isFinite(target)) { $('goal-form-msg').textContent = 'Entre un nombre (ex. 70 ou 1,5).'; return; }
    $('goal-form-msg').textContent = '';
    state.goalFormTouched = true;
    const goal = { id: `g${Date.now().toString(36)}`, type: f.elements.type.value, target, position: f.elements.position.value };
    f.elements.target.value = '';
    api.setSettings({ goals: [...(state.settings.goals || []), goal] });
  });
}());

// Ne pas redessiner la liste pendant qu'un menu est ouvert ou qu'un champ est en saisie
let goalsPending = null;
function goalsBusy() {
  const a = document.activeElement;
  return Boolean(a && $('st-goals').contains(a) && a.tagName !== 'BUTTON');
}
$('st-goals').addEventListener('focusout', () => {
  setTimeout(() => { if (goalsPending && !goalsBusy()) { const [g, d] = goalsPending; goalsPending = null; renderGoals(null, g, d); } }, 0);
});

function renderGoals(_el, games, details) {
  if (goalsBusy()) { goalsPending = [games, details]; return; }
  const goals = state.settings.goals || [];
  // Regroupés par poste : chaque poste a ses propres objectifs
  const groups = GOAL_ROLES.map(([pos, label]) => ({ pos, label, list: goals.filter((g) => (g.position || 'ALL') === pos) })).filter((g) => g.list.length);
  $('st-goals-list').innerHTML = groups.map((g) => `<div class="goal-group"><div class="goal-group-title">${esc(g.label)}</div>${g.list.map((goal) => goalItemHtml(goal, games, details)).join('')}</div>`).join('')
    || '<div class="muted small">Aucun objectif. Ajoute par exemple ceux que Claude t\'a donnés après une analyse, pour le poste concerné.</div>';
  // Poste proposé par défaut : ton poste principal (tant que tu n'en as pas choisi un)
  if (!state.goalFormTouched) {
    const profile = state.stats ? Playstyle.computeProfile(games, { details, roles: state.stats.roles }) : null;
    if (profile && profile.mainRole) $('goal-form').elements.position.value = profile.mainRole;
  }
}

document.addEventListener('change', (e) => {
  const sel = e.target.closest('[data-goal-role]');
  if (sel) { sel.blur(); api.setSettings({ goals: (state.settings.goals || []).map((g) => (g.id === sel.dataset.goalRole ? { ...g, position: sel.value } : g)) }); }
});
document.addEventListener('click', (e) => {
  const del = e.target.closest('[data-goal-del]');
  if (del) api.setSettings({ goals: (state.settings.goals || []).filter((g) => g.id !== del.dataset.goalDel) });
});

// ===================== TES MATCH-UPS =====================
function renderMatchups(el, games, details) {
  const list = Playstyle.matchupStats(games, details);
  const enough = list.filter((m) => m.games >= 2);
  const row = (m) => `<div class="mu-item">
    ${imgTag(DDragon.championIconById(m.opponentId), 'st-champ-icon', '')}
    <div class="mu-main"><b>${esc(DDragon.championName(m.opponentId))}</b>
      <small class="muted">avec ${m.champions.slice(0, 3).map((c) => `${esc(DDragon.championName(c.championId))} ${c.wins}/${c.games}`).join(', ')}</small></div>
    <div class="mu-stats"><b class="${m.winRate >= 0.5 ? 'good' : 'bad'}">${Math.round(m.winRate * 100)} %</b><small class="muted">${m.wins}V ${m.losses}D</small></div>
    <div class="mu-stats"><small class="muted">à 10 min</small><small>${m.csDiff10 != null ? `<span class="${m.csDiff10 >= 0 ? 'good' : 'bad'}">${m.csDiff10 >= 0 ? '+' : ''}${m.csDiff10.toFixed(0)} CS</span>` : '—'} · ${m.goldDiff10 != null ? `<span class="${m.goldDiff10 >= 0 ? 'good' : 'bad'}">${m.goldDiff10 >= 0 ? '+' : ''}${Math.round(m.goldDiff10)} or</span>` : '—'}</small></div>
  </div>`;
  const best = enough.filter((m) => m.winRate >= 0.5).sort((a, b) => b.winRate - a.winRate || b.games - a.games).slice(0, 5);
  const worst = enough.filter((m) => m.winRate < 0.5).sort((a, b) => a.winRate - b.winRate || b.games - a.games).slice(0, 5);
  el.innerHTML = `<div class="row-between"><h3>⚔️ Tes match-ups</h3><span class="small muted">ton adversaire direct de lane, ${list.length} champions rencontrés</span></div>
    ${list.length ? `<div class="mu-grid">
      <div><div class="mu-title good">Tes meilleurs</div>${best.map(row).join('') || '<div class="muted small">Pas encore (2 parties minimum contre un champion).</div>'}</div>
      <div><div class="mu-title bad">Tes plus difficiles</div>${worst.map(row).join('') || '<div class="muted small">Pas encore (2 parties minimum contre un champion).</div>'}</div>
    </div>
    <details class="mu-all"><summary>Tous les adversaires (${list.length})</summary>${list.map(row).join('')}</details>` : '<div class="muted small">Les match-ups apparaissent au fil de l\'analyse détaillée de tes parties.</div>'}
    <div class="muted small">Ces résultats comptent aussi dans les champions conseillés en sélection (à partir de 3 parties).</div>`;
}

// ===================== STATISTIQUES (façon OP.GG) =====================
state.statsView = { group: 'ranked', count: '50', sort: { key: 'games', dir: -1 }, poolPos: null, pools: {} };
const TIER_ORDER = ['IRON', 'BRONZE', 'SILVER', 'GOLD', 'PLATINUM', 'EMERALD', 'DIAMOND', 'MASTER', 'GRANDMASTER', 'CHALLENGER'];
const DIV = { IV: 0, III: 1, II: 2, I: 3 };
const lpValue = (e) => { const t = TIER_ORDER.indexOf(e.tier); return t >= 7 ? 2800 + e.lp : t * 400 + (DIV[e.division] || 0) * 100 + e.lp; };
const lpLabel = (v) => { const t = Math.min(7, Math.floor(v / 400)); if (t >= 7) return `${TIER_SHORT.MASTER}+ ${v - 2800} LP`; const d = Math.floor((v % 400) / 100); return `${TIER_SHORT[TIER_ORDER[t]]} ${['IV', 'III', 'II', 'I'][d]} ${v % 100} LP`; };

function donut(rate, size = 96) {
  const r = 38; const c = 2 * Math.PI * r;
  return `<svg class="donut" viewBox="0 0 100 100" width="${size}" height="${size}">
    <circle cx="50" cy="50" r="${r}" class="donut-bg"/>
    <circle cx="50" cy="50" r="${r}" class="donut-fg ${rate >= 0.5 ? 'good' : 'bad'}" stroke-dasharray="${(rate * c).toFixed(1)} ${c.toFixed(1)}" transform="rotate(-90 50 50)"/>
    <text x="50" y="56" text-anchor="middle" class="donut-txt">${Math.round(rate * 100)}%</text></svg>`;
}

function radar(axes) {
  const n = Playstyle.AXES.length; const cx = 120; const cy = 105; const R = 78;
  const pt = (i, v) => { const a = -Math.PI / 2 + (i * 2 * Math.PI) / n; return [cx + Math.cos(a) * R * v, cy + Math.sin(a) * R * v]; };
  const ring = (v) => Playstyle.AXES.map((_, i) => pt(i, v).map((x) => x.toFixed(1)).join(',')).join(' ');
  const poly = Playstyle.AXES.map((a, i) => pt(i, (axes[a.key] == null ? 0 : axes[a.key]) / 100).map((x) => x.toFixed(1)).join(',')).join(' ');
  const labels = Playstyle.AXES.map((a, i) => {
    const [x, y] = pt(i, 1.22);
    const v = axes[a.key];
    return `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" text-anchor="middle" class="radar-lbl">${esc(a.label)}</text><text x="${x.toFixed(1)}" y="${(y + 12).toFixed(1)}" text-anchor="middle" class="radar-val">${v == null ? 'n/d' : v}</text>`;
  }).join('');
  return `<svg class="radar" viewBox="0 0 240 225">
    ${[0.25, 0.5, 0.75, 1].map((v) => `<polygon points="${ring(v)}" class="radar-ring"/>`).join('')}
    ${Playstyle.AXES.map((_, i) => { const [x, y] = pt(i, 1); return `<line x1="${cx}" y1="${cy}" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}" class="radar-ring"/>`; }).join('')}
    <polygon points="${poly}" class="radar-area"/>${labels}</svg>`;
}

function rankBlock(label, q) {
  if (!q || !q.tier || q.tier === 'NONE') return `<div class="st-rank"><div class="muted small">${label}</div><div class="st-rank-tier muted">Non classé</div></div>`;
  const total = q.wins + q.losses;
  return `<div class="st-rank"><div class="muted small">${label}</div>
    <div class="st-rank-tier tier-${esc(q.tier.toLowerCase())}">${esc(TIER_LABELS[q.tier] || q.tier)}${isApex(q.tier) ? '' : ' ' + esc(q.division)}</div>
    <div><b>${q.leaguePoints} LP</b> · <span class="small">${q.wins}V ${q.losses}D</span></div>
    <div class="small ${total && q.wins / total >= 0.5 ? 'good' : 'bad'}">${total ? Math.round((q.wins / total) * 100) : 0} % de victoires</div></div>`;
}

async function loadStats() {
  state.stats = await api.stats.get();
  renderStats();
}

function renderStats() {
  const st = state.stats;
  const v = state.statsView;
  const client = state.client || {};
  const sum = client.summoner || {};
  $('st-name').textContent = sum.gameName ? `${sum.gameName}#${sum.tagLine}` : 'Invocateur';
  $('st-level').textContent = sum.summonerLevel ? `Niveau ${sum.summonerLevel}` : '';
  $('st-icon').src = sum.profileIconId != null ? DDragon.profileIcon(sum.profileIconId) : '';
  $('st-ranks').innerHTML = rankBlock('Classé Solo/Duo', client.ranked && client.ranked.solo) + rankBlock('Classé Flex', client.ranked && client.ranked.flex);

  // Courbe des LP (relevés locaux à chaque connexion / fin de partie)
  const lp = (st && st.lp) || [];
  if (lp.length >= 2) {
    const vals = lp.map(lpValue);
    const lo = Math.min(...vals) - 20; const hi = Math.max(...vals) + 20;
    const pts = vals.map((x, i) => `${((i / (vals.length - 1)) * 320).toFixed(1)},${(85 - ((x - lo) / (hi - lo)) * 80).toFixed(1)}`).join(' ');
    $('st-lp-chart').innerHTML = `<polyline points="${pts}" class="lp-line"/>`;
    const diff = vals[vals.length - 1] - vals[0];
    $('st-lp-note').innerHTML = `${lpLabel(vals[0])} → <b>${lpLabel(vals[vals.length - 1])}</b> <span class="${diff >= 0 ? 'good' : 'bad'}">(${diff >= 0 ? '+' : ''}${diff} LP)</span> sur ${lp.length} relevés`;
  } else {
    $('st-lp-chart').innerHTML = '';
    $('st-lp-note').textContent = 'La courbe se remplit au fil de tes parties classées (relevé à chaque connexion et fin de partie).';
  }

  $('st-groups').innerHTML = Common.QUEUE_GROUPS.map((g) => `<button class="btn st-group${v.group === g.key ? ' active' : ''}" data-st-group="${g.key}">${esc(g.label)}</button>`).join('');
  $('st-count').value = v.count;
  $('st-loading').textContent = st && st.loadingDetails ? 'Analyse détaillée des parties en cours…' : '';

  const all = st ? st.games : [];
  let games = Common.groupGames(all, v.group);
  if (v.count !== 'all') games = games.slice(0, Number(v.count));
  const profile = Playstyle.computeProfile(games, { details: st ? st.details : {}, roles: st ? st.roles : {}, ownTier: st && st.ownTier });
  const empty = !profile.games;
  $('st-empty').classList.toggle('hidden', !empty);
  $('st-content').classList.toggle('hidden', empty);
  if (empty) {
    $('st-empty').textContent = st && all.length ? 'Aucune partie de la Faille de l\'invocateur dans cette catégorie.' : (client.connected ? 'Chargement de tes parties…' : 'Ouvre le client League : Rift Pulse lira tes parties et construira tes statistiques.');
    return;
  }

  // Résumé
  const sumK = profile.champions.reduce((a, c) => a + c.kills * c.games, 0) / profile.games;
  const sumD = profile.champions.reduce((a, c) => a + c.deaths * c.games, 0) / profile.games;
  const sumA = profile.champions.reduce((a, c) => a + c.assists * c.games, 0) / profile.games;
  const raw = profile.raw;
  $('st-summary').innerHTML = `
    <div class="st-sum-top">${donut(profile.winRate)}
      <div><div class="muted small">${profile.games} parties</div><div><b class="good">${profile.wins}V</b> <b class="bad">${profile.games - profile.wins}D</b></div>
      <div class="st-kda">${sumK.toFixed(1)} / <span class="bad">${sumD.toFixed(1)}</span> / ${sumA.toFixed(1)}</div>
      <div class="small"><b>${((sumK + sumA) / Math.max(0.1, sumD)).toFixed(2)}</b> KDA${raw.kp != null ? ` · <b>${Math.round(raw.kp * 100)} %</b> part. kills` : ''}</div></div></div>
    <h4>Postes</h4>
    ${profile.positions.map((p) => `<div class="st-pos"><span>${esc(p.label)}</span><span class="st-pos-bar"><i style="width:${Math.round(p.share * 100)}%"></i></span><span class="small">${p.games} · <b class="${p.winRate >= 0.5 ? 'good' : 'bad'}">${Math.round(p.winRate * 100)} %</b></span></div>`).join('')}
    ${raw.dmgShare != null ? `<h4>Dégâts</h4><div class="st-permin"><span><b>${Math.round(raw.dmgShare * 100)} %</b> des dégâts de ton équipe</span></div>` : ''}
    <div class="muted small">CS, or et vision par poste : voir « Par poste » à droite.</div>`;

  // Style de jeu
  const style = profile.style;
  $('st-style').innerHTML = `
    <h3>Ton style de jeu</h3>
    <div class="style-label">${esc(style.label)}</div>
    <p class="small">${esc(style.summary)}</p>
    ${radar(profile.axes)}
    ${style.strengths.length ? `<div class="small"><b class="good">Points forts :</b> ${style.strengths.map(esc).join(', ')}</div>` : ''}
    ${style.weaknesses.length ? `<div class="small"><b class="bad">À travailler :</b> ${style.weaknesses.map(esc).join(', ')}</div>` : ''}
    ${profile.classes.length ? `<h4>Types de champions joués</h4>${profile.classes.slice(0, 5).map((c) => `<div class="st-pos"><span>${esc(c.label)}</span><span class="st-pos-bar"><i style="width:${Math.round(c.share * 100)}%"></i></span><span class="small">${Math.round(c.share * 100)} % · <b class="${c.winRate >= 0.5 ? 'good' : 'bad'}">${Math.round(c.winRate * 100)} %</b></span></div>`).join('')}` : ''}
    <div class="muted small">${profile.detailedGames < profile.games ? `Détail lu pour ${profile.detailedGames}/${profile.games} parties : les axes s'affinent au fil de l'analyse.` : `Basé sur ${profile.games} parties analysées en détail.`}</div>`;

  renderRoleTable($('st-roles'), games, 'Par poste, comparé au rang');
  renderGoals($('st-goals'), all, st.details);
  renderMatchups($('st-matchups'), games, st.details);

  // Tableau des champions
  const cols = [
    ['name', 'Champion'], ['games', 'Parties'], ['winRate', 'Victoires'], ['kda', 'KDA'], ['csPerMin', 'CS/min'],
    ['goldPerMin', 'Or/min'], ['damagePerMin', 'Dégâts/min'], ['visionPerMin', 'Vision/min'], ['kp', 'Part. kills'],
  ];
  const champs = profile.champions.map((c) => ({ ...c, name: DDragon.championName(c.championId) }));
  const { key, dir } = v.sort;
  champs.sort((a, b) => (key === 'name' ? a.name.localeCompare(b.name) * -dir : ((a[key] ?? -1) - (b[key] ?? -1)) * dir) || b.games - a.games);
  $('st-champs').innerHTML = `<thead><tr>${cols.map(([k, l]) => `<th data-st-sort="${k}" class="${key === k ? 'sorted' : ''}">${l}${key === k ? (dir < 0 ? ' ▾' : ' ▴') : ''}</th>`).join('')}</tr></thead>
    <tbody>${champs.map((c) => `<tr>
      <td class="st-champ">${imgTag(DDragon.championIconById(c.championId), 'st-champ-icon', '')}<span><b>${esc(c.name)}</b><small>${esc(Playstyle.POSITION_LABELS[c.mainPosition] || '')}</small></span></td>
      <td>${c.games}</td>
      <td><span class="wr-cell"><span class="wr-bar"><i class="${c.winRate >= 0.5 ? 'bg-good' : 'bg-bad'}" style="width:${Math.round(c.winRate * 100)}%"></i></span><b class="${c.winRate >= 0.5 ? 'good' : 'bad'}">${Math.round(c.winRate * 100)} %</b><small class="muted">${c.wins}V ${c.losses}D</small></span></td>
      <td><b class="${c.kda >= 3 ? 'good' : c.kda < 2 ? 'bad' : ''}">${c.kda.toFixed(2)}</b><small class="muted"> ${c.kills.toFixed(1)}/${c.deaths.toFixed(1)}/${c.assists.toFixed(1)}</small></td>
      <td>${c.csPerMin.toFixed(1)}</td><td>${Math.round(c.goldPerMin)}</td><td>${Math.round(c.damagePerMin)}</td><td>${c.visionPerMin.toFixed(2)}</td>
      <td>${c.kp != null ? `${Math.round(c.kp * 100)} %` : '—'}</td></tr>`).join('')}</tbody>`;

  // Champion pool conseillé par poste
  const posList = profile.positions.filter((p) => p.games >= 2).map((p) => p.position);
  if (!posList.length && profile.mainRole) posList.push(profile.mainRole);
  if (!v.poolPos || !posList.includes(v.poolPos)) v.poolPos = posList[0] || 'MIDDLE';
  $('st-pool-tabs').innerHTML = posList.map((p) => `<button class="btn small-btn st-pool-tab${p === v.poolPos ? ' active' : ''}" data-st-pool="${p}">${esc(Playstyle.POSITION_LABELS[p])}</button>`).join('');
  const cached = v.pools[v.poolPos];
  if (cached) $('st-pool').innerHTML = cached.length ? cached.map((c) => poolItemHtml(c)).join('') : '<div class="muted small">Pas assez de données pour ce poste.</div>';
  else {
    $('st-pool').innerHTML = '<div class="muted small">Calcul…</div>';
    const pos = v.poolPos;
    api.stats.poolForPosition(pos).then((r) => {
      v.pools[pos] = r.ok ? r.list : [];
      if (state.tab === 'stats' && v.poolPos === pos) renderStats();
    });
  }
}

document.addEventListener('click', (e) => {
  const g = e.target.closest('[data-st-group]');
  if (g) { state.statsView.group = g.dataset.stGroup; renderStats(); return; }
  const so = e.target.closest('[data-st-sort]');
  if (so) {
    const s2 = state.statsView.sort;
    state.statsView.sort = { key: so.dataset.stSort, dir: s2.key === so.dataset.stSort ? -s2.dir : -1 };
    renderStats();
    return;
  }
  const pt = e.target.closest('[data-st-pool]');
  if (pt) { state.statsView.poolPos = pt.dataset.stPool; renderStats(); }
});
$('st-count').addEventListener('change', (e) => { state.statsView.count = e.target.value; renderStats(); });
api.stats.onUpdated((st) => { state.stats = st; state.statsView.pools = {}; if (state.tab === 'stats') renderStats(); });
loadStats();

// ===================== EN PARTIE =====================
const itemsGold = (p) => (p.items || []).reduce((sum, it) => sum + DDragon.itemGold(it.itemID) * (it.count || 1), 0);

function itemsHtml(p, size = 'sm') {
  const bySlot = {};
  for (const it of p.items || []) bySlot[it.slot] = it;
  let html = '';
  for (let slot = 0; slot < 7; slot++) {
    const it = bySlot[slot];
    html += it
      ? `<span class="item ${size}${slot === 6 ? ' trinket' : ''}" title="${esc(DDragon.itemName(it.itemID, it.displayName))}">${imgTag(DDragon.itemIcon(it.itemID), '', it.displayName)}</span>`
      : `<span class="item ${size} slot-empty${slot === 6 ? ' trinket' : ''}"></span>`;
  }
  return html;
}

function benchCtx(me) {
  const solo = state.client && state.client.ranked && state.client.ranked.solo;
  return { role: me && me.position, ownTier: solo && solo.tier, mine: state.history && state.history.rates };
}

function renderGame(data) {
  const time = data.gameData.gameTime || 0;
  const minutes = Math.max(time / 60, 1 / 60);
  $('game-clock').textContent = fmtTime(time);
  $('game-mode').textContent = `${data.gameData.gameMode || ''} · ${fmtTime(time)}`;

  const me = findMe(data);
  const ap = data.activePlayer;
  const sc = me.scores || {};
  const teamKills = data.allPlayers.filter((p) => p.team === me.team).reduce((s, p) => s + (p.scores.kills || 0), 0);

  $('me-champ').src = DDragon.championIcon(me);
  $('me-champ-name').textContent = me.championName;
  $('me-name').textContent = `${playerName(me)}${me.position ? ' · ' + (POSITIONS[me.position] || me.position) : ''}`;
  $('me-level').textContent = ap.level ?? me.level;
  $('me-dead').classList.toggle('hidden', !me.isDead);
  $('me-respawn').textContent = Math.ceil(me.respawnTimer || 0);

  const cs = ap.championStats || {};
  $('bar-hp').style.width = `${cs.maxHealth ? (cs.currentHealth / cs.maxHealth) * 100 : 0}%`;
  $('bar-hp-txt').textContent = `${Math.round(cs.currentHealth || 0)} / ${Math.round(cs.maxHealth || 0)}`;
  const hasRes = cs.resourceMax > 0;
  $('bar-res').style.width = hasRes ? `${(cs.resourceValue / cs.resourceMax) * 100}%` : '0%';
  $('bar-res-txt').textContent = hasRes ? `${Math.round(cs.resourceValue)} / ${Math.round(cs.resourceMax)}` : (cs.resourceType || '');
  $('bar-res').parentElement.dataset.type = (cs.resourceType || '').toLowerCase();

  const ratio = (sc.kills + sc.assists) / Math.max(1, sc.deaths);
  $('k-kda').textContent = `${sc.kills}/${sc.deaths}/${sc.assists}`;
  $('k-ratio').textContent = `${sc.deaths === 0 && sc.kills + sc.assists > 0 ? 'Parfait' : ratio.toFixed(2)} KDA`;
  $('k-itemgold').textContent = `${fmtGold(itemsGold(me))} en objets`;
  $('k-kp').textContent = `${teamKills ? Math.round(((sc.kills + sc.assists) / teamKills) * 100) : 0}%`;
  $('k-vision').textContent = `Vision ${Math.round(sc.wardScore || 0)}`;
  const bench = renderRealtime(data, me);

  $('me-items').innerHTML = itemsHtml(me, 'lg');
  const stats = [
    ['Dégâts d\'attaque', cs.attackDamage], ['Puissance', cs.abilityPower], ['Armure', cs.armor],
    ['Résist. magique', cs.magicResist], ['Vit. d\'attaque', cs.attackSpeed, 2], ['Vit. déplacement', cs.moveSpeed],
    ['Hâte', cs.abilityHaste], ['Crit.', cs.critChance != null ? cs.critChance * 100 : null, 0, '%'],
    ['Vol de vie', cs.lifeSteal != null ? cs.lifeSteal * 100 : null, 0, '%'],
  ];
  $('me-stats').innerHTML = stats.filter(([, v]) => v != null)
    .map(([k, v, d = 0, u = '']) => `<div class="stat"><span>${k}</span><b>${Number(v).toFixed(d)}${u}</b></div>`).join('');

  const last = state.csHistory[state.csHistory.length - 1];
  if (last && time < last.t) state.csHistory = [];
  if (!last || time - last.t >= 15 || time < last.t) state.csHistory.push({ t: time, cs: myCs(data, me) });
  renderCsChart(time, bench.rates.cs);

  renderTeams(data, me);
  renderLaneCards();
  renderObjectives(data, me);
  renderJungle(data, me);
  renderEvents(data);
}

// CS temps réel (estimés à partir de l'or, voir src/main/csEstimator.js)
function myCs(data, me) {
  const rt = data.riftPulse || {};
  return rt.cs != null ? rt.cs : me.scores.creepScore;
}

// Partie mise à jour 4 fois par seconde : CS, or, horloge, comparaisons
function renderRealtime(data, me) {
  const time = data.gameData.gameTime || 0;
  const minutes = Math.max(time / 60, 1 / 60);
  const ap = data.activePlayer;
  const sc = me.scores;
  const cs = myCs(data, me);
  const rt = data.riftPulse || {};
  $('game-clock').textContent = fmtTime(time);
  $('k-cs').textContent = cs;
  $('k-cs').title = rt.csEstimated ? `Estimé en temps réel (officiel : ${rt.csOfficial}, mis à jour par paliers de 10 par le jeu)` : '';
  const csMin = cs / minutes;
  $('k-csmin').textContent = `${csMin.toFixed(1)} /min${rt.csEstimated ? ' ~' : ''}`;
  $('k-csmin').className = `kpi-sub ${csMin >= 8 ? 'good' : csMin >= 6 ? 'ok' : 'bad'}`;
  $('k-gold').textContent = Math.floor(ap.currentGold || 0);

  const bench = Benchmarks.getRates(state.settings.benchmark || 'AUTO', benchCtx(me));
  const rows = Benchmarks.compare({
    cs, gold: itemsGold(me) + Math.floor(ap.currentGold || 0), kills: sc.kills, vision: sc.wardScore,
  }, bench.rates, minutes);
  const game = Benchmarks.gameComparison(data.allPlayers, me, itemsGold);
  $('bench-select').value = state.settings.benchmark || 'AUTO';
  $('bench-select').title = bench.label;
  $('bench-rows').innerHTML = rows.map((r) => {
    const cls = r.ratio >= 1 ? 'good' : r.ratio >= 0.85 ? 'ok' : 'bad';
    const fmt = (v) => (r.key === 'gold' ? fmtGold(v) : r.key === 'kills' ? v.toFixed(1) : Math.round(v));
    const mine = r.key === 'gold' ? itemsGold(me) : r.value;
    const avg = game && game.avg[r.key];
    const gd = avg != null ? mine - avg : null;
    const gcls = avg ? (mine / avg >= 1 ? 'good' : mine / avg >= 0.85 ? 'ok' : 'bad') : '';
    return `<div class="bench-item">
      <div class="muted small">${r.label}</div>
      <div><b>${r.key === 'gold' ? fmtGold(r.value) : Math.round(r.value)}</b></div>
      <div class="bench-bar"><i class="bg-${cls}" style="width:${Math.min(r.ratio / 1.5, 1) * 100}%"></i></div>
      <div class="small"><span class="muted">Rang</span> <b class="${cls}">${r.diff >= 0 ? '+' : '−'}${fmt(Math.abs(r.diff))}</b> <span class="muted">(${fmt(r.expected)})</span></div>
      <div class="small"><span class="muted">Partie</span> ${gd != null ? `<b class="${gcls}">${gd >= 0 ? '+' : '−'}${fmt(Math.abs(gd))}</b> <span class="muted">(${fmt(avg)})</span>` : '—'}</div>
    </div>`;
  }).join('');
  const opp = game && game.opponent;
  $('bench-opponent').innerHTML = opp ? (() => {
    const p = (lbl, v, f = (x) => Math.round(x)) => `<span class="${v >= 0 ? 'good' : 'bad'}">${lbl} <b>${v >= 0 ? '+' : '−'}${f(Math.abs(v))}</b></span>`;
    return `Face à ton adversaire direct <b>${esc(opp.championName)}</b> : ${p('CS', cs - game.opp.cs)} · ${p('Or (objets)', game.me.gold - game.opp.gold, fmtGold)} · ${p('Kills', game.me.kills - game.opp.kills)} · ${p('Vision', game.me.vision - game.opp.vision)}`;
  })() : '';
  return bench;
}

function renderCsChart(now, targetPerMin) {
  const pts = state.csHistory;
  const svg = $('cs-chart');
  if (pts.length < 2) { svg.innerHTML = ''; return; }
  const maxT = Math.max(now, 60);
  const maxCs = Math.max(targetPerMin * maxT / 60, ...pts.map((p) => p.cs), 10);
  const x = (t) => (t / maxT) * 300;
  const y = (c) => 78 - (c / maxCs) * 74;
  const line = pts.map((p, i) => `${i ? 'L' : 'M'}${x(p.t).toFixed(1)},${y(p.cs).toFixed(1)}`).join(' ');
  const area = `${line} L${x(pts[pts.length - 1].t).toFixed(1)},78 L${x(pts[0].t).toFixed(1)},78 Z`;
  svg.innerHTML = `
    <line x1="0" y1="78" x2="${x(maxT)}" y2="${y(targetPerMin * maxT / 60)}" class="chart-target"/>
    <path d="${area}" class="chart-area"/>
    <path d="${line}" class="chart-line"/>`;
}

function infoFor(p) {
  const pi = state.playersInfo || {};
  return pi[riotKey(p)] || pi[`champ:${DDragon.championNumericId(p)}`] || null;
}

function renderTeams(data, me) {
  const teams = { ORDER: [], CHAOS: [] };
  for (const p of data.allPlayers) (teams[p.team] || (teams[p.team] = [])).push(p);
  const kills = (t) => teams[t].reduce((s, p) => s + p.scores.kills, 0);
  const gold = (t) => teams[t].reduce((s, p) => s + itemsGold(p), 0);
  const gb = gold('ORDER');
  const gr = gold('CHAOS');
  $('score-blue').textContent = kills('ORDER');
  $('score-red').textContent = kills('CHAOS');
  $('gold-blue').textContent = fmtGold(gb);
  $('gold-red').textContent = fmtGold(gr);
  $('gold-diff-fill').style.width = `${gb + gr ? (gb / (gb + gr)) * 100 : 50}%`;
  const myDiff = me.team === 'ORDER' ? gb - gr : gr - gb;
  $('gold-diff-txt').innerHTML = `Écart d'or (objets) : <b class="${myDiff >= 0 ? 'good' : 'bad'}">${myDiff >= 0 ? '+' : ''}${fmtGold(myDiff)}</b> pour ton équipe`;

  const row = (p) => {
    const s = p.scores;
    const info = infoFor(p);
    return `<tr class="${p === me ? 'me' : ''}${p.isDead ? ' dead' : ''}">
      <td class="champ-cell">
        <span class="mini-portrait">${imgTag(DDragon.championIcon(p), '', p.championName)}<i>${p.level}</i></span>
        <span class="pname"><b>${esc(playerName(p))}</b><small>${esc(p.championName)}${p.position ? ' · ' + esc(POSITIONS[p.position] || '') : ''}${p.isDead ? ` · ☠ ${Math.ceil(p.respawnTimer)}s` : ''}</small></span>
      </td>
      <td class="rank-cell">${p.isBot ? '<span class="muted small">IA</span>' : info ? rankBadge(info.solo) : '<span class="muted small">…</span>'}${p === me ? '' : opggChampLine(p.riotId, DDragon.championNumericId(p))}</td>
      <td class="kda">${s.kills}/${s.deaths}/${s.assists}</td>
      <td class="cs">${s.creepScore}</td>
      <td class="items-cell">${itemsHtml(p)}</td>
    </tr>`;
  };
  const head = (label, cls) => `<thead><tr><th class="${cls}">${label}</th><th>Rang (WR)</th><th>KDA</th><th>CS</th><th>Objets</th></tr></thead>`;
  const mine = me.team === 'ORDER' ? ' (toi)' : '';
  const theirs = me.team === 'CHAOS' ? ' (toi)' : '';
  $('team-blue').innerHTML = head(`Équipe bleue${mine}`, 'blue') + `<tbody>${teams.ORDER.map(row).join('')}</tbody>`;
  $('team-red').innerHTML = head(`Équipe rouge${theirs}`, 'red') + `<tbody>${teams.CHAOS.map(row).join('')}</tbody>`;
}

function renderObjectives(data, me) {
  const list = Objectives.computeObjectives(data, me.team, Objectives.effectiveRules(state.settings));
  $('objectives').innerHTML = list.map((o) => {
    let extra = '';
    if (o.key === 'dragon') {
      extra = `<small><span class="ally">${o.counts.ally}</span> - <span class="enemy">${o.counts.enemy}</span>${o.soul ? ` · âme ${o.soul === 'ally' ? 'alliée' : 'ennemie'}` : ''}${o.last ? ` · dernier : ${esc(o.last.type)}` : ''}</small>`;
    } else if (o.key === 'grubs') {
      extra = `<small><span class="ally">${o.counts.ally}</span> - <span class="enemy">${o.counts.enemy}</span></small>`;
    } else if (o.key === 'baron' && o.buffUntil) {
      extra = `<small class="${o.buffSide}">buff Nashor encore ${fmtTime(o.buffUntil - data.gameData.gameTime)}</small>`;
    }
    let time;
    if (o.state === 'taken') time = `<span class="obj-time taken ${o.takenBy || ''}">${o.takenBy === 'ally' ? 'Pris ✓' : o.takenBy === 'enemy' ? 'Perdu' : 'Pris'}</span>`;
    else if (o.state === 'alive') time = '<span class="obj-time alive">EN VIE</span>';
    else time = `<span class="obj-time ${o.remaining <= 60 ? 'soon' : ''}">${fmtTime(o.remaining)}</span>`;
    return `<div class="obj-row"><span class="obj-icon">${OBJ_ICONS[o.key] || '•'}</span><span class="obj-name">${o.label} ${extra}</span>${time}</div>`;
  }).join('');
}

function renderJungle(data, me) {
  const enemyTeam = me.team === 'ORDER' ? 'CHAOS' : 'ORDER';
  const jgs = [['ally', Objectives.findJungler(data.allPlayers, me.team)], ['enemy', Objectives.findJungler(data.allPlayers, enemyTeam)]];
  const t = data.gameData.gameTime / 60 || 1;
  $('junglers').innerHTML = jgs.map(([side, p]) => (p ? `
    <div class="jg ${side}">
      ${imgTag(DDragon.championIcon(p), '', '')}
      <div><b>${esc(p.championName)}</b> <span class="muted small">${side === 'ally' ? 'allié' : 'ennemi'}</span>
      <div class="small">Niv ${p.level} · <b>${p.scores.creepScore}</b> CS (${(p.scores.creepScore / t).toFixed(1)}/min) · ${p.scores.kills}/${p.scores.deaths}/${p.scores.assists}${p.isDead ? ' · <span class="bad">mort</span>' : ''}</div></div>
    </div>` : `<div class="jg ${side} muted small">Pas de jungler ${side === 'ally' ? 'allié' : 'ennemi'}</div>`)).join('');

  $('camps').innerHTML = Objectives.computeCamps(state.jungleTimers, data.gameData.gameTime).map((c) => `
    <button class="camp ${c.kind} ${c.side}${c.running ? ' running' : ''}" data-camp="${c.id}" title="Ctrl+Maj+${c.hotkey}">
      <span>${esc(c.label)}</span><b>${c.running ? fmtTime(c.remaining) : 'Dispo'}</b>
    </button>`).join('');
}

function describeEvent(e, teamOf) {
  const who = (n) => `<b class="${teamOf(n)}">${esc(n)}</b>`;
  const D = Objectives.DRAGON_TYPES;
  switch (e.EventName) {
    case 'GameStart': return '⚔️ Début de la partie';
    case 'MinionsSpawning': return '🪖 Les sbires arrivent';
    case 'FirstBlood': return `🩸 Premier sang pour ${who(e.Recipient)}`;
    case 'ChampionKill': return `${who(e.KillerName)} a tué ${who(e.VictimName)}${e.Assisters && e.Assisters.length ? ` <span class="muted">(+${e.Assisters.length})</span>` : ''}`;
    case 'Multikill': return `🔥 ${who(e.KillerName)} — ${['', '', 'Double', 'Triple', 'Quadra', 'PENTA'][e.KillStreak] || e.KillStreak}kill !`;
    case 'Ace': return `💀 ACE par ${who(e.Acer)}`;
    case 'FirstBrick': return `🧱 Première tour pour ${who(e.KillerName)}`;
    case 'TurretKilled': return `🏰 Tour détruite${e.KillerName && !e.KillerName.startsWith('Minion') ? ` par ${who(e.KillerName)}` : ''}`;
    case 'InhibKilled': return '💥 Inhibiteur détruit';
    case 'DragonKill': return `🐉 Dragon ${D[e.DragonType] || e.DragonType || ''} pour ${who(e.KillerName)}${e.Stolen === 'True' ? ' (VOLÉ !)' : ''}`;
    case 'HeraldKill': return `👁️ Héraut pour ${who(e.KillerName)}`;
    case 'HordeKill': return `🪲 Larve du néant pour ${who(e.KillerName)}`;
    case 'BaronKill': return `👑 Baron Nashor pour ${who(e.KillerName)}${e.Stolen === 'True' ? ' (VOLÉ !)' : ''}`;
    case 'AtakhanKill': return `🌑 Atakhan pour ${who(e.KillerName)}`;
    case 'GameEnd': return e.Result === 'Win' ? '🏆 VICTOIRE' : '❌ Défaite';
    default:
      // Nouvel objectif ajouté par Riot (inconnu de cette version) : on l'affiche quand même
      if (/Kill$/.test(e.EventName || '') && !Objectives.KNOWN_EVENTS.has(e.EventName)) {
        const label = e.EventName.replace(/Kill$/, '').replace(/([a-z])([A-Z])/g, '$1 $2');
        return `⭐ ${esc(label)}${e.KillerName ? ` pour ${who(e.KillerName)}` : ''}`;
      }
      return null;
  }
}

function renderEvents(data) {
  const byName = {};
  for (const p of data.allPlayers) {
    const cls = p.team === 'ORDER' ? 'blue' : 'red';
    for (const n of [p.riotIdGameName, p.summonerName, p.riotId, p.championName]) if (n) byName[n] = cls;
  }
  const events = ((data.events && data.events.Events) || []).slice(-40).reverse();
  $('events').innerHTML = events
    .map((e) => { const txt = describeEvent(e, (n) => byName[n] || ''); return txt ? `<li><span class="ev-time">${fmtTime(e.EventTime)}</span>${txt}</li>` : ''; })
    .join('') || '<li class="muted">Aucun événement pour l\'instant</li>';
}

// ===================== HISTORIQUE =====================
function loadHistoryFilter() {
  try { return localStorage.getItem('historyFilter') || 'all'; } catch (_) { return 'all'; }
}
state.historyFilter = loadHistoryFilter();

function groupStats(games) {
  const played = games.filter((g) => !g.remake);
  const wins = played.filter((g) => g.win).length;
  return { n: played.length, wins, losses: played.length - wins, wr: played.length ? wins / played.length : null };
}

function renderHistoryGroups(all) {
  const ranked = state.client && state.client.ranked;
  $('history-groups').innerHTML = Common.QUEUE_GROUPS.map((grp) => {
    const st = groupStats(Common.groupGames(all, grp.key));
    const q = grp.rankQueue && ranked ? ranked[grp.rankQueue] : null;
    const rank = q && q.tier && q.tier !== 'NONE'
      ? `<span class="rank-badge tier-${esc(q.tier.toLowerCase())}">${esc(TIER_SHORT[q.tier] || q.tier)}${isApex(q.tier) ? '' : ' ' + esc(q.division)} · ${q.leaguePoints} LP</span>`
      : '';
    return `<button class="queue-group${state.historyFilter === grp.key ? ' active' : ''}${st.n ? '' : ' empty-group'}" data-group="${grp.key}">
      <span class="qg-label">${esc(grp.label)}</span>
      <span class="qg-sub">${grp.sub ? esc(grp.sub) : rank || '&nbsp;'}</span>
      <span class="qg-count"><b>${st.n}</b> partie${st.n > 1 ? 's' : ''}</span>
      <span class="qg-wr">${st.n ? `<b class="${st.wr >= 0.5 ? 'good' : 'bad'}">${Math.round(st.wr * 100)}%</b> · ${st.wins}V ${st.losses}D` : '<span class="muted">—</span>'}</span>
    </button>`;
  }).join('');
}

function renderHistory() {
  const h = state.history || { games: [] };
  const all = h.games || [];
  const any = all.some((g) => !g.remake);
  $('history-empty').classList.toggle('hidden', any);
  $('history-groups').classList.toggle('hidden', !any);
  if (!any) {
    $('history-empty').textContent = h.error ? `Impossible de charger l'historique : ${h.error}` : (state.client.connected ? 'Chargement de l\'historique…' : 'Connecte le client League pour charger ton historique.');
    $('history-summary').innerHTML = $('history-list').innerHTML = $('history-champs').innerHTML = $('history-roles').innerHTML = '';
    return;
  }
  renderHistoryGroups(all);

  const filtered = Common.groupGames(all, state.historyFilter);
  const games = filtered.filter((g) => !g.remake);
  if (!games.length) {
    const label = (Common.QUEUE_GROUPS.find((g) => g.key === state.historyFilter) || {}).label || '';
    $('history-summary').innerHTML = $('history-champs').innerHTML = '';
    $('history-list').innerHTML = `<div class="card muted">Aucune partie « ${esc(label)} » dans tes ${all.length} dernières parties.</div>`;
    return;
  }

  const wins = games.filter((g) => g.win).length;
  const k = games.reduce((s, g) => s + g.kills, 0);
  const d = games.reduce((s, g) => s + g.deaths, 0);
  const a = games.reduce((s, g) => s + g.assists, 0);
  const counted = games.filter((g) => g.duration > 600);
  const minutes = counted.reduce((s, g) => s + g.duration / 60, 0);
  const perMin = (key) => (minutes ? counted.reduce((s, g) => s + g[key], 0) / minutes : null);
  const cs = perMin('cs'); const gold = perMin('gold'); const vision = perMin('vision');
  const card = (label, value, sub = '') => `<div class="card sum-card"><div class="muted small">${label}</div><div class="sum-value">${value}</div><div class="small muted">${sub}</div></div>`;
  $('history-summary').innerHTML = [
    card('Victoires', `<span class="${wins / games.length >= 0.5 ? 'good' : 'bad'}">${Math.round((wins / games.length) * 100)}%</span>`, `${wins}V ${games.length - wins}D sur ${games.length} parties`),
    card('KDA moyen', ((k + a) / Math.max(1, d)).toFixed(2), `${(k / games.length).toFixed(1)} / ${(d / games.length).toFixed(1)} / ${(a / games.length).toFixed(1)}`),
    card('CS / min', cs != null ? cs.toFixed(1) : '—', 'tous postes confondus · détail par poste ci-dessous'),
    card('Or / min', gold != null ? Math.round(gold) : '—', 'parties de plus de 10 min'),
    card('Vision / min', vision != null ? vision.toFixed(2) : '—', 'parties de plus de 10 min'),
  ].join('');

  const pool = {};
  for (const g of games) {
    const c = pool[g.championId] || (pool[g.championId] = { id: g.championId, n: 0, w: 0, k: 0, d: 0, a: 0 });
    c.n++; c.w += g.win ? 1 : 0; c.k += g.kills; c.d += g.deaths; c.a += g.assists;
  }
  // Les postes viennent de la mémoire des statistiques (plus précise que l'historique seul)
  const det = (state.stats && state.stats.details) || {};
  renderRoleTable($('history-roles'), games.map((g) => (det[g.gameId] && det[g.gameId].position ? { ...g, position: det[g.gameId].position } : g)), 'Par poste, comparé au rang');
  $('history-champs').innerHTML = Object.values(pool).sort((x, y) => y.n - x.n).slice(0, 5).map((c) => `
    <div class="pool-item">
      ${imgTag(DDragon.championIconById(c.id), 'pool-icon', '')}
      <div><b>${esc(DDragon.championName(c.id))}</b><div class="small muted">${c.n} partie${c.n > 1 ? 's' : ''} · <span class="${c.w / c.n >= 0.5 ? 'good' : 'bad'}">${Math.round((c.w / c.n) * 100)}%</span> · ${((c.k + c.a) / Math.max(1, c.d)).toFixed(1)} KDA</div></div>
    </div>`).join('');

  $('history-list').innerHTML = filtered.map((g) => {
    const min = g.duration / 60;
    const date = new Date(g.createdAt);
    return `<div class="match ${g.remake ? 'remake' : g.win ? 'win' : 'loss'}">
      <div class="m-result"><b>${g.remake ? 'Remake' : g.win ? 'Victoire' : 'Défaite'}</b><small>${esc(QUEUES[g.queueId] || g.gameMode || '')}</small><small>${fmtTime(g.duration)} · ${date.toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit' })} ${date.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}</small></div>
      <div class="m-champ">${imgTag(DDragon.championIconById(g.championId), 'm-icon', '')}<i>${g.level}</i></div>
      <div class="m-kda"><b>${g.kills} / <span class="bad">${g.deaths}</span> / ${g.assists}</b><small>${((g.kills + g.assists) / Math.max(1, g.deaths)).toFixed(2)} KDA</small></div>
      <div class="m-stat"><b>${g.cs}</b><small>CS · ${(g.cs / Math.max(min, 1)).toFixed(1)}/min</small></div>
      <div class="m-stat"><b>${fmtGold(g.gold)}</b><small>or</small></div>
      <div class="m-stat"><b>${g.vision}</b><small>vision</small></div>
      <div class="m-items">${g.items.map((id, i) => `<span class="item sm${i === 6 ? ' trinket' : ''}${id ? '' : ' slot-empty'}">${id ? imgTag(DDragon.itemIcon(id), '', '') : ''}</span>`).join('')}</div>
      ${g.remake ? '<span></span>' : `<span class="m-btns"><button class="btn m-coach" data-recap-game="${g.gameId}" title="Récap détaillé de la partie">📋 Récap</button><button class="btn m-coach" data-coach-game="${g.gameId}" title="Préparer un fichier pour faire analyser cette partie par Claude">🤖 Claude</button></span>`}
    </div>`;
  }).join('');
}


// ===================== ANALYSE CLAUDE (export) =====================
state.coach = { list: null, current: null, group: 'all', busy: false, feedback: '' };

// Markdown minimal et sûr (le texte est échappé avant toute mise en forme)
function md(text) {
  const inline = (t) => esc(t)
    .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
    .replace(/`([^`]+)`/g, '<code>$1</code>');
  const out = [];
  let list = null;
  let code = null;
  const close = () => { if (list) { out.push(`</${list}>`); list = null; } };
  for (const raw of String(text || '').split('\n')) {
    const line = raw.trimEnd();
    if (code !== null) {
      if (line.startsWith('```')) { out.push(`<pre>${esc(code)}</pre>`); code = null; } else code += `${raw}\n`;
      continue;
    }
    let m;
    if (line.startsWith('```')) { close(); code = ''; }
    else if ((m = line.match(/^#{1,2}\s+(.*)/))) { close(); out.push(`<h3>${inline(m[1])}</h3>`); }
    else if ((m = line.match(/^#{3,6}\s+(.*)/))) { close(); out.push(`<h4>${inline(m[1])}</h4>`); }
    else if ((m = line.match(/^>\s?(.*)/))) { close(); out.push(`<blockquote>${inline(m[1])}</blockquote>`); }
    else if ((m = line.match(/^\s*[-*•]\s+(.*)/))) { if (list !== 'ul') { close(); out.push('<ul>'); list = 'ul'; } out.push(`<li>${inline(m[1])}</li>`); }
    else if ((m = line.match(/^\s*\d+[.)]\s+(.*)/))) { if (list !== 'ol') { close(); out.push('<ol>'); list = 'ol'; } out.push(`<li>${inline(m[1])}</li>`); }
    else if (!line.trim()) { close(); }
    else { close(); out.push(`<p>${inline(line)}</p>`); }
  }
  close();
  if (code !== null) out.push(`<pre>${esc(code)}</pre>`);
  return out.join('');
}

const fmtSize = (b) => (b > 1024 ? `${Math.round(b / 1024)} Ko` : `${b} o`);

async function refreshCoachList() {
  state.coach.list = await api.coach.list();
  renderCoach();
}

async function selectExport(name) {
  const res = await api.coach.read(name);
  if (!res.ok) return;
  const meta = (state.coach.list.files || []).find((f) => f.name === name) || {};
  state.coach.current = { name, title: meta.title || name, size: meta.size || res.content.length, content: res.content };
  $('coach-clips').classList.add('hidden');
  state.coach.feedback = '';
  renderCoach();
}

function renderCoach() {
  const c = state.coach;
  if (!$('coach-group').options.length) {
    $('coach-group').innerHTML = Common.QUEUE_GROUPS.map((g) => `<option value="${g.key}">${esc(g.label)}</option>`).join('');
  }
  $('coach-group').value = c.group;
  const games = Common.groupGames(state.history.games || [], c.group).filter((g) => !g.remake).slice(0, 15);
  $('coach-games').innerHTML = games.map((g) => `
    <button class="coach-game ${g.win ? 'win' : 'loss'}" data-coach-game="${g.gameId}" ${c.busy ? 'disabled' : ''}>
      ${imgTag(DDragon.championIconById(g.championId), 'cg-icon', '')}
      <span class="cg-main"><b>${esc(DDragon.championName(g.championId))}</b><small>${g.win ? 'Victoire' : 'Défaite'} · ${g.kills}/${g.deaths}/${g.assists} · ${esc(QUEUES[g.queueId] || '')}</small></span>
      <span class="cg-date">${new Date(g.createdAt).toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit' })}</span>
    </button>`).join('') || `<div class="muted small">${state.client.connected ? 'Aucune partie dans cette catégorie.' : 'Ouvre le client League pour charger tes parties.'}</div>`;
  $('coach-trends').disabled = c.busy;

  const cur = c.current;
  $('coach-ready').classList.toggle('hidden', !cur);
  if (cur) {
    $('coach-ready-title').textContent = cur.title;
    $('coach-ready-size').textContent = fmtSize(cur.size);
    if ($('coach-preview').dataset.name !== cur.name) {
      $('coach-preview').innerHTML = md(cur.content);
      $('coach-preview').dataset.name = cur.name;
    }
  }
  $('coach-feedback').textContent = c.feedback;
  $('coach-feedback').className = `small ${c.feedbackError ? 'bad' : 'good'}`;

  const list = c.list || { files: [] };
  $('coach-msg').textContent = list.chatMessage || '';
  $('coach-dir').textContent = list.dir ? `Dossier : ${list.dir}` : '';
  $('coach-files').innerHTML = (list.files || []).slice(0, 20).map((f) => `
    <div class="coach-file${cur && cur.name === f.name ? ' active' : ''}">
      <button class="cf-open" data-export="${esc(f.name)}"><span>${esc(f.title)}</span><small>${new Date(f.createdAt).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })} · ${fmtSize(f.size)}</small></button>
      <button class="cc-del" data-export-del="${esc(f.name)}" title="Supprimer">✕</button>
    </div>`).join('') || '<div class="muted small">Aucun fichier pour l\'instant : choisis une partie ou tes tendances à gauche.</div>';
}

async function prepareExport(promise) {
  $('coach-error').textContent = '';
  state.coach.busy = true;
  state.coach.feedback = 'Préparation du fichier…';
  state.coach.feedbackError = false;
  state.tab = 'coach';
  render();
  const res = await promise;
  state.coach.busy = false;
  if (!res.ok) {
    state.coach.feedback = `⚠️ ${res.error}`;
    state.coach.feedbackError = true;
    state.coach.current = null;
    renderCoach();
    $('coach-error').textContent = `⚠️ ${res.error}`;
    return;
  }
  await refreshCoachList();
  await selectExport(res.name);
  const cc = $('coach-clips');
  if (res.clips && res.clips.count) {
    cc.innerHTML = `🎬 <b>${res.clips.count} clip${res.clips.count > 1 ? 's' : ''} vidéo</b> de cette partie. Ouvre leur dossier et glisse-les dans la conversation avec le fichier : il dit à Claude ce que montre chaque clip. <button class="btn small-btn" data-clip-folder="${esc(res.clips.dir)}">📂 Ouvrir le dossier des clips</button>`;
    cc.classList.remove('hidden');
  }
  state.coach.feedback = 'Fichier prêt. Suis les 3 étapes ci-dessus.';
  renderCoach();
}

document.addEventListener('click', async (e) => {
  const ext = e.target.closest('[data-external]');
  if (ext) { e.preventDefault(); api.openExternal(ext.dataset.external); return; }
  const game = e.target.closest('[data-coach-game]');
  if (game) { e.preventDefault(); prepareExport(api.coach.exportGame(Number(game.dataset.coachGame))); return; }
  const exp = e.target.closest('[data-export]');
  if (exp) { selectExport(exp.dataset.export); return; }
  const del = e.target.closest('[data-export-del]');
  if (del) {
    await api.coach.remove(del.dataset.exportDel);
    if (state.coach.current && state.coach.current.name === del.dataset.exportDel) state.coach.current = null;
    refreshCoachList();
  }
});
const coachFeedback = (msg) => { state.coach.feedback = msg; state.coach.feedbackError = false; renderCoach(); };
$('coach-group').addEventListener('change', (e) => { state.coach.group = e.target.value; renderCoach(); });
$('coach-trends').addEventListener('click', () => prepareExport(api.coach.exportTrends(state.coach.group)));
$('coach-open-claude').addEventListener('click', () => { api.coach.openClaude(); coachFeedback('claude.ai s\'ouvre dans ton navigateur.'); });
$('coach-show').addEventListener('click', () => { if (state.coach.current) { api.coach.show(state.coach.current.name); coachFeedback('Le fichier est sélectionné dans l\'Explorateur : glisse-le dans la conversation Claude.'); } });
$('coach-copy').addEventListener('click', async () => { if (state.coach.current) { await api.coach.copy(state.coach.current.name); coachFeedback('Texte copié ✓ Colle-le dans Claude avec Ctrl + V.'); } });
$('coach-copy-msg').addEventListener('click', async () => { await api.coach.copyMessage(); coachFeedback('Message copié ✓'); });
$('coach-folder').addEventListener('click', () => api.coach.openFolder());
refreshCoachList();

// ===================== RÉGLAGES =====================
function renderDisplayBanner() {
  const d = state.display || {};
  const bad = d.mode != null && d.mode !== 2;
  const inGame = state.gameStatus === 'ingame';
  let text = '';
  if (bad) {
    text = `⚠️ Le jeu est en <b>${esc(d.label || 'Plein écran')}</b> : l'overlay ne peut pas s'afficher par-dessus. Passe en <b>Fenêtré sans bordure</b>.`;
  } else if (d.changed && inGame) {
    text = 'ℹ️ Mode <b>Fenêtré sans bordure</b> réglé pour les prochaines parties. Pour celle-ci : <kbd>Échap</kbd> → <b>Vidéo</b> → <b>Mode de fenêtre</b> → <b>Sans bordure</b>.';
  }
  if (d.error) text = `⚠️ ${esc(d.error)} Dans le jeu : <kbd>Échap</kbd> → <b>Vidéo</b> → <b>Mode de fenêtre</b> → <b>Sans bordure</b>.`;
  $('display-banner').classList.toggle('hidden', !text);
  $('display-banner').classList.toggle('info', !bad && !d.error);
  $('display-banner-text').innerHTML = text;
  $('btn-borderless').classList.toggle('hidden', !bad);
}

function renderObjectiveSettings() {
  const rules = Objectives.effectiveRules(state.settings);
  const mm = (sec) => `${Math.floor(sec / 60)}:${String(Math.round(sec % 60)).padStart(2, '0')}`;
  $('set-patch').textContent = state.settings.currentPatch ? `saison ${state.settings.currentPatch}` : 'version inconnue (ouvre le client League)';
  $('set-objectives').innerHTML = Objectives.OBJECTIVES.map((o) => {
    const r = rules[o.key];
    return `<tr>
      <td>${o.icon} ${esc(o.label)}</td>
      <td><span class="${r.enabled ? 'good' : 'muted'}">${r.enabled ? 'affiché' : 'masqué'}</span> <small class="muted">— ${esc(r.reason)}</small></td>
      <td><select class="select" data-obj-mode="${o.key}">
        <option value="auto"${r.mode === 'auto' ? ' selected' : ''}>Auto</option>
        <option value="on"${r.mode === 'on' ? ' selected' : ''}>Toujours</option>
        <option value="off"${r.mode === 'off' ? ' selected' : ''}>Jamais</option></select></td>
      <td><input class="time-input" data-obj-first="${o.key}" value="${mm(r.first)}" title="Première apparition (min:s)"></td>
    </tr>`;
  }).join('');
}

function renderUpdate() {
  const u = state.update || {};
  $('upd-current').textContent = u.current ? `v${u.current}` : '—';
  const txt = {
    disabled: 'mises à jour automatiques actives seulement dans la version installée',
    idle: 'vérification prévue dans quelques secondes',
    checking: 'recherche en cours…',
    uptodate: `à jour ✓${u.checkedAt ? ` (vérifié à ${new Date(u.checkedAt).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })})` : ''}`,
    downloading: `téléchargement de la v${u.version} : ${u.percent || 0} %`,
    ready: `v${u.version} prête à installer`,
    error: `⚠️ ${u.error || 'erreur'}`,
  }[u.status] || '';
  $('upd-status').textContent = txt;
  $('upd-status').className = u.status === 'ready' || u.status === 'uptodate' ? 'good' : u.status === 'error' ? 'bad' : 'muted';
  $('upd-install').classList.toggle('hidden', u.status !== 'ready');
  $('upd-check').disabled = u.status === 'disabled' || u.status === 'checking' || u.status === 'downloading';
  $('upd-bar').classList.toggle('hidden', u.status !== 'downloading');
  $('upd-fill').style.width = `${u.percent || 0}%`;
}

async function renderTranslator() {
  if (document.activeElement !== $('tr-email')) $('tr-email').value = state.settings.translatorEmail || '';
  const st = await api.translator.status();
  $('tr-status').textContent = `${st.cached} conseil${st.cached > 1 ? 's' : ''} déjà traduit${st.cached > 1 ? 's' : ''}${st.quotaReached ? ' · limite du jour atteinte : nouvelle tentative plus tard (les conseils restent en anglais d\'ici là)' : ''}.`;
}

function renderSettings() {
  const s = state.settings;
  renderTranslator();
  renderClipsSettings();
  renderUpdate();
  renderObjectiveSettings();
  const d = state.display || {};
  $('display-mode').textContent = d.mode != null ? d.label : (state.client.connected ? 'inconnu' : 'inconnu (client non connecté)');
  $('display-mode').className = d.mode == null ? '' : d.mode === 2 ? 'good' : 'bad';
  $('set-auto-borderless').checked = s.autoBorderless !== false;
  $('set-autostart').checked = Boolean(state.autoStart);
  $('set-autobuild').checked = Boolean(s.autoApplyBuild);
  $('set-bench').value = s.benchmark || 'AUTO';
  $('set-overlay').checked = s.overlayEnabled !== false;
  for (const cb of document.querySelectorAll('#tab-settings [data-section]')) cb.checked = (s.overlaySections || {})[cb.dataset.section] !== false;
  $('set-opacity').value = s.overlayOpacity || 0.92;
  $('set-opacity-val').textContent = `${Math.round((s.overlayOpacity || 0.92) * 100)}%`;
  $('set-scale').value = s.overlayScale || 1;
  $('set-scale-val').textContent = `${Math.round((s.overlayScale || 1) * 100)}%`;
  const hk = state.hotkeys;
  if (hk) {
    const failed = new Set(hk.failed || []);
    const pretty = (k) => k.replace('CommandOrControl', 'Ctrl').replace('Shift', 'Maj').split('+').map((x) => `<kbd>${esc(x)}</kbd>`).join(' + ');
    const editable = (label, key, value) => `<tr><td>${esc(label)}</td><td><button class="hk-btn${failed.has(value) ? ' failed' : ''}${state.hkCapture === key ? ' capturing' : ''}" data-hk="${key}">${state.hkCapture === key ? 'Appuie sur ta combinaison…' : pretty(value)}</button></td></tr>`;
    $('hotkeys').innerHTML = [
      editable('Afficher / masquer l\'overlay', 'toggleOverlay', hk.toggleOverlay),
      editable('Déverrouiller l\'overlay (déplacer, changer le niveau)', 'unlockOverlay', hk.unlockOverlay),
      editable('Appliquer la build recommandée (sélection des champions)', 'applyBuild', hk.applyBuild),
      `<tr><td>Timers des camps de jungle (touches 1 à 6)</td><td><select class="select" id="hk-camp-mod">${[['CommandOrControl+Shift', 'Ctrl + Maj'], ['CommandOrControl+Alt', 'Ctrl + Alt'], ['Alt+Shift', 'Alt + Maj'], ['CommandOrControl+Alt+Shift', 'Ctrl + Alt + Maj']].map(([v, l]) => `<option value="${v}"${hk.campModifier === v ? ' selected' : ''}>${l} + 1…6</option>`).join('')}</select></td></tr>`,
      ...hk.camps.map((c) => `<tr class="muted"><td>Timer : ${esc(c.label)}</td><td class="${failed.has(c.key) ? 'bad' : ''}">${pretty(c.key)}</td></tr>`),
    ].join('');
    $('hk-failed').textContent = failed.size ? `⚠️ Déjà utilisé par un autre logiciel (ou invalide) : ${[...failed].map((k) => k.replace('CommandOrControl', 'Ctrl').replace('Shift', 'Maj')).join(', ')}. Choisis une autre combinaison.` : '';
  }
}

// ---------- Raccourcis modifiables ----------
function accelFromEvent(e) {
  const keyMap = { ' ': 'Space', ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right' };
  if (['Control', 'Shift', 'Alt', 'Meta'].includes(e.key)) return null; // on attend la touche principale
  let key = keyMap[e.key] || (e.code.startsWith('Key') ? e.code.slice(3) : e.code.startsWith('Digit') ? e.code.slice(5) : /^F\d+$/.test(e.key) ? e.key : null);
  if (!key) return null;
  const mods = [];
  if (e.ctrlKey) mods.push('CommandOrControl');
  if (e.altKey) mods.push('Alt');
  if (e.shiftKey) mods.push('Shift');
  if (!mods.length && !/^F\d+$/.test(key)) return null; // une lettre seule gênerait la saisie en jeu
  return [...mods, key].join('+');
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-hk]');
  if (b) { state.hkCapture = b.dataset.hk; renderSettings(); }
});
document.addEventListener('keydown', (e) => {
  if (!state.hkCapture) return;
  e.preventDefault();
  if (e.key === 'Escape') { state.hkCapture = null; renderSettings(); return; }
  const acc = accelFromEvent(e);
  if (!acc) return;
  const key = state.hkCapture;
  state.hkCapture = null;
  api.setSettings({ hotkeys: { ...(state.settings.hotkeys || {}), [key]: acc } });
}, true);
document.addEventListener('change', (e) => {
  if (e.target.id === 'hk-camp-mod') api.setSettings({ hotkeys: { ...(state.settings.hotkeys || {}), campModifier: e.target.value } });
});
$('hk-reset').addEventListener('click', () => api.setSettings({ hotkeys: {} }));
api.onHotkeys((h) => { state.hotkeys = h; if (state.tab === 'settings') renderSettings(); });
$('set-scale').addEventListener('input', (e) => { $('set-scale-val').textContent = `${Math.round(Number(e.target.value) * 100)}%`; });
$('set-scale').addEventListener('change', (e) => api.setSettings({ overlayScale: Number(e.target.value) }));
$('tr-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const email = $('tr-email').value.trim();
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { $('tr-msg').className = 'small bad'; $('tr-msg').textContent = 'Adresse e-mail invalide.'; return; }
  await api.setSettings({ translatorEmail: email });
  await api.translator.reset();
  $('tr-email').blur();
  $('tr-msg').className = 'small good';
  $('tr-msg').textContent = email ? 'Adresse enregistrée ✓ (limite de traduction relevée)' : 'Adresse retirée ✓';
  renderTranslator();
});
$('log-export').addEventListener('click', async () => {
  const file = await api.exportLog();
  $('log-export-msg').textContent = `Enregistré : ${file}`;
});

// ===================== BRANCHEMENTS =====================
document.addEventListener('error', (e) => { if (e.target.tagName === 'IMG') e.target.style.visibility = 'hidden'; }, true);
document.addEventListener('load', (e) => { if (e.target.tagName === 'IMG') e.target.style.visibility = 'visible'; }, true);

for (const t of document.querySelectorAll('.tab')) t.addEventListener('click', () => { state.tab = t.dataset.tab; render(); });

const benchOptions = Benchmarks.choices().map((c) => `<option value="${c.value}">${esc(c.label)}</option>`).join('');
$('bench-select').innerHTML = benchOptions;
$('set-bench').innerHTML = benchOptions;
const setBench = (e) => api.setSettings({ benchmark: e.target.value });
$('bench-select').addEventListener('change', setBench);
$('set-bench').addEventListener('change', setBench);
$('set-autostart').addEventListener('change', async (e) => { state.autoStart = await api.setAutoStart(e.target.checked); render(); });
const goBorderless = async () => { state.display = await api.setBorderless(); render(); };
$('btn-borderless').addEventListener('click', goBorderless);
$('btn-borderless-2').addEventListener('click', goBorderless);
$('set-auto-borderless').addEventListener('change', async (e) => { state.display = await api.setAutoBorderless(e.target.checked); render(); });
$('upd-check').addEventListener('click', async () => { state.update = await api.update.check(); renderUpdate(); });
$('upd-install').addEventListener('click', async () => {
  const r = await api.update.install();
  if (r && !r.ok && r.error) { $('upd-status').textContent = `⚠️ ${r.error}`; $('upd-status').className = 'bad'; }
});
api.update.onState((u) => { state.update = u; if (state.tab === 'settings') renderUpdate(); renderUpdateBadge(); });
function renderUpdateBadge() {
  const t = document.querySelector('[data-tab="settings"]');
  t.classList.toggle('has-update', Boolean(state.update && state.update.status === 'ready'));
}
$('set-objectives').addEventListener('change', (e) => {
  const mode = e.target.closest('[data-obj-mode]');
  if (mode) api.setSettings({ objectiveModes: { ...(state.settings.objectiveModes || {}), [mode.dataset.objMode]: mode.value } });
  const first = e.target.closest('[data-obj-first]');
  if (first) {
    const m = String(first.value).match(/^(\d{1,2})(?::(\d{1,2}))?$/);
    if (!m) { renderSettings(); return; }
    const sec = Number(m[1]) * 60 + Number(m[2] || 0);
    api.setSettings({ objectiveFirst: { ...(state.settings.objectiveFirst || {}), [first.dataset.objFirst]: sec } });
  }
});
$('set-objectives-reset').addEventListener('click', () => api.setSettings({ objectiveModes: {}, objectiveFirst: {}, objectiveStats: {} }));
$('set-autobuild').addEventListener('change', (e) => api.setSettings({ autoApplyBuild: e.target.checked }));
$('set-overlay').addEventListener('change', (e) => api.setSettings({ overlayEnabled: e.target.checked }));
for (const cb of document.querySelectorAll('#tab-settings [data-section]')) {
  cb.addEventListener('change', () => api.setSettings({ overlaySections: { ...(state.settings.overlaySections || {}), [cb.dataset.section]: cb.checked } }));
}
$('set-opacity').addEventListener('input', (e) => api.setSettings({ overlayOpacity: Number(e.target.value) }));
$('btn-overlay-unlock').addEventListener('click', () => api.setOverlayInteractive(true));
$('btn-overlay-reset').addEventListener('click', () => api.resetOverlayPosition());
$('history-groups').addEventListener('click', (e) => {
  const el = e.target.closest('[data-group]');
  if (!el) return;
  state.historyFilter = el.dataset.group;
  try { localStorage.setItem('historyFilter', state.historyFilter); } catch (_) { /* pas grave */ }
  render();
});
$('btn-refresh-history').addEventListener('click', async () => { state.history = await api.refreshHistory(); render(); });
$('camps').addEventListener('click', (e) => { const el = e.target.closest('[data-camp]'); if (el) api.toggleCamp(el.dataset.camp); });
$('btn-pin').addEventListener('click', async () => {
  state.alwaysOnTop = await api.setAlwaysOnTop(!state.alwaysOnTop);
  $('btn-pin').classList.toggle('active', state.alwaysOnTop);
});

api.onClientState((client) => { state.client = client; render(); });
api.onGameStatus((status) => {
  state.gameStatus = status;
  if (status === 'none') { state.data = null; state.csHistory = []; }
  render();
});
api.onGameData((data) => { state.data = data; state.gameStatus = 'ingame'; render(); });
api.onGameTick((t) => {
  if (!state.data) return;
  state.data = {
    ...state.data,
    activePlayer: { ...state.data.activePlayer, currentGold: t.gold },
    gameData: { ...state.data.gameData, gameTime: t.gameTime != null ? t.gameTime : state.data.gameData.gameTime },
    riftPulse: { cs: t.cs, csOfficial: t.csOfficial, csEstimated: t.csEstimated },
  };
  if (state.tab === 'live' && state.gameStatus === 'ingame') {
    const me = findMe(state.data);
    if (me) renderRealtime(state.data, me);
  }
});
api.onSettings((s) => { state.settings = s; render(); });
api.onHistory((h) => { state.history = h; render(); });
api.onChampSelect((cs) => { state.champSelect = cs; render(); });
api.onPlayersInfo((pi) => { state.playersInfo = pi || {}; render(); });
api.onDisplayMode((d) => { state.display = d; render(); });
api.onAutoStart((v) => { state.autoStart = v; render(); });
api.onJungleTimers((t) => { state.jungleTimers = t || {}; render(); });

(async () => {
  const init = await api.getState();
  Object.assign(state, {
    client: init.client, gameStatus: init.gameStatus, data: init.gameData, alwaysOnTop: init.alwaysOnTop,
    settings: init.settings, history: init.history, champSelect: init.champSelect, playersInfo: init.playersInfo,
    jungleTimers: init.jungleTimers, hotkeys: init.hotkeys, autoStart: init.autoStart, display: init.display, builds: init.builds, update: init.update, pool: init.pool, opggPlayers: init.opggPlayers || {}, recap: init.recap, lane: init.lane,
  });
  $('btn-pin').classList.toggle('active', state.alwaysOnTop);
  if (init.mock) $('footer').textContent += ' · MODE DÉMO (client et partie simulés)';
  render();
  await DDragon.ready;
  render();
})();


// ===================== PROJET CLAUDE ET OBJECTIFS DE CLAUDE =====================
async function renderProjectCard() {
  const st = await api.project.status();
  const acc = st.account ? ` · compte ${st.account}` : '';
  $('proj-badge').textContent = (st.exists ? `· profil du ${new Date(st.updatedAt).toLocaleDateString('fr-FR')}` : '· à créer') + acc;
}
$('proj-copy').addEventListener('click', async () => { await api.project.copyInstructions(); $('proj-msg').textContent = '✓ Instructions copiées : colle-les dans le projet Claude.'; });
$('proj-profile').addEventListener('click', async () => { await api.project.showProfile(); renderProjectCard(); });
$('proj-refresh').addEventListener('click', async () => {
  $('proj-msg').textContent = 'Mise à jour…';
  const r = await api.project.generate();
  $('proj-msg').textContent = r.ok ? '✓ Profil mis à jour : remplace-le dans les connaissances du projet.' : `⚠️ ${r.error}`;
  renderProjectCard();
});
$('coach-project').addEventListener('toggle', () => { if ($('coach-project').open) renderProjectCard(); });
renderProjectCard();

let importedGoals = [];
function renderGoalImport(res) {
  const el = $('goal-import-preview');
  importedGoals = res.goals;
  if (!res.goals.length) { el.innerHTML = `<div class="small bad">${esc(res.errors[0] || 'Aucun objectif trouvé.')}</div>`; return; }
  const existing = state.settings.goals || [];
  const games = state.stats ? state.stats.games : []; const details = state.stats ? state.stats.details : {};
  const rows = res.goals.map((g) => {
    const t = Playstyle.GOAL_TYPES.find((x) => x.key === g.type);
    const p = Playstyle.goalProgress(g, games, details, 10);
    const replaces = existing.some((x) => x.type === g.type && (x.position || 'ALL') === g.position);
    const where = g.position === 'ALL' ? 'tous les postes' : Playstyle.POSITION_LABELS[g.position];
    return `<div class="gi-row"><b>${esc(goalText(g))}</b> <span class="muted small">(${esc(where)})</span>
      ${p.total ? `<span class="small muted"> · aujourd'hui : moyenne ${p.avgValue.toFixed(t.digits)}${t.unit}, atteint ${p.hits}/${p.total}</span>` : ''}
      ${replaces ? '<span class="small ok"> · remplace ton objectif actuel du même type</span>' : ''}
      ${g.note ? `<div class="small muted">${esc(g.note)}</div>` : ''}</div>`;
  }).join('');
  el.innerHTML = `<div class="gi-list">${rows}</div>
    ${res.errors.length ? `<div class="small bad">${res.errors.map(esc).join('<br>')}</div>` : ''}
    <div class="btn-row"><button class="btn primary" id="goal-import-apply">✓ Suivre ces ${res.goals.length} objectif${res.goals.length > 1 ? 's' : ''}</button><span id="goal-import-msg" class="small muted"></span></div>`;
}
$('goal-import-paste').addEventListener('click', async () => {
  $('goal-import-text').value = await api.readClipboard();
  renderGoalImport(Playstyle.parseClaudeGoals($('goal-import-text').value));
});
$('goal-import-read').addEventListener('click', () => renderGoalImport(Playstyle.parseClaudeGoals($('goal-import-text').value)));
document.addEventListener('click', async (e) => {
  if (e.target.id !== 'goal-import-apply' || !importedGoals.length) return;
  const key = (g) => `${g.type}|${g.position || 'ALL'}`;
  const incoming = new Set(importedGoals.map(key));
  const kept = (state.settings.goals || []).filter((g) => !incoming.has(key(g)));
  const added = importedGoals.map((g, i) => ({ id: `c${Date.now().toString(36)}${i}`, type: g.type, target: g.target, position: g.position, note: g.note, source: 'claude', createdAt: Date.now() }));
  await api.setSettings({ goals: [...kept, ...added] });
  $('goal-import-msg').textContent = `✓ ${added.length} objectif(s) suivi(s) : retrouve-les dans Statistiques → Mes objectifs.`;
  $('goal-import-text').value = '';
  importedGoals = [];
});
