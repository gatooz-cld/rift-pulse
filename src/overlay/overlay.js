/* global Common, Objectives, Benchmarks, DDragon */
const api = window.riftPulse;
const $ = (id) => document.getElementById(id);
const { esc, fmtTime, fmtGold, findMe } = Common;

const state = {
  data: null, gameStatus: 'none', settings: {}, history: null, client: {},
  jungleTimers: {}, interactive: false,
};

const OBJ_ICONS = { dragon: '🐉', grubs: '🪲', herald: '👁️', atakhan: '🌑', baron: '👑' };

function itemsGold(p) {
  return (p.items || []).reduce((s, it) => s + DDragon.itemGold(it.itemID) * (it.count || 1), 0);
}

function benchContext(me) {
  const solo = state.client && state.client.ranked && state.client.ranked.solo;
  return { role: me && me.position, ownTier: solo && solo.tier, mine: state.history && state.history.rates };
}

// ---------- rendu ----------
function renderBenchmarks(data, me) {
  const minutes = data.gameData.gameTime / 60;
  const { label, rates } = Benchmarks.getRates(state.settings.benchmark || 'AUTO', benchContext(me));
  $('ov-bench-label').textContent = label;
  const values = {
    cs: me.scores.creepScore,
    gold: itemsGold(me) + Math.floor(data.activePlayer.currentGold || 0),
    kills: me.scores.kills,
    vision: me.scores.wardScore,
  };
  const rows = Benchmarks.compare(values, rates, minutes);
  $('ov-bench-rows').innerHTML = rows.map((r) => {
    const cls = r.ratio >= 1 ? 'good' : r.ratio >= 0.85 ? 'ok' : 'bad';
    const isGold = r.key === 'gold';
    const fmt = (v) => (isGold ? fmtGold(v) : r.key === 'kills' ? v.toFixed(1) : Math.round(v));
    const diff = r.diff >= 0 ? `+${fmt(r.diff)}` : `-${fmt(-r.diff)}`;
    const sub = r.key === 'cs' ? ` <span>${r.perMin.toFixed(1)}/min</span>` : '';
    return `<div class="bench-row">
      <span class="bench-label">${r.short}</span>
      <div class="bench-mid">
        <div class="bench-vals"><b>${isGold ? fmtGold(r.value) : Math.round(r.value)}${sub}</b><span>moy. ${fmt(r.expected)}</span></div>
        <div class="bench-bar"><i class="bg-${cls}" style="width:${Math.min(r.ratio / 1.5, 1) * 100}%"></i></div>
      </div>
      <span class="bench-diff ${cls}">${diff}</span>
    </div>`;
  }).join('');
}

function renderObjectives(data, me) {
  const list = Objectives.computeObjectives(data, me.team);
  $('ov-objectives').innerHTML = list.map((o) => {
    let extra = '';
    if (o.key === 'dragon') {
      extra = `<small><span class="ally">${o.counts.ally}</span>-<span class="enemy">${o.counts.enemy}</span>${o.soul ? ` · âme ${o.soul === 'ally' ? 'alliée' : 'ennemie'}` : ''}</small>`;
    } else if (o.key === 'grubs' && (o.counts.ally || o.counts.enemy)) {
      extra = `<small><span class="ally">${o.counts.ally}</span>-<span class="enemy">${o.counts.enemy}</span></small>`;
    } else if (o.key === 'baron' && o.buffUntil) {
      extra = `<small class="${o.buffSide}">buff ${fmtTime(o.buffUntil - data.gameData.gameTime)}</small>`;
    }
    let time;
    if (o.state === 'taken') time = `<span class="obj-time taken ${o.takenBy || ''}">${o.takenBy === 'ally' ? 'Pris ✓' : o.takenBy === 'enemy' ? 'Perdu' : 'Pris'}</span>`;
    else if (o.state === 'alive') time = '<span class="obj-time alive">EN VIE</span>';
    else time = `<span class="obj-time ${o.remaining <= 60 ? 'soon' : ''}">${fmtTime(o.remaining)}</span>`;
    return `<div class="obj-row"><span class="obj-icon">${OBJ_ICONS[o.key] || '•'}</span><span class="obj-name">${o.label}${extra}</span>${time}</div>`;
  }).join('');
}

function renderJungle(data, me) {
  const enemyTeam = me.team === 'ORDER' ? 'CHAOS' : 'ORDER';
  const ally = Objectives.findJungler(data.allPlayers, me.team);
  const enemy = Objectives.findJungler(data.allPlayers, enemyTeam);
  const card = (p, side) => {
    if (!p) return `<div class="jg ${side}${side === 'enemy' ? ' right' : ''}"><span class="ph"></span><div><b>—</b><small>pas de jungler</small></div></div>`;
    const icon = DDragon.championIcon(p);
    return `<div class="jg ${side}${side === 'enemy' ? ' right' : ''}">
      ${icon ? `<img src="${esc(icon)}" alt="">` : '<span class="ph"></span>'}
      <div><b>${esc(p.championName)}</b><small>niv ${p.level} · ${p.scores.creepScore} CS${p.isDead ? ' · ☠' : ''}</small></div>
    </div>`;
  };
  let diff = '';
  if (ally && enemy) {
    const d = ally.scores.creepScore - enemy.scores.creepScore;
    diff = `<span class="${d >= 0 ? 'good' : 'bad'}">${d >= 0 ? '+' : ''}${d}</span><br>CS`;
  }
  $('ov-junglers').innerHTML = `${card(ally, 'ally')}<div class="jg-vs">${diff}</div>${card(enemy, 'enemy')}`;

  const camps = Objectives.computeCamps(state.jungleTimers, data.gameData.gameTime);
  $('ov-camps').innerHTML = camps.map((c) => `
    <div class="camp ${c.kind} ${c.side}${c.running ? ' running' : ''}" data-camp="${c.id}" title="${esc(c.label)} (Ctrl+Maj+${c.hotkey})">
      <div class="c-name">${c.short}</div>
      <div class="c-time">${c.running ? fmtTime(c.remaining) : '✓'}</div>
    </div>`).join('');
}

function render() {
  const s = state.settings;
  const sections = s.overlaySections || {};
  const inGame = state.gameStatus === 'ingame' && state.data;
  $('ov-waiting').classList.toggle('hidden', Boolean(inGame));
  for (const k of ['benchmarks', 'objectives', 'jungle']) $(`sec-${k}`).classList.toggle('hidden', !inGame || sections[k] === false);
  document.body.classList.toggle('interactive', state.interactive);
  $('ov-edit').classList.toggle('hidden', !state.interactive);
  $('ov-lock').textContent = state.interactive ? '🔓' : '🔒';
  $('ov').style.opacity = s.overlayOpacity || 0.92;
  $('ov-bench').value = s.benchmark || 'AUTO';
  for (const cb of document.querySelectorAll('[data-section]')) cb.checked = sections[cb.dataset.section] !== false;
  if (!inGame) return;

  const data = state.data;
  const me = findMe(data);
  if (!me) return;
  $('ov-clock').textContent = fmtTime(data.gameData.gameTime);
  if (sections.benchmarks !== false) renderBenchmarks(data, me);
  if (sections.objectives !== false) renderObjectives(data, me);
  if (sections.jungle !== false) renderJungle(data, me);
}

// ---------- interactions (overlay déverrouillé) ----------
$('ov-bench').innerHTML = Benchmarks.choices().map((c) => `<option value="${c.value}">${esc(c.label)}</option>`).join('');
$('ov-bench').addEventListener('change', (e) => api.setSettings({ benchmark: e.target.value }));
for (const cb of document.querySelectorAll('[data-section]')) {
  cb.addEventListener('change', () => api.setSettings({
    overlaySections: { ...(state.settings.overlaySections || {}), [cb.dataset.section]: cb.checked },
  }));
}
$('ov-done').addEventListener('click', () => api.setOverlayInteractive(false));
$('ov-reset').addEventListener('click', () => api.resetOverlayPosition());
$('ov-camps').addEventListener('click', (e) => {
  const el = e.target.closest('[data-camp]');
  if (el && state.interactive) api.toggleCamp(el.dataset.camp);
});
document.addEventListener('error', (e) => { if (e.target.tagName === 'IMG') e.target.style.visibility = 'hidden'; }, true);

api.onGameData((d) => { state.data = d; state.gameStatus = 'ingame'; render(); });
api.onGameStatus((s) => { state.gameStatus = s; if (s === 'none') state.data = null; render(); });
api.onSettings((s) => { state.settings = s; render(); });
api.onHistory((h) => { state.history = h; render(); });
api.onClientState((c) => { state.client = c; render(); });
api.onJungleTimers((t) => { state.jungleTimers = t; render(); });
api.onOverlayInteractive((v) => { state.interactive = v; render(); });

(async () => {
  const init = await api.getState();
  Object.assign(state, {
    data: init.gameData, gameStatus: init.gameStatus, settings: init.settings, history: init.history,
    client: init.client, jungleTimers: init.jungleTimers, interactive: init.overlayInteractive,
  });
  render();
  await DDragon.ready;
  render();
})();

