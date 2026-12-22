// Item Piles à la version visée (tests/contract/item-piles.json), quelle que soit celle de l'instance : son zip publié,
// téléchargé une fois dans `.cache/`, somme vérifiée, puis lié. `ITEM_PILES_REF=<tag>` en essaie une autre, comme pour
// les tests du contrat ; sa somme est alors affichée, à reporter si elle devient la version visée.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { ref, REPOSITORY } from '../contract/fetch.ts';
import target from '../contract/item-piles.json' with { type: 'json' };

export const ITEM_PILES_VERSION = ref;

/** Rend le dossier du module. */
export async function fetchItemPilesModule(): Promise<string> {
  const folder = path.resolve('.cache', 'item-piles-module', ref);
  if (existsSync(folder)) return folder;

  const url = `${REPOSITORY}/releases/download/${ref}/module.zip`;
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Item Piles ${ref} : ${url} répond ${response.status}`);
  const zip = Buffer.from(await response.arrayBuffer());
  const sha256 = createHash('sha256').update(zip).digest('hex');
  if (ref !== target.version) console.log(`[banc] Item Piles ${ref} : somme SHA256 ${sha256}`);
  else if (sha256 !== target.moduleSha256) {
    throw new Error(`Item Piles ${ref} : somme SHA256 inattendue (${sha256})`);
  }

  // Extrait à côté puis renommé : un téléchargement interrompu ne reste pas en cache. Deux bancs peuvent le faire
  // ensemble, chacun dans son dossier.
  const partial = `${folder}.${process.pid}`;
  mkdirSync(partial, { recursive: true });
  const archive = `${partial}.zip`;
  writeFileSync(archive, zip);
  // Le tar de Windows lit les zip ; celui de Git Bash, non.
  const tar = process.env.SystemRoot
    ? path.join(process.env.SystemRoot, 'System32', 'tar.exe')
    : 'tar';
  execFileSync(tar, ['-xf', archive, '-C', partial]);
  rmSync(archive);
  if (existsSync(folder)) rmSync(partial, { recursive: true });
  else renameSync(partial, folder);
  return folder;
}
