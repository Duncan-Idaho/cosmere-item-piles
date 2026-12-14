import { readdirSync, readFileSync } from 'node:fs';
import { defineConfig } from 'vitest/config';

/** Copie à côté du code construit ce que Foundry lit : `dist/` est le dossier du module. */
function moduleFiles() {
  const files = [
    'module.json',
    'README.md',
    'LICENSE',
    'styles/cosmere-item-piles.css',
    ...readdirSync(new URL('./lang', import.meta.url)).map((file) => `lang/${file}`),
  ];
  return {
    name: 'foundry-module-files',
    generateBundle(this: { emitFile(file: object): void }) {
      for (const fileName of files) {
        const source = readFileSync(new URL(`./${fileName}`, import.meta.url));
        this.emitFile({ type: 'asset', fileName, source });
      }
    },
  };
}

export default defineConfig({
  plugins: [moduleFiles()],
  build: {
    minify: false,
    sourcemap: true,
    lib: { entry: 'src/main.ts', formats: ['es'], fileName: () => 'cosmere-item-piles.js' },
  },
  test: { include: ['tests/**/*.test.ts'] },
});
