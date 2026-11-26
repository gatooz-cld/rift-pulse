// Petites fonctions partagées par la fenêtre principale et l'overlay.
(function (root, factory) {
  const m = factory();
  if (typeof module === 'object' && module.exports) module.exports = m;
  else root.Common = m;
})(typeof self !== 'undefined' ? self : this, () => {
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmtTime = (t) => {
    t = Math.max(0, Math.floor(t || 0));
    return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
  };
  const fmtGold = (g) => (Math.abs(g) >= 1000 ? `${(g / 1000).toFixed(1)}k` : String(Math.round(g)));
  const playerName = (p) => (p && (p.riotIdGameName || (p.riotId || '').split('#')[0] || p.summonerName)) || '?';

  function findMe(data) {
    const ap = (data && data.activePlayer) || {};
    const id = ap.riotId || ap.summonerName;
    const players = (data && data.allPlayers) || [];
    return players.find((p) => (p.riotId && p.riotId === id) || p.summonerName === id
      || playerName(p) === (ap.riotIdGameName || id)) || players[0];
  }

  // Clé de jointure avec les infos de rang envoyées par le process principal
  const riotKey = (p) => String((p && (p.riotId || p.summonerName)) || '').toLowerCase();

  const POSITIONS = { TOP: 'Top', JUNGLE: 'Jungle', MIDDLE: 'Mid', BOTTOM: 'ADC', UTILITY: 'Support' };
  const QUEUES = {
    400: 'Normale (draft)', 420: 'Classée Solo/Duo', 430: 'Normale (aveugle)', 440: 'Classée Flex',
    450: 'ARAM', 480: 'Partie rapide', 490: 'Partie rapide', 700: 'Clash', 900: 'URF', 1020: 'Un pour tous',
    1700: 'Arena', 1900: 'URF', 830: 'Coop vs IA', 840: 'Coop vs IA', 850: 'Coop vs IA', 870: 'Coop vs IA', 880: 'Coop vs IA', 890: 'Coop vs IA',
  };

  // Catégories de l'historique (ids de file Riot)
  const QUEUE_GROUPS = [
    { key: 'all', label: 'Toutes les parties', test: () => true },
    { key: 'ranked', label: 'Classées', sub: 'Solo/Duo + Flex', test: (q) => q === 420 || q === 440 },
    { key: 'solo', label: 'Classée Solo/Duo', rankQueue: 'solo', test: (q) => q === 420 },
    { key: 'flex', label: 'Classée Flex', rankQueue: 'flex', test: (q) => q === 440 },
    { key: 'draft', label: 'Normale Draft', test: (q) => q === 400 },
    { key: 'other', label: 'Autres modes', sub: 'ARAM, rapide, aveugle…', test: (q) => ![420, 440, 400].includes(q) },
  ];
  const groupGames = (games, key) => {
    const g = QUEUE_GROUPS.find((x) => x.key === key) || QUEUE_GROUPS[0];
    return (games || []).filter((x) => g.test(x.queueId));
  };

  return { esc, fmtTime, fmtGold, playerName, findMe, riotKey, POSITIONS, QUEUES, QUEUE_GROUPS, groupGames };
});
