// Le module tel qu'un utilisateur l'a, sans le module d'essai (kit/BANCS.md) ; et la remise à zéro de la scène.
import type { Page } from '@playwright/test';
import { install, PREFIX } from './in-game';
import { attendrePret, fermerFenetres } from './kit/foundry.mjs';
import { expect, test } from './fixtures';
import { MISTBORN, MODULE_ID, TEST_MODULE } from './universe';
import { currenciesCarryData, currenciesReady } from './world';

/* eslint-disable @typescript-eslint/no-explicit-any -- globales de Foundry dans la page. */

/** Active ou désactive le module d'essai pour cette page, et la rouvre. */
async function reopen(page: Page, testModule: boolean): Promise<void> {
  await page.evaluate(
    async ([id, active]) => {
      const { game } = window as any;
      const configuration = { ...game.settings.get('core', 'moduleConfiguration'), [id]: active };
      await game.settings.set('core', 'moduleConfiguration', configuration);
      // Aucune monnaie en attente : le module doit les préparer lui-même au démarrage.
      await game.settings.set('item-piles', 'currencies', []);
    },
    [TEST_MODULE, testModule] as const,
  );
  await page.reload();
  await attendrePret(page);
  await page.evaluate(install, { prefix: PREFIX });
  await fermerFenetres(page);
}

test('le module démarre sans le module d’essai', async ({ world }) => {
  const { page } = world.gm;
  try {
    await reopen(page, false);
    const active = await page.evaluate(
      ([module, essai]) => {
        const { modules } = (window as any).game;
        return [modules.get(module!).active, modules.get(essai!).active] as boolean[];
      },
      [MODULE_ID, TEST_MODULE],
    );
    expect(active).toEqual([true, false]);
    await currenciesReady(page);
    expect((await currenciesCarryData(page)) > 0).toBe(!MISTBORN);
  } finally {
    await reopen(page, true);
    await currenciesReady(page);
  }
});

test('remise à zéro : la vue et la vision de la scène sont rendues', async ({ world }) => {
  const { page } = world.gm;
  const read = () =>
    page.evaluate(() => {
      const { canvas, game } = window as any;
      const { x, y } = canvas.stage.pivot;
      return {
        x: Math.round(x),
        y: Math.round(y),
        scale: canvas.stage.scale.x as number,
        tokenVision: game.scenes.active.tokenVision as boolean,
      };
    });
  await page.waitForFunction('canvas.ready');
  const before = await read();
  await page.evaluate(async () => {
    const { canvas, game } = window as any;
    canvas.pan({ x: 300, y: 300, scale: 2 });
    await game.scenes.active.update({ tokenVision: true });
  });
  expect(await read()).not.toEqual(before);
  await page.evaluate(
    (id) => (window as any).game.modules.get(id).api.remiseAZero() as Promise<void>,
    TEST_MODULE,
  );
  await expect.poll(read).toEqual(before);
});
