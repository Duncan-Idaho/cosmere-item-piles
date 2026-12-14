// Les tests du contrat avec Item Piles (`npm run test:contract`) : son code est récupéré à la version
// visée, puis exécuté avec des doublures de Foundry. Ses composants Svelte 4 sont compilés tels quels.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { compile } from 'svelte/compiler';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';
import { sources } from './tests/contract/fetch.ts';

const stub = (name: string) =>
  fileURLToPath(new URL(`./tests/contract/stubs/${name}`, import.meta.url));

function svelte(): Plugin {
  return {
    name: 'item-piles-svelte',
    enforce: 'pre',
    load(id) {
      if (!id.endsWith('.svelte')) return;
      // Les styles (SCSS) ne comptent pas pour la structure rendue.
      const source = readFileSync(id, 'utf8').replace(/<style[\s\S]*?<\/style>/g, '');
      const { js } = compile(source, { filename: id, css: 'external', accessors: true });
      return { code: js.code, map: js.map };
    },
  };
}

export default defineConfig({
  plugins: [svelte()],
  resolve: {
    conditions: ['browser'],
    alias: [
      { find: 'item-piles', replacement: `${sources}/src` },
      { find: '#runtime/util/i18n', replacement: stub('i18n.ts') },
      { find: '#runtime/svelte/component/application', replacement: stub('components.ts') },
      { find: '#standard/component/menu', replacement: stub('components.ts') },
      { find: '#standard/component/label', replacement: stub('components.ts') },
    ],
  },
  server: { fs: { allow: ['.'] } },
  test: {
    include: ['tests/contract/**/*.contract.ts'],
    globalSetup: ['tests/contract/fetch.ts'],
    server: { deps: { inline: ['svelte'] } },
  },
});
