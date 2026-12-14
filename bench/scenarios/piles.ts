// Les tas d'objets : création, ouverture au double-clic sur le jeton (en joueur, jeu hors pause),
// partage entre deux joueurs et ramassage.
import assert from 'node:assert/strict';
import {
  clearTokens,
  coinAtLeast,
  create,
  doubleClickToken,
  eventually,
  place,
  PLAYER,
  PLAYER2,
  quantityOf,
  wallet,
  type World,
} from '../world.ts';
import type { Scenario } from './index.ts';

/* eslint-disable @typescript-eslint/no-explicit-any -- globales de Foundry dans la page. */

const PILE = '[id^="item-pile-inventory-"]';

/** Un tas de six pièces et deux objets, avec les personnages des deux joueurs à côté. */
async function scene(world: World) {
  const coin = coinAtLeast(world, world.currency === 'spheres' ? 10 : 1);
  const pile = await create(world, {
    name: 'tas',
    type: 'adversary',
    coins: [{ uuid: coin.uuid, quantity: 6 }],
    items: [{ name: 'butin', price: 5, quantity: 2 }],
    // « Take All » est désactivé par défaut dans Item Piles.
    pile: { type: 'pile', deleteWhenEmpty: false, takeAllEnabled: true },
  });
  await clearTokens(world);
  const characters = [];
  for (const [column, owner] of [PLAYER, PLAYER2].entries()) {
    const actor = await create(world, { name: `personnage ${column + 1}`, owner });
    await world.gm.page.evaluate(
      ([user, actor]) => (window as any).game.users.getName(user).update({ character: actor }),
      [owner, actor] as const,
    );
    await place(world, actor, column * 2);
    characters.push(actor);
  }
  const token = await place(world, pile, 1);
  return { coin, pile, token, first: characters[0]!, second: characters[1]! };
}

export const pileScenarios: Scenario[] = [
  {
    name: 'tas : création avec des pièces, contenu lisible',
    async run(world) {
      const { coin, pile } = await scene(world);
      assert.equal((await wallet(world, pile)).total, 6 * coin.value);
      const listed = await world.gm.page.evaluate((id) => {
        const { game } = window as any;
        const actor = game.actors.get(id);
        const { API } = game.itempiles;
        return {
          pile: API.isValidItemPile(actor),
          coins: API.getActorCurrencies(actor).map((c: any) => c.quantity),
          items: API.getActorItems(actor).map((item: any) => item.name),
        };
      }, pile);
      assert.deepEqual(listed, { pile: true, coins: [6], items: ['Banc auto butin'] });
    },
  },
  {
    name: 'tas : partage entre deux joueurs, à la souris',
    async run(world) {
      const { coin, pile, token, first, second } = await scene(world);
      const { page } = world.player;
      await doubleClickToken(page, token);
      await page.locator(PILE).waitFor();
      await page.click(`${PILE} button:has-text("Split")`);
      await eventually(async () => {
        for (const character of [first, second]) {
          assert.equal((await wallet(world, character)).total, 3 * coin.value);
          // Le bouton d'Item Piles ne partage que la monnaie : les objets restent.
          assert.equal(await quantityOf(world, character, 'butin'), 0);
        }
        assert.equal((await wallet(world, pile)).total, 0);
      });
    },
  },
  {
    name: 'tas : tout ramasser, à la souris',
    async run(world) {
      const { coin, pile, token, first } = await scene(world);
      const { page } = world.player;
      await doubleClickToken(page, token);
      await page.locator(PILE).waitFor();
      await page.locator(PILE).getByText(coin.name).waitFor();
      await page.click(`${PILE} button:has-text("Take All")`);
      await eventually(async () => {
        assert.equal((await wallet(world, first)).total, 6 * coin.value);
        assert.equal(await quantityOf(world, first, 'butin'), 2);
        assert.equal((await wallet(world, pile)).total, 0);
      });
    },
  },
];
