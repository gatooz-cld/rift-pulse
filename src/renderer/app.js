/* global DDragon */
const api = window.riftPulse;
const $ = (id) => document.getElementById(id);

const PHASES = {
  None: 'Dans le client', Lobby: 'Dans un salon', Matchmaking: 'Recherche de partie…',
  ReadyCheck: 'Partie trouvée !', ChampSelect: 'Sélection des champions', GameStart: 'Lancement de la partie',
  InProgress: 'En partie', Reconnect: 'Reconnexion requise', WaitingForStats: 'Attente des stats',
  PreEndOfGame: 'Fin de partie', EndOfGame: 'Fin de partie',
};
const TIERS = {
  IRON: 'Fer', BRONZE: 'Bronze', SILVER: 'Argent', GOLD: 'Or', PLATINUM: 'Platine', EMERALD: 'Émeraude',
  DIAMOND: 'Diamant', MASTER: 'Maître', GRANDMASTER: 'Grand Maître', CHALLENGER: 'Challenger',
};
const POSITIONS = { TOP: 'Top', JUNGLE: 'Jungle', MIDDLE: 'Mid', BOTTOM: 'ADC', UTILITY: 'Support' };
const DRAGONS = { Fire: 'Infernal', Water: 'Océan', Earth: 'Montagne', Air: 'Nuages', Hextech: 'Hextech', Chemtech: 'Chimtech', Elder: 'Ancestral' };

const state = { client: { connected: false }, gameStatus: 'none', data: null, csHistory: [], alwaysOnTop: false };

// ---------- utilitaires ----------
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtTime = (t) => { t = Math.max(0, Math.floor(t || 0)); return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`; };
const fmtGold = (g) => (g >= 1000 ? `${(g / 1000).toFixed(1)}k` : String(Math.round(g)));
const playerName = (p) => (p && (p.riotIdGameName || (p.riotId || '').split('#')[0] || p.summonerName)) || '?';
const imgTag = (src, cls, alt) => src ? `<img class="${cls}" src="${esc(src)}" alt="${esc(alt)}">` : `<span class="${cls} ph"></span>`;

function show(viewId) {
  for (const v of document.querySelectorAll('.view')) v.classList.toggle('hidden', v.id !== viewId);
}

function setPill(el, on, text) {
  el.textContent = text;
  el.classList.toggle('on', on);
  el.classList.toggle('off', !on);
}

// ---------- rendu global ----------
function render() {
  const { client, gameStatus } = state;
  setPill($('pill-client'), client.connected, client.connected ? 'Client : connecté' : 'Client : non détecté');
  setPill($('pill-game'), gameStatus === 'ingame', gameStatus === 'ingame' ? 'En partie' : gameStatus === 'loading' ? 'Chargement…' : 'Aucune partie');
  $('game-clock').classList.toggle('hidden', gameStatus !== 'ingame');

  if (gameStatus === 'ingame' && state.data) { show('view-game'); renderGame(state.data); }
  else if (gameStatus === 'loading') show('view-loading');
  else if (client.connected) { show('view-lobby'); renderLobby(client); }
  else show('view-waiting');
}

function rankHtml(label, q) {
  if (!q || !q.tier || q.tier === 'NONE' || q.tier === '') return `<div class="muted small">${label}</div><div class="rank-tier">Non classé</div>`;
  const total = (q.wins || 0) + (q.losses || 0);
  const wr = total ? Math.round((q.wins / total) * 100) : 0;
  const div = ['MASTER', 'GRANDMASTER', 'CHALLENGER'].includes(q.tier) ? '' : ` ${q.division}`;
  return `<div class="muted small">${label}</div>
    <div class="rank-tier tier-${esc(q.tier.toLowerCase())}">${esc(TIERS[q.tier] || q.tier)}${esc(div)} · ${q.leaguePoints} LP</div>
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
}

// ---------- rendu en partie ----------
function findMe(data) {
  const ap = data.activePlayer || {};
  const id = ap.riotId || ap.summonerName;
  return data.allPlayers.find((p) => (p.riotId && p.riotId === id) || p.summonerName === id || playerName(p) === (ap.riotIdGameName || id))
    || data.allPlayers[0];
}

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

function renderGame(data) {
  const time = data.gameData.gameTime || 0;
  const minutes = Math.max(time / 60, 1 / 60);
  $('game-clock').textContent = fmtTime(time);
  $('game-mode').textContent = `${data.gameData.gameMode || ''} · ${fmtTime(time)}`;

  const me = findMe(data);
  const ap = data.activePlayer;
  const sc = me.scores || {};
  const myTeam = me.team;
  const teamKills = data.allPlayers.filter((p) => p.team === myTeam).reduce((s, p) => s + (p.scores.kills || 0), 0);

  // Identité
  $('me-champ').src = DDragon.championIcon(me);
  $('me-champ-name').textContent = me.championName;
  $('me-name').textContent = `${playerName(me)}${me.position ? ' · ' + (POSITIONS[me.position] || me.position) : ''}`;
  $('me-level').textContent = ap.level ?? me.level;
  $('me-dead').classList.toggle('hidden', !me.isDead);
  $('me-respawn').textContent = Math.ceil(me.respawnTimer || 0);

  // Barres
  const cs = ap.championStats || {};
  const hpPct = cs.maxHealth ? (cs.currentHealth / cs.maxHealth) * 100 : 0;
  $('bar-hp').style.width = `${hpPct}%`;
  $('bar-hp-txt').textContent = `${Math.round(cs.currentHealth || 0)} / ${Math.round(cs.maxHealth || 0)}`;
  const hasRes = cs.resourceMax > 0;
  $('bar-res').style.width = hasRes ? `${(cs.resourceValue / cs.resourceMax) * 100}%` : '0%';
  $('bar-res-txt').textContent = hasRes ? `${Math.round(cs.resourceValue)} / ${Math.round(cs.resourceMax)}` : (cs.resourceType || '');
  $('bar-res').parentElement.dataset.type = (cs.resourceType || '').toLowerCase();

  // KPIs
  const ratio = (sc.kills + sc.assists) / Math.max(1, sc.deaths);
  $('k-kda').textContent = `${sc.kills}/${sc.deaths}/${sc.assists}`;
  $('k-ratio').textContent = `${sc.deaths === 0 && sc.kills + sc.assists > 0 ? 'Parfait' : ratio.toFixed(2)} KDA`;
  $('k-cs').textContent = sc.creepScore;
  const csMin = sc.creepScore / minutes;
  $('k-csmin').textContent = `${csMin.toFixed(1)} /min`;
  $('k-csmin').className = `kpi-sub ${csMin >= 8 ? 'good' : csMin >= 6 ? 'ok' : 'bad'}`;
  $('k-gold').textContent = Math.floor(ap.currentGold || 0);
  $('k-itemgold').textContent = `${fmtGold(itemsGold(me))} en objets`;
  $('k-kp').textContent = `${teamKills ? Math.round(((sc.kills + sc.assists) / teamKills) * 100) : 0}%`;
  $('k-vision').textContent = `Vision ${Math.round(sc.wardScore || 0)}`;

  $('me-items').innerHTML = itemsHtml(me, 'lg');

  const stats = [
    ['Dégâts d\'attaque', cs.attackDamage], ['Puissance', cs.abilityPower], ['Armure', cs.armor],
    ['Résist. magique', cs.magicResist], ['Vit. d\'attaque', cs.attackSpeed, 2], ['Vit. déplacement', cs.moveSpeed],
    ['Hâte', cs.abilityHaste], ['Crit.', cs.critChance != null ? cs.critChance * 100 : null, 0, '%'],
    ['Vol de vie', cs.lifeSteal != null ? cs.lifeSteal * 100 : null, 0, '%'],
  ];
  $('me-stats').innerHTML = stats
    .filter(([, v]) => v != null)
    .map(([k, v, d = 0, u = '']) => `<div class="stat"><span>${k}</span><b>${Number(v).toFixed(d)}${u}</b></div>`)
    .join('');

  // Historique CS (un point toutes les ~15 s de jeu)
  const last = state.csHistory[state.csHistory.length - 1];
  if (!last || time < last.t) state.csHistory = [];
  if (!last || time - last.t >= 15 || time < last.t) state.csHistory.push({ t: time, cs: sc.creepScore });
  renderCsChart(time);

  renderTeams(data, me);
  renderEvents(data);
}

function renderCsChart(now) {
  const pts = state.csHistory;
  const svg = $('cs-chart');
  if (pts.length < 2) { svg.innerHTML = ''; return; }
  const maxT = Math.max(now, 60);
  const maxCs = Math.max(8 * maxT / 60, ...pts.map((p) => p.cs), 10);
  const x = (t) => (t / maxT) * 300;
  const y = (c) => 78 - (c / maxCs) * 74;
  const line = pts.map((p, i) => `${i ? 'L' : 'M'}${x(p.t).toFixed(1)},${y(p.cs).toFixed(1)}`).join(' ');
  const area = `${line} L${x(pts[pts.length - 1].t).toFixed(1)},78 L${x(pts[0].t).toFixed(1)},78 Z`;
  svg.innerHTML = `
    <line x1="0" y1="78" x2="${x(maxT)}" y2="${y(8 * maxT / 60)}" class="chart-target"/>
    <path d="${area}" class="chart-area"/>
    <path d="${line}" class="chart-line"/>`;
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
  const diff = gb - gr;
  const pct = gb + gr ? (gb / (gb + gr)) * 100 : 50;
  $('gold-diff-fill').style.width = `${pct}%`;
  const myDiff = me.team === 'ORDER' ? diff : -diff;
  $('gold-diff-txt').innerHTML = `Écart d'or (objets) : <b class="${myDiff >= 0 ? 'good' : 'bad'}">${myDiff >= 0 ? '+' : ''}${fmtGold(myDiff)}</b> pour ton équipe`;

  const row = (p) => {
    const s = p.scores;
    return `<tr class="${p === me ? 'me' : ''}${p.isDead ? ' dead' : ''}">
      <td class="champ-cell">
        <span class="mini-portrait">${imgTag(DDragon.championIcon(p), '', p.championName)}<i>${p.level}</i></span>
        <span class="pname"><b>${esc(playerName(p))}</b><small>${esc(p.championName)}${p.isDead ? ` · ☠ ${Math.ceil(p.respawnTimer)}s` : ''}</small></span>
      </td>
      <td class="kda">${s.kills}/${s.deaths}/${s.assists}</td>
      <td class="cs">${s.creepScore}</td>
      <td class="items-cell">${itemsHtml(p)}</td>
    </tr>`;
  };
  const head = (label, cls) => `<thead><tr><th class="${cls}">${label}</th><th>KDA</th><th>CS</th><th>Objets</th></tr></thead>`;
  $('team-blue').innerHTML = head('Équipe bleue', 'blue') + `<tbody>${teams.ORDER.map(row).join('')}</tbody>`;
  $('team-red').innerHTML = head('Équipe rouge', 'red') + `<tbody>${teams.CHAOS.map(row).join('')}</tbody>`;
}

function describeEvent(e, teamOf) {
  const who = (n) => `<b class="${teamOf(n)}">${esc(n)}</b>`;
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
    case 'DragonKill': return `🐉 Dragon ${DRAGONS[e.DragonType] || e.DragonType || ''} pour ${who(e.KillerName)}${e.Stolen === 'True' ? ' (VOLÉ !)' : ''}`;
    case 'HeraldKill': return `👁️ Héraut pour ${who(e.KillerName)}`;
    case 'HordeKill': return `🪲 Larve du néant pour ${who(e.KillerName)}`;
    case 'BaronKill': return `👑 Baron Nashor pour ${who(e.KillerName)}${e.Stolen === 'True' ? ' (VOLÉ !)' : ''}`;
    case 'AtakhanKill': return `🌑 Atakhan pour ${who(e.KillerName)}`;
    case 'GameEnd': return e.Result === 'Win' ? '🏆 VICTOIRE' : '❌ Défaite';
    default: return null;
  }
}

function renderEvents(data) {
  const byName = {};
  for (const p of data.allPlayers) {
    const cls = p.team === 'ORDER' ? 'blue' : 'red';
    for (const n of [p.riotIdGameName, p.summonerName, p.riotId, p.championName]) if (n) byName[n] = cls;
  }
  const teamOf = (n) => byName[n] || '';
  const events = ((data.events && data.events.Events) || []).slice(-40).reverse();
  $('events').innerHTML = events
    .map((e) => { const txt = describeEvent(e, teamOf); return txt ? `<li><span class="ev-time">${fmtTime(e.EventTime)}</span>${txt}</li>` : ''; })
    .join('') || '<li class="muted">Aucun événement pour l\'instant</li>';
}

// ---------- branchements ----------
// Image manquante (Data Dragon hors ligne, nouveau champion...) => on la masque
document.addEventListener('error', (e) => { if (e.target.tagName === 'IMG') e.target.style.visibility = 'hidden'; }, true);
document.addEventListener('load', (e) => { if (e.target.tagName === 'IMG') e.target.style.visibility = 'visible'; }, true);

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

(async () => {
  const init = await api.getState();
  Object.assign(state, { client: init.client, gameStatus: init.gameStatus, data: init.gameData, alwaysOnTop: init.alwaysOnTop });
  $('btn-pin').classList.toggle('active', state.alwaysOnTop);
  if (init.mock) $('footer').textContent += ' · MODE DÉMO (serveur simulé)';
  render();
  await DDragon.ready;
  render(); // ré-affiche avec les images et le prix des objets
})();
