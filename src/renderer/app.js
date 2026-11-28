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
}

function renderChampSelect() {
  const cs = state.champSelect;
  $('champselect').classList.toggle('hidden', !cs);
  renderBuild();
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
      <span class="cs-rank">${p.info ? rankBadge(p.info.solo) : ''}</span>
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
  if (build.tip) tips.push(`💡 ${esc(build.tip)} <span class="muted small">(conseil OP.GG, en anglais)</span>`);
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
      <td class="rank-cell">${p.isBot ? '<span class="muted small">IA</span>' : info ? rankBadge(info.solo) : '<span class="muted small">…</span>'}</td>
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
    $('history-summary').innerHTML = $('history-list').innerHTML = $('history-champs').innerHTML = '';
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
    card('CS / min', cs != null ? cs.toFixed(1) : '—', 'parties de plus de 10 min'),
    card('Or / min', gold != null ? Math.round(gold) : '—', 'parties de plus de 10 min'),
    card('Vision / min', vision != null ? vision.toFixed(2) : '—', 'parties de plus de 10 min'),
  ].join('');

  const pool = {};
  for (const g of games) {
    const c = pool[g.championId] || (pool[g.championId] = { id: g.championId, n: 0, w: 0, k: 0, d: 0, a: 0 });
    c.n++; c.w += g.win ? 1 : 0; c.k += g.kills; c.d += g.deaths; c.a += g.assists;
  }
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
      ${g.remake ? '<span></span>' : `<button class="btn m-coach" data-coach-game="${g.gameId}" title="Préparer un fichier pour faire analyser cette partie par Claude">🤖 Analyser</button>`}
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

function renderSettings() {
  const s = state.settings;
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
  const hk = state.hotkeys;
  if (hk) {
    const pretty = (k) => k.replace('CommandOrControl', 'Ctrl').replace('Shift', 'Maj').split('+').map((x) => `<kbd>${esc(x)}</kbd>`).join(' + ');
    $('hotkeys').innerHTML = [
      ['Afficher / masquer l\'overlay', hk.toggleOverlay],
      ['Déverrouiller l\'overlay (déplacer, changer le niveau)', hk.unlockOverlay],
      ['Appliquer la build recommandée (sélection des champions)', hk.applyBuild],
      ...hk.camps.map((c) => [`Timer : ${c.label}`, c.key]),
    ].map(([l, k]) => `<tr><td>${esc(l)}</td><td>${pretty(k)}</td></tr>`).join('');
  }
}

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
    jungleTimers: init.jungleTimers, hotkeys: init.hotkeys, autoStart: init.autoStart, display: init.display, builds: init.builds, update: init.update,
  });
  $('btn-pin').classList.toggle('active', state.alwaysOnTop);
  if (init.mock) $('footer').textContent += ' · MODE DÉMO (client et partie simulés)';
  render();
  await DDragon.ready;
  render();
})();
