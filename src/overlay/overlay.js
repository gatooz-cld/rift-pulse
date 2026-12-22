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
// Valeurs temps réel : CS estimés (voir csEstimator) et or lu 4 fois par seconde
function myValues(data, me) {
  const rt = data.riftPulse || {};
  return {
    cs: rt.cs != null ? rt.cs : me.scores.creepScore,
    gold: itemsGold(me) + Math.floor(data.activePlayer.currentGold || 0),
    kills: me.scores.kills,
    vision: me.scores.wardScore,
  };
}

function diffPill(diff, ratio, fmt, title) {
  if (diff == null || !Number.isFinite(diff)) return '<span class="pill-diff muted">—</span>';
  const cls = ratio >= 1 ? 'good' : ratio >= 0.85 ? 'ok' : 'bad';
  return `<span class="pill-diff ${cls}" title="${esc(title)}">${diff >= 0 ? '+' : '−'}${fmt(Math.abs(diff))}</span>`;
}

function renderBenchmarks(data, me) {
  const minutes = data.gameData.gameTime / 60;
  const { label, rates } = Benchmarks.getRates(state.settings.benchmark || 'AUTO', benchContext(me));
  $('ov-bench-label').textContent = label;
  const values = myValues(data, me);
  const rows = Benchmarks.compare(values, rates, minutes);
  const game = Benchmarks.gameComparison(data.allPlayers, me, itemsGold);
  const rt = data.riftPulse || {};

  const head = `<div class="bench-row bench-head"><span></span><span>Toi</span><span title="Moyenne du rang choisi (${esc(label)}) au même moment">Rang</span><span title="Moyenne des autres joueurs de ta partie">Partie</span></div>`;
  $('ov-bench-rows').innerHTML = head + rows.map((r) => {
    const isGold = r.key === 'gold';
    const fmt = (v) => (isGold ? fmtGold(v) : r.key === 'kills' ? (Math.round(v * 10) / 10).toString() : String(Math.round(v)));
    // Partie : l'or des autres n'est connu qu'en objets -> on compare objets contre objets
    const mine = isGold ? itemsGold(me) : r.value;
    const avg = game && game.avg[r.key];
    const gDiff = avg != null ? mine - avg : null;
    const gRatio = avg ? mine / avg : 1;
    let sub = '';
    if (r.key === 'cs') sub = ` <small>${r.perMin.toFixed(1)}/min${rt.csEstimated ? ' ~' : ''}</small>`;
    const cls = r.ratio >= 1 ? 'good' : r.ratio >= 0.85 ? 'ok' : 'bad';
    return `<div class="bench-row">
      <span class="bench-label">${r.short}</span>
      <div class="bench-mid">
        <b>${isGold ? fmtGold(r.value) : Math.round(r.value)}</b>${sub}
        <div class="bench-bar"><i class="bg-${cls}" style="width:${Math.min(r.ratio / 1.5, 1) * 100}%"></i></div>
      </div>
      ${diffPill(r.diff, r.ratio, fmt, `Moyenne ${label} : ${fmt(r.expected)}`)}
      ${diffPill(gDiff, gRatio, fmt, avg != null ? `Moyenne de la partie : ${fmt(avg)}` : '')}
    </div>`;
  }).join('');

  // Adversaire direct
  const opp = game && game.opponent;
  if (opp) {
    const d = (k) => game.me[k] - game.opp[k];
    const part = (k, lbl, f = (v) => String(Math.round(v))) => {
      const v = k === 'cs' ? values.cs - game.opp.cs : d(k);
      return `<span class="${v >= 0 ? 'good' : 'bad'}">${lbl} ${v >= 0 ? '+' : '−'}${f(Math.abs(v))}</span>`;
    };
    $('ov-opponent').innerHTML = `vs <b>${esc(opp.championName)}</b> : ${part('cs', 'CS')} · ${part('gold', 'Or', fmtGold)} · ${part('kills', 'K')}`;
  } else $('ov-opponent').innerHTML = '';
}

function renderObjectives(data, me) {
  const list = Objectives.computeObjectives(data, me.team, Objectives.effectiveRules(state.settings));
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

// Raccourcis (modifiables dans les Réglages)
const prettyKey = (k) => String(k || '').replace('CommandOrControl', 'Ctrl').replace('Shift', 'Maj');
const campMod = () => (state.hotkeys && state.hotkeys.campModifier) || 'CommandOrControl+Shift';
function renderHotkeyHints() {
  $('ov-camp-hint').textContent = `${prettyKey(campMod())}+1…6 : camp tué → timer`;
  if (state.hotkeys) $('ov-lock').title = `${prettyKey(state.hotkeys.unlockOverlay)} pour déverrouiller`;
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
    <div class="camp ${c.kind} ${c.side}${c.running ? ' running' : ''}" data-camp="${c.id}" title="${esc(c.label)} (${esc(prettyKey(campMod()))}+${c.hotkey})">
      <div class="c-name">${c.short}</div>
      <div class="c-time">${c.running ? fmtTime(c.remaining) : '✓'}</div>
    </div>`).join('');
}

function render() {
  renderHotkeyHints();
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
api.onGameTick((t) => {
  if (!state.data) return;
  state.data = {
    ...state.data,
    activePlayer: { ...state.data.activePlayer, currentGold: t.gold },
    gameData: { ...state.data.gameData, gameTime: t.gameTime != null ? t.gameTime : state.data.gameData.gameTime },
    riftPulse: { cs: t.cs, csOfficial: t.csOfficial, csEstimated: t.csEstimated },
  };
  render();
});
api.onGameStatus((s) => { state.gameStatus = s; if (s === 'none') state.data = null; render(); });
api.onSettings((s) => { state.settings = s; render(); });
api.onHistory((h) => { state.history = h; render(); });
api.onClientState((c) => { state.client = c; render(); });
api.onJungleTimers((t) => { state.jungleTimers = t; render(); });
api.onHotkeys((h) => { state.hotkeys = h; renderHotkeyHints(); render(); });
api.onOverlayInteractive((v) => { state.interactive = v; render(); });

// ---------- Rappels (quelques secondes, au plus 3 à la fois) ----------
const shownReminders = [];
function renderReminders() {
  const now = Date.now();
  for (let i = shownReminders.length - 1; i >= 0; i--) if (shownReminders[i].until <= now) shownReminders.splice(i, 1);
  const off = (state.settings.overlaySections || {}).reminders === false || state.gameStatus !== 'ingame';
  $('ov-reminders').innerHTML = off ? '' : shownReminders.map((r) => `<div class="ov-rem ${r.kind}">${esc(r.text)}</div>`).join('');
}
api.onReminder((r) => {
  if (shownReminders.some((x) => x.id === r.id)) return;
  shownReminders.push({ ...r, until: Date.now() + (r.ttl || 10) * 1000 });
  while (shownReminders.length > 3) shownReminders.shift();
  renderReminders();
});
setInterval(renderReminders, 1000);

(async () => {
  const init = await api.getState();
  Object.assign(state, {
    data: init.gameData, gameStatus: init.gameStatus, settings: init.settings, history: init.history,
    client: init.client, jungleTimers: init.jungleTimers, interactive: init.overlayInteractive, hotkeys: init.hotkeys,
  });
  render();
  await DDragon.ready;
  render();
})();

