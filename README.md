# Rift Pulse

Tracker League of Legends pour Windows. Il reste discret dans la zone de notification. Quand le client League se lance, il s'affiche tout seul. Pendant la partie, il montre tes stats en direct, avec un overlay transparent par-dessus le jeu.

Aucune clé API Riot n'est nécessaire : tout est lu en local sur ton PC, via l'API du client League et la Live Client Data API du jeu.

## Fonctionnalités

### Client
- Détection automatique du client : la fenêtre s'ouvre quand League démarre.
- Profil, rang Solo/Duo et Flex (LP, % de victoires) et forme récente (10 dernières parties).
- **Sélection des champions** : rang et % de victoires de tes alliés, picks et intentions de pick des deux équipes.

### En partie (onglet Live)
- KDA, CS et CS/min, or, participation aux kills, vision, PV et ressource, objets, stats du champion, courbe des CS.
- **Comparaison au niveau choisi** : tes CS, ton or, tes kills et ta vision comparés à la moyenne d'un rang au même moment de la partie.
- **Infos sur les 10 joueurs** : rang Solo/Duo et % de victoires de chacun (adversaires compris), KDA, CS, objets.
- **Timers des objectifs** : dragon (avec le compte par équipe, l'âme et le dragon ancestral), larves, Héraut, Atakhan, Baron (et durée restante du buff).
- **Suivi jungle** : les deux junglers face à face (niveau, CS, CS/min, KDA), plus les timers des buffs et des carapateurs.
- Fil des événements en français.

### Analyse par Claude
- Choisis une partie (bouton **🤖 Analyser** dans l'historique) ou tes **tendances** sur les 20 dernières parties d'une catégorie (Solo/Duo, Flex, Draft…).
- Rift Pulse prépare **un fichier Markdown autonome** dans `Documents\Rift Pulse\Analyses` : instructions de coaching pour Claude, résumé lisible (chronologie et écarts avec ton adversaire direct à 5/10/15/20 min, tes morts avec l'heure, le nombre d'ennemis et le côté de la carte, objectifs, équipes) et toutes les données en JSON.
- Envoie-le sur **[claude.ai](https://claude.ai)** avec ton compte : glisse le fichier dans la conversation, ou clique **Copier tout le texte** puis colle-le. Claude répond avec : *En bref*, *Ce qui est bon*, *Ce qui me coûte des parties*, *Mes 3 objectifs*, et tu peux lui poser tes questions.
- Aucune clé API ni frais supplémentaires : rien n'est envoyé automatiquement, c'est toi qui choisis ce que tu partages.

### Overlay en jeu
- Petite fenêtre transparente au-dessus du jeu ; les clics la traversent, elle ne gêne pas.
- Comparaison **en temps réel** de tes CS, or, kills et vision avec **la moyenne du rang choisi** et **la moyenne des autres joueurs de ta partie**, plus l'écart avec **ton adversaire direct**.
- **CS en temps réel** : le jeu ne publie les CS que par paliers de 10. Rift Pulse lit ton or 4 fois par seconde et compte chaque gain qui correspond à un sbire. Le compteur se recale sur le chiffre officiel à chaque palier (écart maximum : 9 CS, en pratique 0 à 1). Le « ~ » à côté des CS/min signale une valeur estimée.
- Timers des objectifs et suivi jungle.
- **Niveau de comparaison au choix** : mon rang, ma moyenne (20 dernières parties), ou n'importe quel rang de Fer à Challenger.
- Sections à afficher et opacité réglables.

### Historique
- 50 dernières parties, **classées par type de file** (toutes, classées, Solo/Duo, Flex, Normale Draft, autres modes) avec le bilan de chaque catégorie. Pour chaque partie : résultat, file, champion, KDA, CS/min, or, vision, objets.
- Résumé (victoires, KDA, CS/min, or/min, vision/min) et champions les plus joués.

## Raccourcis clavier

| Raccourci | Action |
|---|---|
| `Ctrl + Maj + H` | Afficher / masquer l'overlay |
| `Ctrl + Maj + L` | Déverrouiller l'overlay (le déplacer, changer le niveau, cliquer les camps) |
| `Ctrl + Maj + 1` / `2` | Buff bleu / rouge **ennemi** tué → lance le timer (5:00) |
| `Ctrl + Maj + 3` / `4` | Buff bleu / rouge **allié** tué |
| `Ctrl + Maj + 5` / `6` | Carapateur haut / bas tué (2:30) |

Appuyer une 2e fois sur un raccourci de camp annule son timer.

> ℹ️ Windows n'affiche rien par-dessus un jeu en **Plein écran**. Rift Pulse règle donc automatiquement League en **Fenêtré sans bordure** (via le client, effectif à la partie suivante). Option désactivable dans **Réglages → Overlay en jeu**, qui restaure alors ton ancien mode. Pour une partie déjà en cours : `Échap` → **Vidéo** → **Mode de fenêtre** → **Sans bordure**.

## Installation (recommandé)

1. Va dans les [Releases](https://github.com/gatooz-cld/rift-pulse/releases) et télécharge **Rift-Pulse-Setup-x.y.z.exe**.
2. Double-clique dessus et suis l'installation. Si Windows affiche « Windows a protégé votre ordinateur », clique **Informations complémentaires**, puis **Exécuter quand même** : l'app n'est pas signée numériquement.
3. C'est tout : une icône **Rift Pulse** apparaît sur le Bureau et dans le menu Démarrer, et l'app se lance **toute seule au démarrage de Windows**. Elle attend dans la zone de notification et s'ouvre dès que tu lances League of Legends.

Le démarrage automatique se désactive dans **Réglages → Démarrage**, ou avec un clic droit sur l'icône près de l'horloge.

## Lancer depuis le code (développement)

Prérequis : [Node.js](https://nodejs.org) (version LTS).

```bash
npm install
```

```bash
npm start
```

### Tester sans League of Legends (client et partie simulés)

Terminal 1 :
```bash
npm run mock
```
Terminal 2 :
```bash
npm run start:mock
```

Options du simulateur (variables d'environnement) : `CHAMPSELECT=20` (secondes de sélection des champions avant la partie), `LOADING=3`, `SPEED=10` (secondes de jeu par seconde réelle), `START_AT=0` (temps de jeu de départ).

### Tests

```bash
npm test
```

### Créer l'installateur Windows

```bash
npm run dist
```

## Limites à connaître

- **Moyennes par rang** : ce sont des estimations (dans `src/shared/benchmarks.js`), utiles comme repère. « Ma moyenne » se base sur ton vrai historique.
- **Timers des objectifs** : les temps d'apparition dépendent du patch. Ils sont réunis en haut de `src/shared/objectives.js`, pour les ajuster facilement.
- **Camps de jungle** : le jeu ne dit pas quand un camp est tué, il faut donc lancer les timers à la main (raccourci ou clic).
- **Sélection des champions en classée** : Riot masque les noms des adversaires. Leurs rangs apparaissent au chargement de la partie.

## Architecture

| Fichier | Rôle |
|---|---|
| `src/main/clientWatcher.js` | Détecte le client (process, ligne de commande ou lockfile) et interroge son API locale |
| `src/main/lcuData.js` | Historique, sélection des champions, rang des joueurs |
| `src/main/liveGame.js` | Interroge `liveclientdata/allgamedata` : états `none`, `loading` puis `ingame` |
| `src/main/overlayWindow.js` | Fenêtre overlay transparente, traversable par les clics |
| `src/main/coachData.js`, `src/main/coachExport.js` | Données d'une partie (détail + chronologie du client) et fichier d'analyse pour Claude |
| `src/main/csEstimator.js` | CS en temps réel à partir de l'or |
| `src/main/settings.js` | Réglages sauvegardés (niveau de comparaison, overlay) |
| `src/main/main.js` | Fenêtres, zone de notification, raccourcis, IPC |
| `src/shared/` | Logique commune : timers des objectifs, niveaux de référence, utilitaires |
| `src/renderer/` | Fenêtre principale (Live, Historique, Réglages) |
| `src/overlay/` | Interface de l'overlay |
| `mock/` | Client et partie simulés, tests |

*Rift Pulse n'est pas affilié à Riot Games.*
