# Rift Pulse

Tracker League of Legends pour Windows (v0.1). Il reste discret dans la zone de notification. Quand le client League se lance, il s'affiche tout seul. Pendant la partie, il montre tes stats en direct.

## Fonctionnalités (v0.1)

- **Détection automatique du client** (process `LeagueClientUx.exe` + API locale LCU) :
  - profil (Riot ID, niveau, icône) et rang Solo/Flex (LP, winrate) ;
  - statut en direct : salon, recherche, sélection des champions…
- **Stats en direct pendant la partie** (Live Client Data API officielle, `127.0.0.1:2999`) :
  - KDA, ratio, CS et CS/min (couleur selon l'objectif de 8/min), or, participation aux kills, score de vision ;
  - PV et ressource, niveau, objets, statistiques du champion (AD, AP, armure, RM, vitesse d'attaque…) ;
  - courbe de progression des CS ;
  - tableau des 10 joueurs (KDA, CS, objets, morts et temps de réapparition), kills par équipe et écart d'or en objets ;
  - fil des événements en français : kills, multikills, dragons (et vols), Baron, larves, tours…
- Fenêtre épinglable au premier plan, option « Lancer au démarrage de Windows » dans le menu de la zone de notification.

Aucune clé API Riot n'est nécessaire : tout est lu en local, sur ton PC.

## Lancer

```bash
npm install
npm start
```

### Tester sans League of Legends (partie simulée)

```bash
npm run mock          # terminal 1 : simule une partie sur le port 2999
npm run start:mock    # terminal 2 : lance l'app branchée sur la simulation
```

Variables du simulateur : `SPEED=10` (secondes de jeu par seconde), `LOADING=3`, `START_AT=0`.

### Tests

```bash
npm test
```

### Créer l'installateur Windows

```bash
npm run dist          # => dist/Rift Pulse Setup x.y.z.exe
```

## Architecture

| Fichier | Rôle |
|---|---|
| `src/main/clientWatcher.js` | Détecte le client (tasklist, ligne de commande ou lockfile) et interroge l'API LCU |
| `src/main/liveGame.js` | Interroge `liveclientdata/allgamedata` (1 s en partie, 2 s sinon) : états `none`, `loading` puis `ingame` |
| `src/main/main.js` | Fenêtre, zone de notification, affichage automatique, IPC |
| `src/renderer/*` | Interface (HTML/CSS/JS sans framework) ; images et prix des objets via Data Dragon |
| `mock/` | Simulateur de partie et tests |

## Pistes pour la v0.2

- Overlay transparent en jeu (raccourci clavier)
- Historique des parties via l'API Riot (clé requise), avec Match-V5
- Infos sur les adversaires en sélection des champions (rang, champions joués)
- Timers des objectifs (dragon, Baron)

*Rift Pulse n'est pas affilié à Riot Games.*
