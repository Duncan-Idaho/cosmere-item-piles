import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'vite';
import { afterAll, describe, expect, it, vi } from 'vitest';

const outDir = mkdtempSync(join(tmpdir(), 'cosmere-item-piles-'));

afterAll(() => {
  vi.unstubAllGlobals();
  rmSync(outDir, { recursive: true, force: true });
});

describe('module construit', () => {
  it('contient les fichiers lus par Foundry et se charge', async () => {
    await build({ logLevel: 'silent', build: { outDir, emptyOutDir: true } });

    for (const file of [
      'module.json',
      'cosmere-item-piles.js',
      'lang/en.json',
      'lang/fr.json',
      'README.md',
      'LICENSE',
    ]) {
      expect(existsSync(join(outDir, file)), file).toBe(true);
    }

    const hooks = new Map<string, () => void>();
    vi.stubGlobal('Hooks', {
      on: (name: string, callback: () => void) => hooks.set(name, callback),
      once: (name: string, callback: () => void) => hooks.set(name, callback),
    });
    vi.stubGlobal('console', { ...console, log: vi.fn() });
    await import(pathToFileURL(join(outDir, 'cosmere-item-piles.js')).href);
    expect(hooks.has('init')).toBe(true);
  });
});
