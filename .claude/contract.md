---
contract: 1
delivery: preproduction
merge: auto
close:
  default: agent
central: false
---

# Contrat du projet

Ce fichier est importé par le `CLAUDE.md` du dépôt (ligne `@.claude/contract.md`) : toute session ouverte ici le lit.

## Livraison

Une session livre jusqu'à la préproduction : PR vers `main` et fusion. Une publication est toujours une **release
stable** GitHub, publiée seulement sur demande de l'humain :
`gh release create <tag> --target main --title <tag> --generate-notes` (l'Action `release.yml` y attache `module.json`
et `module.zip`). Elle devient « latest », que Foundry propose à la mise à jour. Rien n'est publié sur foundryvtt.com.

## Validation

`npm run build`, `npm run typecheck`, `npm run lint` et `npm test` verts en local, puis la CI verte. Un changement
visible en jeu est essayé dans une instance de test ; ce qui n'a pas pu l'être est dit dans l'issue.

## Fusion

La session fusionne elle-même sa PR, sans `--admin`, **après** la CI verte : `gh pr checks <n> --watch`, puis
`gh pr merge <n> --merge`. Pas de `--auto` : `main` n'exige aucune vérification, donc `--auto` fusionnerait sans attendre
la CI. Si la CI échoue, corriger et pousser.

## Fermeture

La session ferme l'issue quand sa PR est fusionnée et la CI verte. Les issues `close:human` restent ouvertes.

## Quand solliciter l'humain

- Décision irréversible ou structurante (format des données, identifiants publics), release stable, exigence ambiguë.
- Recette en jeu dans son monde (fin de jalon).
- Tout ce qui toucherait au contenu sous licence.
- Sinon, décider seul et écrire la décision dans l'issue.

Interdit, sans rien à demander : toute contribution ou tout message (PR, issue, commentaire) vers les dépôts de la
Metalworks, d'Item Piles ou d'autres auteurs de modules.

## Modèles

Opus pour une conception ou un arbitrage délicat ; Sonnet pour le travail courant.
