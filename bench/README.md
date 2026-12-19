# Banc en jeu

`npm run bench` construit le module, le copie dans une instance Foundry de test, démarre Foundry sur chaque monde et
joue les scénarios à la souris dans Chrome, avec un MJ et deux joueurs, jeu hors pause. Il ne tourne pas en CI :
Foundry est sous licence.

## Ce qu'il joue

| Fichier (`scenarios/`) | Scénarios |
| --- | --- |
| `merchant.ts` | achat, deux objets, prix à centimes, vente par le joueur, réserve limitée |
| `dun.ts` | changeur de sphères (diamants, place, stock, commission) ; sphères dun : paiement, commission, recharge, tas ; sans la monnaie, rien ne change |
| `amounts.ts` | montants en texte : ajouter, retirer, transférer, table aléatoire (API d'Item Piles) |
| `piles.ts` | tas : création, partage et ramassage au double-clic sur le jeton |
| `players.ts` | don d'un objet, échange d'un objet contre des pièces |

Chaque monde (Stormlight, Mistborn) joue tous les scénarios, sauf ceux des sphères dun : le banc installe et active en
Stormlight un petit module qui déclare la monnaie `dun`, comme le Handbook, qu'il ne faut donc pas dans l'instance.

## Préparer l'instance, une fois

1. Une instance Foundry 13 à part (jamais les données de jeu), avec le système `cosmere-rpg` et les modules
   `socketlib`, `lib-wrapper` et `item-piles`.
2. Deux mondes `cosmere-rpg` : `banc-stormlight` et `banc-mistborn`, chacun avec un MJ `Gamemaster` et un joueur
   `Joueur`, sans mot de passe. Le banc active les modules, crée le second joueur et règle la monnaie du monde.
3. `bench/bench.env` (ignoré par git) :

```
FOUNDRY_MAIN=<installation de Foundry>/resources/app/main.js
FOUNDRY_DATA=<dossier de données de l'instance>
# Facultatif :
# FOUNDRY_NODE=<binaire node que Foundry accepte, si différent de celui de npm>
# FOUNDRY_APPDATA=<APPDATA propre à l'instance>
# FOUNDRY_NODE_OPTIONS=
# FOUNDRY_PORT=30009
# BENCH_WORLDS=banc-stormlight:spheres,banc-mistborn:boxings
# BENCH_GM=Gamemaster
# BENCH_PLAYER=Joueur
# BENCH_BROWSER=chrome
```

Le banc crée ses acteurs, sa scène et sa table (préfixe `Banc auto`), les supprime au passage suivant et vide le
chat : ne pas le lancer sur un monde qui sert à autre chose.

## Lancer

```
npm run bench
npm run bench -- --world banc-mistborn --only marchand
```

`--only` prend un mot du nom du scénario. Le port doit être libre : le banc démarre et arrête lui-même son serveur.
Captures des échecs et journaux de Foundry : `test-results/bench/`.

Chrome s'ouvre avec écran : sans écran, la page d'un joueur plante à l'ouverture d'un tas.

Un scénario marqué `knownIssue` échoue sans faire échouer le banc (`attendu (#n)`). Quand il passe, le banc le dit :
retirer alors la marque.

## À chaque nouvelle version d'Item Piles ou du système

1. Contrat, sans Foundry : `ITEM_PILES_REF=<tag> npm run test:contract` (PowerShell :
   `$env:ITEM_PILES_REF='<tag>'; npm run test:contract`).
2. Installer la nouvelle version dans l'instance, puis `npm run bench`.
3. Tout vert : reporter la version et le commit du tag dans `tests/contract/item-piles.json`, et la version dans le
   tableau du `CLAUDE.md`.
4. Un échec : ouvrir une issue avec le scénario ou le test, et ne pas monter la version figée.
