# Équivalences de peinture

Appli autonome, indépendante de Rift Pulse. On tape le nom ou la référence d'un pot (Citadel, Vallejo, Army Painter, AK, Tamiya…) et elle affiche les teintes les plus proches dans les autres marques.

Ouvrir `index.html` dans un navigateur suffit : rien à installer, et ça marche hors ligne.

- `appli.html` : la même appli en un seul fichier, à télécharger ou envoyer ; à refaire avec `python3 autonome.py` après chaque changement
- `paints.js` : catalogue, généré par `build.py`
- `references.json` : références Vallejo et Tamiya, saisies à la main et recoupées en partie seulement ; à corriger ici en cas d'erreur
- `app.js` : recherche et calcul de l'écart de couleur (CIEDE2000)

Régénérer le catalogue depuis les paquets npm `miniature-paints` 0.2.2 et `minipainter` 0.10.0 décompressés :

    python3 -I build.py <miniature-paints>/data <minipainter>/data

Les deux paquets sont sous licence MIT, voir `LICENCES-DONNEES.txt`.
