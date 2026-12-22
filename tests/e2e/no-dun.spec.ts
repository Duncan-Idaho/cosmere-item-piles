// Sans la monnaie dun (le Handbook absent), le module ne change rien.
import assert from 'node:assert/strict';
import { test } from './fixtures';
import { announced, openPurchase } from './purchase';
import { MISTBORN, PLAYER } from './universe';
import { coinAtLeast, create, setCharacter } from './world';

/* eslint-disable @typescript-eslint/no-explicit-any -- globales de Foundry dans la page. */

test.skip(!MISTBORN, 'le banc Stormlight déclare la monnaie dun');

test('sans monnaie dun : ni bouton, ni autre règle d’empilement', async ({ world }) => {
  const merchant = await create(world, {
    name: 'marchand',
    type: 'adversary',
    items: [{ name: 'objet', price: 3, quantity: 5 }],
    pile: { type: 'merchant', infiniteCurrencies: true },
  });
  const buyer = await create(world, {
    name: 'acheteur',
    owner: PLAYER,
    coins: [{ uuid: coinAtLeast(world, 5).uuid, quantity: 1 }],
  });
  await setCharacter(world, PLAYER, buyer);
  const page = await openPurchase(world, merchant);
  await announced(page);
  assert.equal(await page.locator('.cosmere-item-piles-dun-bar').count(), 0);
  const similarities = await page.evaluate(
    () => (window as any).game.itempiles.API.ITEM_SIMILARITIES as string[],
  );
  assert.deepEqual(similarities, ['name', 'type']);
});
