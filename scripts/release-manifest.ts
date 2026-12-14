// Écrit dans module.json ce qui n'est connu qu'à la publication : version (le tag), manifest et download.
// Lancé par .github/workflows/release.yml : node scripts/release-manifest.ts <tag> <module.json>
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

/** « v1.2.3 » ou « 1.2.3 », avec un suffixe de pré-version éventuel. */
const TAG = /^v?(\d+\.\d+\.\d+(?:-[0-9A-Za-z][0-9A-Za-z.-]*)?)$/;

export function releaseManifest<T extends { url: string }>(manifest: T, tag: string) {
  const version = TAG.exec(tag)?.[1];
  if (!version) throw new Error(`tag de release inattendu : « ${tag} » (attendu : v1.2.3)`);
  const releases = `${manifest.url}/releases`;
  return {
    ...manifest,
    version,
    // Adresse fixe, que Foundry relit pour proposer les mises à jour : la dernière release stable.
    manifest: `${releases}/latest/download/module.json`,
    // Le zip de cette release, et non celui de « latest » : une version donnée reste installable.
    download: `${releases}/download/${tag}/module.zip`,
  };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [tag = '', file = ''] = process.argv.slice(2);
  const manifest = JSON.parse(readFileSync(file, 'utf8')) as { url: string };
  writeFileSync(file, `${JSON.stringify(releaseManifest(manifest, tag), null, 2)}\n`);
}
