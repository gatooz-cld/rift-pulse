// Accès à Data Dragon (images et infos statiques des champions/objets)
window.DDragon = (() => {
  const BASE = 'https://ddragon.leagueoflegends.com';
  let version = null;
  let items = {};
  let champsById = {}; // "103" -> { id: "Ahri", name: "Ahri" }
  const champsByName = {}; // "Ahri" -> "103"
  const ready = (async () => {
    try {
      const versions = await (await fetch(`${BASE}/api/versions.json`)).json();
      version = versions[0];
      const [itemData, champData] = await Promise.all([
        fetch(`${BASE}/cdn/${version}/data/fr_FR/item.json`).then((r) => r.json()),
        fetch(`${BASE}/cdn/${version}/data/fr_FR/champion.json`).then((r) => r.json()),
      ]);
      items = itemData.data || {};
      champsById = {};
      for (const c of Object.values(champData.data || {})) {
        champsById[c.key] = { id: c.id, name: c.name };
        champsByName[c.id] = c.key;
        champsByName[c.name] = c.key;
      }
    } catch (e) {
      console.warn('Data Dragon indisponible, affichage sans images', e);
    }
  })();

  // "game_character_displayname_MonkeyKing" -> "MonkeyKing"
  function championKey(player) {
    const raw = player && player.rawChampionName;
    if (raw && raw.includes('displayname_')) return raw.split('displayname_')[1];
    return (player && player.championName || '').replace(/[^A-Za-z]/g, '');
  }

  return {
    ready,
    get version() { return version; },
    championKey,
    championIcon: (player) => version ? `${BASE}/cdn/${version}/img/champion/${championKey(player)}.png` : '',
    championIconById: (id) => (version && champsById[id] ? `${BASE}/cdn/${version}/img/champion/${champsById[id].id}.png` : ''),
    championName: (id) => (champsById[id] ? champsById[id].name : (id ? `#${id}` : '')),
    // Id numérique d'un joueur de l'API du jeu (pour la jointure avec le client)
    championNumericId: (player) => champsByName[championKey(player)] || champsByName[player && player.championName] || null,
    itemIcon: (id) => version && id ? `${BASE}/cdn/${version}/img/item/${id}.png` : '',
    profileIcon: (id) => version ? `${BASE}/cdn/${version}/img/profileicon/${id}.png` : '',
    itemGold: (id) => (items[id] && items[id].gold && items[id].gold.total) || 0,
    itemName: (id, fallback) => (items[id] && items[id].name) || fallback || '',
  };
})();
