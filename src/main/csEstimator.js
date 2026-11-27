// CS en temps réel.
// L'API du jeu (allPlayers[].scores.creepScore) n'avance que par paliers de 10.
// L'or du joueur (activePlayer.currentGold), lui, est à jour en continu : on
// lit l'or plusieurs fois par seconde et chaque gain qui ressemble à l'or d'un
// sbire compte pour 1 CS. Le résultat est recalé sur le chiffre officiel à
// chaque palier, donc l'erreur reste comprise entre 0 et 9.

const PASSIVE_GOLD_PER_SEC = 2.04; // revenu passif (20,4 or / 10 s)

// Nombre de sbires probable pour un gain d'or (hors revenu passif)
function minionsForGold(net) {
  if (net < 12) return 0; // revenu passif, quête d'objet de support…
  if (net <= 27) return 1; // sbire de mêlée (≈21) ou caster (≈14)
  if (net <= 52) return 2; // deux sbires (ou un super-sbire)
  if (net <= 100) return 1; // sbire canon (60 → 90)
  return 0; // kill, assistance, plaque de tour, vente d'objet…
}

class CsEstimator {
  constructor() { this.reset(); }

  reset() {
    this.official = 0;
    this.extra = 0;
    this.lastGold = null;
    this.lastTime = null;
  }

  // Valeur officielle (paliers de 10) reçue avec allgamedata
  onOfficial(cs) {
    if (cs == null) return;
    if (cs !== this.official) {
      // Nouveau palier : on repart du chiffre exact
      this.official = cs;
      this.extra = 0;
    }
  }

  // Or courant du joueur, gameTime en secondes
  onGold(gold, gameTime) {
    if (gold == null || gameTime == null) return;
    const prevGold = this.lastGold;
    const prevTime = this.lastTime;
    this.lastGold = gold;
    this.lastTime = gameTime;
    if (prevGold == null) return;
    const dt = gameTime - prevTime;
    const delta = gold - prevGold;
    if (delta <= 0 || dt < 0 || dt > 3) return; // achat, pause, saut de temps
    const n = minionsForGold(delta - PASSIVE_GOLD_PER_SEC * dt);
    if (n) this.extra = Math.min(9, this.extra + n);
  }

  get value() { return this.official + this.extra; }
  get estimated() { return this.extra > 0; }
}

module.exports = { CsEstimator, minionsForGold };
