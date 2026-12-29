# Storm Advisor

Mod pour **Against the Storm** (PC). Pendant la partie, il note de **S** (le meilleur) à **E** (le pire) :

- les **piliers** (cornerstones) ;
- les **ordres** (quêtes) ;
- les **plans de bâtiments** ;
- les groupes de **nouveaux venus**.

La lettre se place sous chaque choix, sans couvrir de texte. S'il n'y a pas de place, la note va dans un panneau en haut à gauche. Le meilleur choix a un contour blanc. Le mod affiche seulement : il ne clique jamais et ne change rien à ta partie.

## Installation

1. Installe [r2modman](https://thunderstore.io/package/ebkr/r2modman/) et choisis **Against the Storm**.
2. Dans **Online**, installe **BepInExPack**.
3. **Settings → Import local mod**, puis choisis `StormAdvisor-0.1.0.zip`.
4. Lance le jeu avec **Start modded**.

Sans r2modman : installe BepInEx 5 dans le dossier du jeu, puis copie `StormAdvisor.dll` dans `BepInEx\plugins`.

## Touches

| Touche | Effet |
| --- | --- |
| F7 | Afficher ou masquer les notes |
| F8 | Afficher les raisons de chaque note (panneau en haut à gauche) |
| F10 | Écrire `BepInEx\StormAdvisor-diagnostic.txt` |

Touches, taille des lettres et mode « tout en haut à gauche » : `BepInEx\config\gatooz.stormadvisor.cfg`.

Tu n'es pas d'accord avec une note ? Ajoute une ligne `Nom = S` dans `BepInEx\config\StormAdvisor-notes-perso.txt`. Le fichier est relu pendant la partie.

## Comment les notes sont calculées

- **Piliers** : une note de base (deux tier lists de la communauté, complétées par des notes estimées pour les piliers absents de ces listes), corrigée selon tes espèces, ta production, tes bâtiments, l'année, l'hostilité, l'impatience et ce que tu perdrais.
- **Plans** : besoins de tes espèces, ce que tu produis déjà, ingrédients disponibles, étoiles des recettes, spécialités.
- **Ordres** : valeur des récompenses, et faisabilité avec tes stocks et ta production.
- **Nouveaux venus** : nombre, besoins déjà couverts, métiers utiles, produits apportés.

Ce sont des conseils, pas des statistiques de victoire. Le mod ne voit pas la terre fertile ni les gisements : à toi d'en tenir compte.

## Limites connues

La version 0.1.0 est compilée et son moteur est testé sur une imitation du jeu, mais **elle n'a pas encore tourné dans le vrai jeu**. Le mod lit le jeu par réflexion : si un nom interne diffère, une note manque, sans planter. Dans ce cas, ouvre la fenêtre de choix concernée, appuie sur F10 et envoie le fichier de diagnostic.

## Développement

```
dotnet run --project tests
dotnet build -c Release -p:BepInExCore="<dossier BepInEx\core>"
```

`data/*.tsv` est généré par `tools/gen.py` à partir des énumérations d'[AgainstTheStormAPI](https://github.com/JamesVeug/AgainstTheStormAPI) (jeu 1.9.3R) et des recettes d'[againstthestorm.wiki](https://againstthestorm.wiki). Tier lists : [gameplay.tips](https://gameplay.tips/guides/against-the-storm-cornerstone-tier-list.html), [clashiverse](https://clashiverse.com/against-the-storm-cornerstone-tier-list/).
