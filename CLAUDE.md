# Cosmere Item Piles

Module Foundry VTT `cosmere-item-piles` : intégration du système Cosmere RPG (3.x) à Item Piles (tas d'objets,
conteneurs, marchands). Écrit de zéro ; l'intégration de Boxfriend (`boxfriend/ItemPiles-Cosmere-Rpg`, MIT, système
2.x) sert de point de comparaison, on n'en reprend pas le code. Le suivi du travail est dans les issues GitHub.

@.claude/contract.md

## Versions visées

| Dépendance | Version | Source |
| --- | --- | --- |
| Foundry VTT | 13.351 (travail) ; 14 surveillée | code non public : pas de lien |
| Système `cosmere-rpg` | 3.1.2 (minimum déclaré 3.0.0) | `the-metalworks/cosmere-rpg`, tag `release-3.1.2` |
| `item-piles` | 3.3.4 (déclare 13 à 14) | `fantasycalendar/FoundryVTT-ItemPiles`, tag `3.3.4` |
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
  paramètres documentés dans `src/API/api.js`). Il saute lui-même les feuilles AppV2 dans son interception de
  `render` (`src/libwrapper.js`) ; le double-clic sur un jeton de tas passe par le jeton. Il stocke tout (drapeaux,
  réglages) dans son propre espace et réapplique les valeurs par défaut d'une intégration quand sa `VERSION` augmente.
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
npm run bench           # en jeu, dans l'instance de test : bench/README.md
```

- Vite, une entrée (`src/main.ts`) ; `dist/` est le dossier du module.
- Tests Vitest dans `tests/**/*.test.ts` ; `tests/build.test.ts` construit le module et le charge avec une doublure.
- Textes de l'interface dans `lang/en.json` et `lang/fr.json`, mêmes clés (`tests/lang.test.ts`).

## Nouvelle version d'Item Piles ou du système

Contrat puis banc en jeu, avant de monter la version figée : marche à suivre dans `bench/README.md`.

## Essai dans Foundry

Une instance Foundry de test (Foundry 13, système 3.1.2, Item Piles et ses dépendances) est fournie à la session hors
de ce dépôt, avec `dist/` lié comme module. Jamais les données Foundry de l'humain. Si la session n'en a pas, elle le
dit dans l'issue au lieu de l'improviser. Un essai fait le geste réel du joueur (souris, dialogues), en MJ et en
joueur.

## Contenu sous licence

Ce dépôt est public et MIT. Rien des livres ni des modules officiels n'y entre : ni texte, ni image, ni nom d'objet,
ni capture. Les monnaies et objets se lisent en jeu (registre du système, compendiums), par identifiant.
