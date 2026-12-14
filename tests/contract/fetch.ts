// Récupère le code d'Item Piles à la version visée dans `.cache/item-piles/` (hors du dépôt Git),
// pour les tests du contrat. La version visée est figée par son commit ; `ITEM_PILES_REF=<tag>` en
// essaie une autre. Rien d'Item Piles n'entre dans le module.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, renameSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import target from './item-piles.json' with { type: 'json' };

export const REPOSITORY = 'https://github.com/fantasycalendar/FoundryVTT-ItemPiles';
export const ref = process.env.ITEM_PILES_REF || target.version;
// Pas d'`URL` ici : happy-dom la remplace dans les tests qui lisent ce chemin.
export const sources = resolve(import.meta.dirname, '../../.cache/item-piles', ref);

const git = (...args: string[]) => execFileSync('git', args, { encoding: 'utf8' }).trim();

export default function fetchItemPiles(): void {
  if (!existsSync(sources)) {
    // Cloné à côté puis renommé : un clone interrompu ne reste pas en cache.
    const partial = `${sources}.partial`;
    rmSync(partial, { recursive: true, force: true });
    mkdirSync(partial, { recursive: true });
    git(
      '-c',
      'advice.detachedHead=false',
      'clone',
      '--quiet',
      '--depth',
      '1',
      '--branch',
      ref,
      REPOSITORY,
      partial,
    );
    renameSync(partial, sources);
  }
  const commit = git('-C', sources, 'rev-parse', 'HEAD');
  if (ref === target.version && commit !== target.commit) {
    throw new Error(`Item Piles ${ref} : commit ${commit}, attendu ${target.commit}`);
  }
}
