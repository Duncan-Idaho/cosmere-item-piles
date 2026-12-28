// L'intégration appliquée par Item Piles : après une hausse de sa version, ses défauts réécrivent les monnaies.
import assert from 'node:assert/strict';
import { install, PREFIX } from './in-game';
import { fermerFenetres, attendrePret } from './kit/foundry.mjs';
import { expect, test } from './fixtures';
import { MISTBORN } from './universe';
import { currenciesCarryData, settle } from './world';

/* eslint-disable @typescript-eslint/no-explicit-any -- globales de Foundry dans la page. */

const systemVersion = () => (window as any).game.settings.get('item-piles', 'systemVersion');

test('intégration plus récente : les monnaies gardent leurs données, sans rechargement', async ({
  world,
}) => {
  const { page } = world.gm;
  const current = await page.evaluate(systemVersion);
  // Un monde réglé par une version précédente du module : Item Piles réapplique les défauts à l'ouverture.
  await page.evaluate(() =>
    (window as any).game.settings.set('item-piles', 'systemVersion', '1.0.0'),
  );
  await page.reload();
  await attendrePret(page);
  await page.evaluate(install, { prefix: PREFIX });
  await fermerFenetres(page);

  await expect.poll(() => page.evaluate(systemVersion)).toBe(current);
  await settle(world);
  const dun = await currenciesCarryData(page);
  expect(dun > 0).toBe(!MISTBORN);
});

test('porte-monnaie d’Item Piles : aucun type d’objet n’en est un', async ({ world }) => {
  // Item Piles 3.4.0 : des objets qui contiennent de la monnaie ; le système Cosmere n'en a pas.
  const holders = await world.gm.page.evaluate(
    () => ((window as any).game.itempiles.API.CURRENCY_HOLDERS ?? []) as unknown[],
  );
  assert.deepEqual(holders, []);
});
