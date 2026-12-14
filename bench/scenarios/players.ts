// Entre deux joueurs : don d'un objet et échange d'un objet contre des pièces.
import assert from 'node:assert/strict';
import {
  coinAtLeast,
  create,
  eventually,
  PLAYER,
  PLAYER2,
  quantityOf,
  wallet,
  type World,
} from '../world.ts';
import type { Scenario } from './index.ts';

/* eslint-disable @typescript-eslint/no-explicit-any -- globales de Foundry dans la page. */

/** Un personnage par joueur : le premier a un objet, le second des pièces. */
async function pair(world: World) {
  const coin = coinAtLeast(world, world.currency === 'spheres' ? 10 : 1);
  const first = await create(world, {
    name: 'donneur',
    owner: PLAYER,
    items: [{ name: 'cadeau', price: 5 }],
  });
  const second = await create(world, {
    name: 'receveur',
    owner: PLAYER2,
    coins: [{ uuid: coin.uuid, quantity: 4 }],
  });
  for (const [owner, actor] of [
    [PLAYER, first],
    [PLAYER2, second],
  ] as const) {
    await world.gm.page.evaluate(
      ([user, actor]) => (window as any).game.users.getName(user).update({ character: actor }),
      [owner, actor] as const,
    );
  }
  return { coin, first, second };
}

export const playerScenarios: Scenario[] = [
  {
    name: 'entre joueurs : don d’un objet, accepté par le receveur',
    async run(world) {
      const { first, second } = await pair(world);
      const giver = world.player.page;
      const taker = world.player2.page;
      // Le choix précédent d'Item Piles : la liste s'ouvre déjà sur le bon receveur.
      await giver.evaluate(
        (uuid) => localStorage.setItem('item-piles-give-item', uuid),
        `Actor.${second}`,
      );
      await giver.evaluate((id) => {
        const { game } = window as any;
        const item = game.actors.get(id).items.getName('Banc auto cadeau');
        void game.itempiles.API.giveItem(item);
      }, first);
      await giver.locator('form .svelte-select').waitFor();
      await giver.locator('form .svelte-select').click();
      await giver.locator('.svelte-select-list').getByText('Banc auto receveur').click();
      await giver.locator('button:visible', { hasText: 'Send' }).click();
      await taker
        .locator('dialog, .dialog, .application')
        .getByRole('button', { name: 'Yes' })
        .click();
      await eventually(async () => {
        assert.equal(await quantityOf(world, first, 'cadeau'), 0);
        assert.equal(await quantityOf(world, second, 'cadeau'), 1);
      });
    },
  },
  {
    name: 'entre joueurs : échange d’un objet contre des pièces',
    async run(world) {
      const { coin, first, second } = await pair(world);
      const seller = world.player.page;
      const buyer = world.player2.page;

      // Le bouton « Request Trade » de la liste des joueurs.
      await seller.getByText('Request Trade').click();
      const prompt = seller.locator('.trade-dialog');
      await prompt.locator('select[name="user"]').selectOption({ label: PLAYER2 });
      await prompt.getByRole('button', { name: 'Send trade request' }).click();
      const request = buyer.locator('.trade-dialog');
      await request.getByRole('button', { name: 'Accept' }).click();

      const window_ = '.item-piles-trading-sheet';
      await seller.locator(window_).waitFor();
      await buyer.locator(window_).waitFor();

      // L'objet, glissé dans la fenêtre d'échange.
      await seller.evaluate(
        ([id, selector]) => {
          const { game } = window as any;
          const item = game.actors.get(id).items.getName('Banc auto cadeau');
          const data = new DataTransfer();
          data.setData('text/plain', JSON.stringify(item.toDragData()));
          const target = document.querySelector(`${selector} .item-piles-items-list`)!;
          target.dispatchEvent(new DragEvent('drop', { bubbles: true, dataTransfer: data }));
        },
        [first, window_] as const,
      );
      await buyer.locator(window_).getByText('Banc auto cadeau').waitFor();

      // Item Piles ouvre la fiche de chaque trader pour y prendre des objets : elle masque la suite.
      for (const [page, actor] of [
        [seller, first],
        [buyer, second],
      ] as const) {
        await page.evaluate((id) => (window as any).game.actors.get(id).sheet.close(), actor);
      }

      await buyer.locator(`${window_} .item-piles-add-currency`).click();
      const form = buyer.locator('form', { hasText: coin.name });
      await form
        .locator('.item-piles-slider-group', { hasText: coin.name })
        .locator('input[type="number"]')
        .fill('3');
      await form.getByRole('button').first().click();
      await seller.locator(window_).getByText(coin.name).waitFor();

      for (const page of [seller, buyer]) {
        await page.locator(window_).getByRole('button', { name: 'Accept' }).click();
      }
      await eventually(async () => {
        assert.equal(await quantityOf(world, first, 'cadeau'), 0);
        assert.equal(await quantityOf(world, second, 'cadeau'), 1);
        assert.equal((await wallet(world, first)).total, 3 * coin.value);
        assert.equal((await wallet(world, second)).total, coin.value);
      });
    },
  },
];
