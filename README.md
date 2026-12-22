# Rift Pulse

Tracker League of Legends pour Windows. Il reste discret dans la zone de notification. Quand le client League se lance, il s'affiche tout seul. Pendant la partie, il montre tes stats en direct, avec un overlay transparent par-dessus le jeu.

Aucune clé API Riot n'est nécessaire : tout est lu en local sur ton PC, via l'API du client League et la Live Client Data API du jeu.

## Fonctionnalités

### Client
- Détection automatique du client : la fenêtre s'ouvre quand League démarre.
- Profil, rang Solo/Duo et Flex (LP, % de victoires) et forme récente (10 dernières parties).
- **Sélection des champions** : rang et % de victoires de tes alliés, picks et intentions de pick des deux équipes.

### Ton style de jeu et ton champion pool
- Rift Pulse lit tes parties (historique du client) et le **détail de chacune** (participation aux kills, part des dégâts, écarts de CS et d'or à 10 min avec ton adversaire, kills en solo, morts avant 14 min). Il garde tout en mémoire : les statistiques s'enrichissent au fil des parties, au-delà des 50 dernières.
- Il en déduit **ton style de jeu** : 6 axes de 0 à 100 (agressivité, farm, vision, survie, jeu d'équipe, early game), tes types de champions préférés et un profil (« Carry agressif », « Scaleur patient », « Joueur d'équipe »…), avec tes points forts et ce qu'il faut travailler.
- **À chaque sélection des champions**, avant que tu choisisses, il te **conseille des champions** pour ton poste et contre ton adversaire de lane (connu ou deviné). Le classement combine tes résultats sur le champion, son niveau dans la méta du patch, le match-up contre ton adversaire (OP.GG) et ton style. Les champions bannis, pris ou survolés par les autres sont exclus. Le bouton **Survoler** le présélectionne dans le client sans le verrouiller.

### Statistiques (façon OP.GG)
- Rangs Solo/Duo et Flex, **courbe d'évolution des LP**, filtre par type de partie (classées, Solo/Duo, Flex, Draft…) et par nombre de parties.
- Victoires (anneau), KDA moyen, participation aux kills, **postes joués** avec leur taux de victoire, stats par minute.
- **Par poste** (aussi dans l'Historique) : tes CS, or et vision par minute pour chaque poste joué, comparés par défaut aux **vrais joueurs de tes parties** au même poste (alliés et ennemis, donc des joueurs de ton niveau), ou à la moyenne estimée d'un rang de Fer à Challenger. Un support n'est donc plus comparé à un ADC.
- **Tableau des champions triable** : parties, victoires, KDA, CS/min, or/min, dégâts/min, vision/min, participation aux kills.
- **Ton style de jeu** (radar à 6 axes) et **ton champion pool conseillé par poste** (valeurs sûres et champions à essayer).

### Conseils de phase de lane
- **Dans l'onglet Live**, en sélection (dès que ton adversaire de lane est connu ou deviné) et pendant la partie, et dans l'onglet **Match-ups** où tu choisis toi-même deux champions et un poste. Pour choisir un champion, tu peux le chercher en tapant son nom (sans te soucier des accents ni des apostrophes : « khaz » trouve Kha'Zix), ou le choisir dans la liste à la souris ou avec les flèches et Entrée.
- **Verdict** du match-up (favorable, équilibré, difficile) avec son taux de victoire et le style conseillé.
- **Plan de jeu** : qui a l'avantage en lane et en duel, et si ton champion ou le sien « scale » ou est fort tôt. C'est mesuré, pas supposé : par le taux de victoire selon la durée de la partie (ex. Kayle : 42,6 % avant 25 min, 59,6 % après 35 min).
- **Moments forts** de chacun : niveaux 2 et 6, premiers objets, et durée de partie où chacun gagne le plus (avec un graphique).
- **Attention** : ce que la classe de l'adversaire cherche (assassin, mage, combattant…), et les conseils OP.GG du match-up dans les deux sens, **traduits en français** (service gratuit MyMemory, traductions gardées sur ton PC ; environ 5 000 caractères par jour, 50 000 si tu indiques une adresse e-mail facultative dans les Réglages ; au-delà, le conseil reste en anglais jusqu'au lendemain).
- **Toi dans ce match-up** : ton bilan, ton écart de CS et d'or à 10 min, tes morts précoces, et un objectif conseillé à ajouter en un clic.
- Sur la page Match-ups, la build conseillée pour ce match-up (runes, objets, compétences).

### Sélection des champions : bans, joueurs, duo bot
- **Bans conseillés** pendant ta phase de ban : les champions qui battent le mieux tes champions à ce poste (OP.GG), et les plus forts et bannis du patch. Jamais tes propres champions. Bouton « Survoler » (sans valider).
- **Infos des autres joueurs** (profil OP.GG) : pour tes alliés en sélection, et pour les 10 joueurs en partie, leurs parties et leur taux de victoire sur le champion qu'ils jouent, « peu joué cette saison », et 🔥 en cas de série de victoires.
- **Duo bot lane** : en ADC ou support, meilleurs partenaires pour ton champion et taux de victoire de ton duo ; si ton partenaire a choisi avant toi, les champions qui vont bien avec lui remontent dans tes champions conseillés.

### Après la partie : récap et objectifs
- **Récap automatique** dès la fin de la partie (notification + carte dans l'onglet Live), et bouton « 📋 Récap » sur chaque partie de l'historique : CS et vision comparés aux joueurs de ton niveau, CS et or à 10 min contre ton adversaire, participation aux kills, chacune de tes morts (heure, tueur, nombre d'ennemis, côté de la carte), objectifs de la partie, et envoi à Claude en un clic.
- **Tes objectifs de progression, par poste** (onglet Statistiques) : CS à 10 min, CS/min, écart de CS à 10 min, morts, morts avant 14 min, vision/min, wards, participation aux kills. Chaque objectif vise un poste (ou tous) : un objectif « Mid » n'est vérifié que sur tes parties mid, jamais en support. Ta réussite est calculée sur tes 10 dernières parties à ce poste.
- **Tes match-ups** : tes meilleurs et pires adversaires de lane, avec ton écart moyen à 10 min. Ton bilan contre un adversaire compte aussi dans les champions conseillés.

### Sélection des champions : build en un clic
- Dès que tu survoles ou verrouilles ton champion, Rift Pulse affiche la **build populaire du patch actuel** (statistiques OP.GG) : plusieurs **pages de runes** (taux de victoire et de présence), **sorts d'invocateur**, **objets de départ, principaux, bottes et situationnels**, **ordre des compétences**.
- Elle s'**adapte à ton adversaire de lane** : en classée Riot masque les postes adverses, donc Rift Pulse devine ton vis-à-vis parmi les picks ennemis (champion le plus joué à ton poste), avec le taux de victoire du match-up, l'avantage en lane et un conseil. Tu peux choisir un autre adversaire, ou « Aucun » pour la build méta générale.
- **Un clic** (ou `Ctrl + Maj + B` depuis le client) : la page de runes « Rift Pulse … » est créée et activée, les sorts sont choisis (Saut éclair reste sur ta touche habituelle) et un **set d'objets** apparaît dans la boutique en jeu. Tes autres pages et sets ne sont pas touchés.
- Option : appliquer automatiquement dès que tu verrouilles ton champion (Réglages).

### Toujours à jour avec le jeu
- Champions, objets, runes et sorts viennent de **Data Dragon** (dernière version publiée par Riot) et de la **liste des champions du client** : un nouveau champion ou un nouvel objet apparaît sans mise à jour de l'app.
- Les builds sont **recalculées par OP.GG à chaque patch**.
- **Objectifs adaptatifs** : à chaque fin de partie, Rift Pulse note quels objectifs ont vraiment existé pendant la saison en cours. Un objectif jamais vu en 3 parties (ex. Atakhan) est masqué, et il revient dès qu'il est tué. Les nouveaux objectifs inconnus apparaissent quand même dans le fil des événements. Réglages → Objectifs affichés : forcer l'affichage, masquer, ou corriger un temps d'apparition.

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
- **Postes vérifiés** : l'historique Riot devine le poste de chacun d'après ses déplacements, et se trompe souvent (un mid qui passe par la jungle y est noté jungler). Rift Pulse ne s'y fie pas : il note le poste donné par le client pendant la sélection et la partie, et le vérifie avec Châtiment, la position de chaque joueur sur la carte entre 2 et 10 min, l'objet de support et les sbires tués à 10 min. Chaque joueur reçoit un poste unique dans son équipe, et ton adversaire direct est le joueur ennemi au même poste. Ces postes servent aussi aux statistiques par poste, aux match-ups et aux objectifs.
- Aucune clé API ni frais supplémentaires : rien n'est envoyé automatiquement, c'est toi qui choisis ce que tu partages.
- **Un vrai coach** : les instructions demandent à Claude de raisonner comme un coach expert des 5 rôles (micro : échanges, vagues, spacing ; macro : tempo, rotations, vision, préparation des objectifs), de trouver **le levier principal**, de bannir les conseils vagues (chaque conseil dit quoi faire, quand, comment et pourquoi) et de fixer **3 objectifs clairs, faisables et ambitieux** (partant de ta moyenne actuelle) plus un focus de jeu.
- **Comparé à toi-même** : le fichier donne tes moyennes sur ce champion et à ce poste, et ce qui change entre tes victoires et tes défaites (CS et or à 10 min, morts avant 14 min, participation…).
- **Chaque mort expliquée** : phase de jeu, ennemis impliqués contre alliés proches, où étaient les deux junglers, or non dépensé, temps depuis ton dernier achat, wards posées juste avant, écart de niveau et d'or avec ton tueur. Claude classe chaque mort (évitable ou non, et pourquoi).
- **Objectifs suivis** : Claude termine par un bloc « rift-pulse-objectifs ». Dans l'onglet Analyse Claude, **📥 Importer les objectifs de Claude** (colle sa réponse) : ils sont suivis automatiquement (Statistiques, récap, overlay), et le fichier suivant dit à Claude s'ils ont été tenus pour qu'il monte la barre ou ajuste.
- **Projet Claude « Coach LoL »** : à créer une fois sur claude.ai (onglet Analyse Claude → 🧠). Tu y colles les instructions du coach et tu ajoutes ton **profil de joueur** (rang, style, postes, champion pool, match-ups, objectifs), mis à jour à chaque fichier préparé (dans `Documents\Rift Pulse\Projet Claude`). Chaque analyse se fait ensuite dans ce projet.

### Clips vidéo des moments clés
- Pendant tes parties, Rift Pulse **filme l'écran en continu** mais ne garde que la dernière minute et demie (mémoire tampon). À chaque moment clé, il enregistre le passage **avec les secondes d'avant** :
  - ta mort : 10 s avant → 3 s après ;
  - tes kills, assistances et multi-kills ;
  - les objectifs (dragon, Nashor, Héraut, larves, Atakhan), pris ou perdus : 12 s avant ;
  - les combats d'équipe : dès 3 kills en 20 s, le clip démarre 10 s avant le premier kill (le placement avant le combat) et va jusqu'à la fin du combat.
- **Une action qui s'enchaîne = un seul clip** : tant que moins de 15 s séparent deux moments (kill, mort, combat, objectif), ils restent dans le même clip, jusqu'à 3 min. Au-delà, la suite part dans un 2ᵉ clip qui commence exactement où le 1er s'arrête. Un clip ne dépasse jamais 400 Mo (environ 180 Mo au maximum en 1080p, 90 Mo en 720p). Les clips (MP4, sans son) sont rangés par partie dans `Documents\Rift Pulse\Clips`, nommés par l'heure de jeu et le moment (ex. `12m34 Combat d'équipe (ta mort).mp4`).
- Ils apparaissent dans le **récap** de la partie (bouton ▶ Voir), et le fichier pour Claude les liste avec leur heure et ce qu'ils montrent : glisse les clips dans la conversation avec le fichier.
- L'encodeur de ta carte graphique (NVIDIA, AMD, Intel) est utilisé s'il y en a un, sinon le processeur en priorité basse. Réglages : activer ou non, moments à filmer, qualité (720p ou 1080p), place maximale (les plus anciens clips sont effacés au-delà).

### Overlay en jeu
- **Rappels au bon moment** (quelques secondes, en haut de l'overlay) : ton plan de lane et tes objectifs au début, le premier gank possible du jungler ennemi (vers 2:50), qui atteint le niveau 2 et le niveau 6 en premier entre toi et ton adversaire (moment d'échanger ou de reculer), un objet légendaire terminé (le tien ou le sien), et tes CS à 10:00 comparés à ton objectif. Désactivables (case « Rappels » quand l'overlay est déverrouillé).
- Petite fenêtre transparente au-dessus du jeu ; les clics la traversent, elle ne gêne pas.
- Comparaison **en temps réel** de tes CS, or, kills et vision avec **la moyenne du rang choisi** et **la moyenne des autres joueurs de ta partie**, plus l'écart avec **ton adversaire direct**.
- **CS en temps réel** : le jeu ne publie les CS que par paliers de 10. Rift Pulse lit ton or 4 fois par seconde et compte chaque gain qui correspond à un sbire. Le compteur se recale sur le chiffre officiel à chaque palier (écart maximum : 9 CS, en pratique 0 à 1). Le « ~ » à côté des CS/min signale une valeur estimée.
- Timers des objectifs et suivi jungle.
- **Niveau de comparaison au choix** : mon rang, ma moyenne (20 dernières parties), ou n'importe quel rang de Fer à Challenger.
- Sections à afficher et opacité réglables.

### Historique
- 50 dernières parties, **classées par type de file** (toutes, classées, Solo/Duo, Flex, Normale Draft, autres modes) avec le bilan de chaque catégorie. Pour chaque partie : résultat, file, champion, KDA, CS/min, or, vision, objets.
- Résumé (victoires, KDA, CS/min, or/min, vision/min) et champions les plus joués.

## Plusieurs comptes, journal d'erreurs

- **Plusieurs comptes** : les statistiques sont rangées par compte ; changer de compte ne mélange ni n'efface rien.
- **Journal d'erreurs** (Réglages) : exporte les erreurs de l'app dans `Documents\Rift Pulse`, sans Riot ID ni identifiants de compte, pour signaler un problème.

## Raccourcis clavier

| Raccourci | Action |
|---|---|
| `Ctrl + Maj + H` | Afficher / masquer l'overlay |
| `Ctrl + Maj + B` | Appliquer la build recommandée (sélection des champions) |
| `Ctrl + Maj + L` | Déverrouiller l'overlay (le déplacer, changer le niveau, cliquer les camps) |
| `Ctrl + Maj + 1` / `2` | Buff bleu / rouge **ennemi** tué → lance le timer (5:00) |
| `Ctrl + Maj + 3` / `4` | Buff bleu / rouge **allié** tué |
| `Ctrl + Maj + 5` / `6` | Carapateur haut / bas tué (2:30) |

Appuyer une 2e fois sur un raccourci de camp annule son timer. Tous les raccourcis se changent dans **Réglages → Raccourcis clavier**, tout comme la taille et l'opacité de l'overlay.

> ℹ️ Windows n'affiche rien par-dessus un jeu en **Plein écran**. Rift Pulse règle donc automatiquement League en **Fenêtré sans bordure** (via le client, effectif à la partie suivante). Option désactivable dans **Réglages → Overlay en jeu**, qui restaure alors ton ancien mode. Pour une partie déjà en cours : `Échap` → **Vidéo** → **Mode de fenêtre** → **Sans bordure**.

## Installation (recommandé)

1. Va dans les [Releases](https://github.com/gatooz-cld/rift-pulse/releases) et télécharge **Rift-Pulse-Setup-x.y.z.exe**.
2. Double-clique dessus et suis l'installation. Si Windows affiche « Windows a protégé votre ordinateur », clique **Informations complémentaires**, puis **Exécuter quand même** : l'app n'est pas signée numériquement.
3. C'est tout : une icône **Rift Pulse** apparaît sur le Bureau et dans le menu Démarrer, et l'app se lance **toute seule au démarrage de Windows**. Elle attend dans la zone de notification et s'ouvre dès que tu lances League of Legends.

Le démarrage automatique se désactive dans **Réglages → Démarrage**, ou avec un clic droit sur l'icône près de l'horloge.

**Mises à jour automatiques** : Rift Pulse vérifie les nouvelles versions au démarrage puis toutes les 4 heures, les télécharge en arrière-plan et les installe quand tu quittes l'app, jamais pendant une partie. Tu peux aussi cliquer « Redémarrer et installer » dans **Réglages → Mises à jour** ou sur la notification. Tes réglages sont conservés.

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
- **Timers des objectifs** : Riot ne publie pas les temps d'apparition. Les valeurs par défaut sont dans `src/shared/objectives.js` et se corrigent dans Réglages → Objectifs affichés si un patch les change.
- **Builds** : elles viennent d'OP.GG (connexion Internet nécessaire). Les conseils OP.GG sont traduits en français (voir plus haut).
- **Camps de jungle** : le jeu ne dit pas quand un camp est tué, il faut donc lancer les timers à la main (raccourci ou clic).
- **Sélection des champions en classée** : Riot masque les noms des adversaires. Leurs rangs apparaissent au chargement de la partie.
- **Clips vidéo** : le jeu doit être en « Fenêtré sans bordure » (Rift Pulse le règle tout seul) pour être filmé. Filmer coûte un peu de performance, surtout sans encodeur de carte graphique : si tes FPS baissent, passe en 720p ou désactive les clips. Claude.ai n'accepte peut-être pas les vidéos : dans ce cas, il s'appuie sur les chiffres du fichier.

## Architecture

| Fichier | Rôle |
|---|---|
| `src/main/clientWatcher.js` | Détecte le client (process, ligne de commande ou lockfile) et interroge son API locale |
| `src/main/lcuData.js` | Historique, sélection des champions, rang des joueurs |
| `src/main/liveGame.js` | Interroge `liveclientdata/allgamedata` : états `none`, `loading` puis `ingame` |
| `src/main/overlayWindow.js` | Fenêtre overlay transparente, traversable par les clics |
| `src/main/coachPrompt.js`, `src/main/coachProject.js` | Instructions du coach Claude (expert, objectifs suivis) et projet Claude « Coach LoL » (profil de joueur) |
| `src/main/reminders.js` | Rappels en jeu dans l'overlay (niveaux 2 et 6, objets, gank, objectifs) |
| `src/main/clipRecorder.js`, `src/main/clipMoments.js` | Clips vidéo : mémoire tampon FFmpeg, découpe des moments clés, repérage des moments (morts, kills, objectifs, combats) |
| `src/main/positions.js` | Poste réel de chaque joueur (poste du client, Châtiment, carte, objet de support) et adversaire direct |
| `src/main/coachData.js`, `src/main/coachExport.js` | Données d'une partie (détail + chronologie du client) et fichier d'analyse pour Claude |
| `src/main/csEstimator.js` | CS en temps réel à partir de l'or |
| `src/shared/playstyle.js`, `src/main/poolAdvisor.js`, `src/main/gameStats.js`, `src/main/playerStore.js` | Style de jeu, champions conseillés, détail des parties, mémoire locale des parties et des LP |
| `src/main/opgg.js`, `src/main/builds.js` | Builds méta et match-ups (OP.GG), application des runes, sorts et sets d'objets dans le client |
| `src/main/settings.js` | Réglages sauvegardés (niveau de comparaison, overlay) |
| `src/main/main.js` | Fenêtres, zone de notification, raccourcis, IPC |
| `src/shared/` | Logique commune : timers des objectifs, niveaux de référence, utilitaires |
| `src/renderer/` | Fenêtre principale (Live, Historique, Réglages) |
| `src/overlay/` | Interface de l'overlay |
| `mock/` | Client et partie simulés, tests |

*Rift Pulse n'est pas affilié à Riot Games.*
