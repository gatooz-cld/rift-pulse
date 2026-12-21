// Affichage stable : l'app redessine souvent des morceaux de page (plusieurs
// fois par seconde en partie, toutes les 2 s en sélection, pendant l'analyse
// des parties…). Sans précaution, un menu ouvert se referme, une saisie est
// effacée et une section dépliée se replie.
//
// Ce fichier (chargé avant le code des fenêtres) rend TOUTES les mises à jour
// sûres, sans toucher au reste du code :
//  1. contenu identique -> rien n'est touché (le menu ouvert reste ouvert) ;
//  2. un menu ou un champ en cours d'utilisation dans la zone -> la mise à jour
//     attend que tu aies fini (fermeture du menu, sortie du champ) ;
//  3. les sections dépliables (<details>) gardent l'état que tu leur as donné ;
//  4. un menu déroulant n'est pas « re-choisi » s'il a déjà la bonne valeur.
(function () {
  const desc = Object.getOwnPropertyDescriptor(Element.prototype, 'innerHTML');
  const last = new WeakMap(); // élément -> { html écrit, rendu obtenu }
  const pending = new Map(); // élément -> HTML en attente

  const busyInside = (el) => {
    const a = document.activeElement;
    return Boolean(a && a !== document.body && el.contains(a) && /^(SELECT|INPUT|TEXTAREA)$/.test(a.tagName) && a.type !== 'checkbox' && a.type !== 'range');
  };

  const key = (summary) => summary.textContent.replace(/\(\d+\)/, '').trim();
  function write(el, html) {
    // Sections dépliables : on note leur état (ouvert OU fermé par toi) pour le garder
    const state = new Map(Array.from(el.querySelectorAll('details > summary')).map((s) => [key(s), s.parentElement.open]));
    desc.set.call(el, html);
    if (state.size) {
      for (const s of el.querySelectorAll('details > summary')) {
        const k = key(s);
        if (state.has(k)) s.parentElement.open = state.get(k);
      }
    }
    last.set(el, { html, rendered: desc.get.call(el) });
  }

  Object.defineProperty(Element.prototype, 'innerHTML', {
    configurable: true,
    enumerable: desc.enumerable,
    get() { return desc.get.call(this); },
    set(value) {
      const html = String(value);
      // Même contenu ET zone pas modifiée autrement depuis (bouton désactivé, texte changé…) : on ne touche à rien
      const prev = last.get(this);
      if (prev && prev.html === html && desc.get.call(this) === prev.rendered) { pending.delete(this); return; }
      if (this.isConnected && busyInside(this)) { pending.set(this, html); return; }
      pending.delete(this);
      write(this, html);
    },
  });

  function flush() {
    for (const [el, html] of Array.from(pending)) {
      if (!el.isConnected) { pending.delete(el); continue; }
      if (busyInside(el)) continue;
      pending.delete(el);
      const prev = last.get(el);
      if (!prev || prev.html !== html || desc.get.call(el) !== prev.rendered) write(el, html);
    }
  }
  // Fin d'utilisation d'un menu ou d'un champ : on applique ce qui attendait
  document.addEventListener('focusout', () => setTimeout(flush, 0), true);
  document.addEventListener('change', (e) => {
    // Après un choix dans un menu, le menu est refermé : on le libère
    if (e.target && e.target.tagName === 'SELECT') setTimeout(() => { if (document.activeElement === e.target) e.target.blur(); flush(); }, 0);
  }, true);

  // Menus déroulants : ne pas réaffecter la même valeur (évite de perturber un menu ouvert)
  const selDesc = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value');
  Object.defineProperty(HTMLSelectElement.prototype, 'value', {
    configurable: true,
    enumerable: selDesc.enumerable,
    get() { return selDesc.get.call(this); },
    set(v) {
      if (selDesc.get.call(this) === String(v)) return;
      if (document.activeElement === this) return; // l'utilisateur est dessus : on ne force pas
      selDesc.set.call(this, v);
    },
  });

  window.StableDom = { flush, pendingCount: () => pending.size };
}());
