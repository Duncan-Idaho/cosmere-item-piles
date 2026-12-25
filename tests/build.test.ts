import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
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

    const manifest = JSON.parse(readFileSync(join(outDir, 'module.json'), 'utf8'));
    // Installable en 13 et en 14 : pas de maximum.
    expect(manifest.compatibility).toEqual({ minimum: '13', verified: '14.371' });
    expect(manifest.styles).toEqual(['styles/cosmere-item-piles.css']);
    expect(existsSync(join(outDir, manifest.styles[0]))).toBe(true);

    const hooks = new Map<string, () => void>();
    const register = (name: string, callback: () => void) => hooks.set(name, callback);
    const addSystemIntegration = vi.fn();
    vi.stubGlobal('Hooks', { on: register, once: register });
    vi.stubGlobal('CONFIG', {
      Item: { dataModels: { loot: { schema: { fields: { quantity: {}, price: {} } } } } },
    });
    vi.stubGlobal('game', { itempiles: { API: { addSystemIntegration } } });
    await import(pathToFileURL(join(outDir, 'cosmere-item-piles.js')).href);

    hooks.get('item-piles-ready')?.();
    expect(addSystemIntegration).toHaveBeenCalledWith(
      expect.objectContaining({ ITEM_QUANTITY_ATTRIBUTE: 'system.quantity' }),
    );
  });
});
