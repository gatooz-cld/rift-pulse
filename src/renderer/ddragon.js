// Accès à Data Dragon (images et infos statiques des champions/objets)
window.DDragon = (() => {
  const BASE = 'https://ddragon.leagueoflegends.com';
  let version = null;
  let items = {};
  const ready = (async () => {
    try {
      const versions = await (await fetch(`${BASE}/api/versions.json`)).json();
      version = versions[0];
      const data = await (await fetch(`${BASE}/cdn/${version}/data/fr_FR/item.json`)).json();
      items = data.data || {};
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
    championIcon: (player) => version ? `${BASE}/cdn/${version}/img/champion/${championKey(player)}.png` : '',
    itemIcon: (id) => version ? `${BASE}/cdn/${version}/img/item/${id}.png` : '',
    profileIcon: (id) => version ? `${BASE}/cdn/${version}/img/profileicon/${id}.png` : '',
    itemGold: (id) => (items[id] && items[id].gold && items[id].gold.total) || 0,
    itemName: (id, fallback) => (items[id] && items[id].name) || fallback || '',
  };
})();
