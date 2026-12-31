# Cosmere Item Piles

Module Foundry VTT `cosmere-item-piles` : intégration du système Cosmere RPG (3.x) à Item Piles (tas d'objets,
conteneurs, marchands). Écrit de zéro ; l'intégration de Boxfriend (`boxfriend/ItemPiles-Cosmere-Rpg`, MIT, système
2.x) sert de point de comparaison, on n'en reprend pas le code. Le suivi du travail est dans les issues GitHub.

@.claude/contract.md

## Versions visées

| Dépendance | Version | Source |
| --- | --- | --- |
| Foundry VTT | 13.351 (travail) ; 14.371 essayée (`verified`) | code non public : pas de lien |
| Système `cosmere-rpg` | 3.2.2 (minimum déclaré 3.0.0 ; Foundry 13 seulement), avec le Stormlight Handbook 3.1.1 (jamais la 3.1.0, qui casse sous Windows) ; en 14, le portage du service (3.2.0.1), aucune release publiée ne la déclarant | `the-metalworks/cosmere-rpg`, tag `release-3.2.2` |
| `item-piles` | 3.4.0 (déclare 13 à 14) ; minimum déclaré 3.3.4 | `fantasycalendar/FoundryVTT-ItemPiles`, tag `3.4.0` |
| `socketlib`, `lib-wrapper` | 1.1.4, 1.13.5.1 (requis par Item Piles) | `farling42/foundryvtt-socketlib`, `ruipin/fvtt-lib-wrapper` |

Lire le code d'une dépendance à son tag (clone en lecture seule hors du dépôt), jamais sa branche principale.

## Ce qu'il faut savoir

- Système 3.x : types d'objets dans `src/system/types/cosmere.ts` (`ItemType`, dont `effects_container`) ; objets
  physiques : mixin `src/system/data/item/mixins/physical.ts` (`quantity`, `price.value`, `price.currency`,
  `price.denomination`, `price.baseValue`) ; monnaies : `cosmereRPG.api.registerCurrency`
  (`src/system/api/currency.ts`) et `CONFIG.COSMERE.currencies`. Le compendium `cosmere-rpg.items` mêle objets de
  monnaie Stormlight et Mistborn.
- Sphères dun : le Handbook déclare la monnaie `dun` au registre, mais aucun compendium (ni le sien, ni celui du
  système) n'a d'objet dun. Une sphère dun est la sphère chargée, même nom, avec `price.currency` à `dun`. Le module
  leur donne un UUID fictif et écrit les données de l'objet dans la monnaie d'Item Piles ; `system.price.currency` dans
  `ITEM_SIMILARITIES` empêche les deux états de fusionner. Commission d'un marchand : drapeau
  `flags.cosmere-item-piles.dunFee` de son acteur (pour cent).
- Gemme et taille d'une sphère : le prix est toujours en marks et le nom est traduit. Elles se lisent dans l'image
  (`sphere_<gemme>_<taille>`), vérifiées par les taux du registre (`gemRates`).
- Feuilles d'acteur du système 3.x : **AppV2** (`ActorSheetV2`, `src/system/applications/actor/base.ts`), déjà en
  Foundry 13 : `render(options)`, pas `render(force, options)` ni `_state`.
- Item Piles : n'utiliser que son API publique (`game.itempiles.API.addSystemIntegration`, hook `item-piles-ready`,
  paramètres documentés dans `src/API/api.js`). Il intercepte lui-même le `render` des feuilles d'acteur, AppV2
  comprises (`src/libwrapper.js`) : le module n'en enveloppe aucune (avant 3.4.0, il lit mal
  `render({ bypassItemPiles: true })` et rouvre l'interface d'un tas) ; le double-clic sur un jeton de tas passe par le
  jeton. Il stocke tout (drapeaux, réglages) dans son propre espace et réapplique les valeurs par défaut d'une
  intégration quand sa `VERSION` augmente.
- Foundry 13 est la version de travail ; rien qui casse en 14 : pas d'AppV1 nouvelle, pas de jQuery dans les hooks de
  rendu, éléments DOM natifs.

## Développement

```
npm ci
npm run build      # le module, dans dist/
npm run typecheck
npm run lint       # npm run format pour corriger
npm test
npm run test:contract   # le code d'Item Piles à la version figée
npm run test:e2e        # en jeu, par le service de bancs : section « Bancs »
```

- Vite, une entrée (`src/main.ts`) ; `dist/` est le dossier du module.
- Tests Vitest dans `tests/**/*.test.ts` ; `tests/build.test.ts` construit le module et le charge avec une doublure.
- Textes de l'interface dans `lang/en.json` et `lang/fr.json`, mêmes clés (`tests/lang.test.ts`).

## Bancs

Le banc en jeu passe par le **service de bancs** du poste, avec le kit de `tests/e2e/kit/` (version dans `VERSION`). Le
module ne lance jamais Foundry. Le guide `tests/e2e/kit/BANCS.md` dit la mise en place, la remise à zéro, l'attente de
repos, la recette et le suivi : le lire avant de toucher au banc. Les fichiers du kit, et `module-essai/repos.mjs` qui en
est une copie, ne se modifient pas ici ; un défaut se signale par l'outil `remonter`.

- Environnement de l'utilisateur, jamais dans le dépôt : `FOUNDRY_BANCS_JETON`. Sans lui, ou sans service : « banc en jeu
  non disponible », sans repli : le dire dans l'issue. Foundry est sous licence : **pas en CI**.
- Une fois : `npm ci`, puis `npx playwright install chromium`.
- `npm run test:e2e` joue les deux mondes l'un après l'autre ; `test:e2e:stormlight` et `test:e2e:mistborn`, un seul.
  Pendant le travail : `npm run build`, puis
  `npx playwright test --config playwright.stormlight.config.ts --grep "<motif>"`. Avant la PR : les deux bancs complets,
  en arrière-plan. Ne pas reconstruire `dist/` pendant qu'un banc tourne : il est lié dans l'instance.
- Variantes, par l'environnement : `FOUNDRY_BANCS_GENERATION=14` (Foundry 14 ; 13 sans rien) et
  `FOUNDRY_BANCS_OFFICIEL=1` (le Handbook officiel du monde actif ; en Stormlight, à la place de `module-dun`). La
  sortie du banc donne les versions en jeu. Avant une PR qui touche au jeu : les deux mondes, en 13 et en 14.
- Échec : `npx playwright show-trace test-results/<monde>/<essai>/trace.zip`.

Dans `tests/e2e/` :

| Fichier | Rôle |
| --- | --- |
| `merchant.spec.ts` | achat, deux objets, prix à centimes, vente par le joueur, réserve limitée |
| `dun.spec.ts` (Stormlight), `no-dun.spec.ts` (Mistborn) | changeur de sphères et sphères dun : paiement, commission, recharge, tas ; sans la monnaie, rien ne change |
| `amounts.spec.ts` | montants en texte : ajouter, retirer, transférer, table aléatoire (API d'Item Piles) |
| `piles.spec.ts` | tas : création, partage et ramassage au double-clic sur le jeton |
| `players.spec.ts` | don d'un objet, échange d'un objet contre des pièces |
| `integration.spec.ts` | défauts d'Item Piles réappliqués, porte-monnaie |
| `startup.spec.ts` | démarrage sans le module d'essai ; remise à zéro de la vue et de la vision |
| `global-setup.ts`, `packages.ts`, `universe.ts` | réservation, Item Piles à la version visée, contrôle des modules actifs, réglages et scène |
| `fixtures.ts`, `world.ts`, `purchase.ts`, `in-game.ts` | sessions (MJ, `Joueur`, `Joueur 2`, avec le canevas), gestes communs, outils posés dans la page |
| `module-essai/`, `module-dun/` | modules du banc, jamais publiés : repos et remise à zéro ; monnaie `dun` à la place du Handbook (Stormlight seulement, sauf banc officiel) |

- Un essai part de `world` et crée ses acteurs par `create` (marqués, supprimés après lui). Il échoue sur toute erreur de
  console d'une des trois sessions.
- Pas d'attente fixe : `eventually`, `settle`. Le module garde ses réglages une seconde : `settingApplied` avance
  l'horloge des pages.
- Défaut connu et suivi : `test.fail(true, 'knownIssue #<n>')` en tête de l'essai. Il échoue sans faire échouer le banc, et
  le banc échoue quand il se met à passer : retirer alors la marque.

## Nouvelle version d'Item Piles ou du système

1. Contrat, sans Foundry : `ITEM_PILES_REF=<tag> npm run test:contract` (PowerShell :
   `$env:ITEM_PILES_REF='<tag>'; npm run test:contract`).
2. Banc en jeu avec la même variable : `ITEM_PILES_REF=<tag> npm run test:e2e`. La version du système est celle de
   l'instance du service.
3. Tout vert : reporter la version, le commit du tag et la somme du zip (affichée par le banc) dans
   `tests/contract/item-piles.json`, et la version dans le tableau ci-dessus.
4. Un échec : ouvrir une issue avec l'essai ou le test, et ne pas monter la version figée.

## Essai dans Foundry

Un essai fait le geste réel du joueur (souris, dialogues), en MJ et en joueur, par un essai du banc. Une vérification par
l'humain passe par une recette du service (`BANCS.md`). Jamais les données Foundry de l'humain.

## Contenu sous licence

Ce dépôt est public et MIT. Rien des livres ni des modules officiels n'y entre : ni texte, ni image, ni nom d'objet,
ni capture. Les monnaies et objets se lisent en jeu (registre du système, compendiums), par identifiant.
