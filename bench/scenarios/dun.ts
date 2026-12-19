// Les sphères dun, chez le marchand et ailleurs : payées d'abord, ou après les chargées s'il prend une
// commission ; changées à la souris, et les chargées aussi (diamants, place) ; jamais fondues dans la pile de chargées de même nom.
import assert from 'node:assert/strict';
import { join } from 'node:path';
import type { Page } from 'playwright-core';
import { output } from '../foundry.ts';
import {
  coinAtLeast,
  create,
  doubleClickToken,
  eventually,
  openFromDirectory,
  place,
  PLAYER,
  quantityOf,
  wallet,
  type World,
} from '../world.ts';
import type { Scenario } from './index.ts';
import {
  announced,
  confirm,
  DIALOG,
  expected,
  MERCHANT,
  nbsp,
  openPurchase,
  PAYMENT,
} from './merchant.ts';

/* eslint-disable @typescript-eslint/no-explicit-any -- globales de Foundry dans la page. */

const EXCHANGE = '.cosmere-item-piles-exchange';
const hasDun = (world: World) => world.dun.length > 0;

const hasSpheres = (world: World) => world.currency === 'spheres';

/** La sphère chargée d'une gemme et d'une taille, reconnue à son image. */
async function sphere(world: World, gem: string, size: string) {
  const uuid = await world.gm.page.evaluate(
    (file) =>
      (window as any).game.itempiles.API.CURRENCIES.find((c: any) => c.img.includes(file)).data
        .uuid as string,
    `sphere_${gem}_${size}.`,
  );
  return world.coins.find((coin) => coin.uuid === uuid)!;
}

/** Une capture de la fenêtre de change, pour la regarder. */
const shoot = (page: Page, name: string) =>
  page.locator(EXCHANGE).screenshot({ path: join(output, `${name}.png`) });

/** La sphère d'une valeur et la même, dun. */
const pair = (world: World, value: number) => {
  const charged = coinAtLeast(world, value);
  const dun = world.dun.find((coin) => coin.item === charged.item)!;
  return { charged, dun };
};

interface Spec {
  price?: number;
  purse: { uuid: string; quantity: number }[];
  stock?: { uuid: string; quantity: number }[];
  infinite?: boolean;
  fee?: number;
}

async function shop(
  world: World,
  { price = 150, purse, stock = [], infinite = true, fee = 0 }: Spec,
) {
  const merchant = await create(world, {
    name: 'marchand dun',
    type: 'adversary',
    items: [{ name: 'objet', price, quantity: 5 }],
    coins: stock,
    pile: { type: 'merchant', infiniteCurrencies: infinite },
  });
  const buyer = await create(world, { name: 'acheteur dun', owner: PLAYER, coins: purse });
  await world.gm.page.evaluate(
    async ([user, actor, merchant, fee]) => {
      const { game } = window as any;
      await game.users.getName(user).update({ character: actor });
      if (fee) await game.actors.get(merchant).setFlag('cosmere-item-piles', 'dunFee', fee);
    },
    [PLAYER, buyer, merchant, fee] as const,
  );
  return { merchant, buyer };
}

const chat = async (page: Page) =>
  nbsp((await page.locator('.chat-message').last().textContent()) ?? '').replace(/\s+/g, ' ');

/** Ouvre la fenêtre de change, celle du joueur sauf mention contraire. */
async function openExchange(world: World, merchant: string, page = world.player.page) {
  await openFromDirectory(page, merchant);
  await page.click(`${MERCHANT} .cosmere-item-piles-exchange-button`);
  await page.locator(`${EXCHANGE} input[value="gems"]`).waitFor();
  return page;
}

export const dunScenarios: Scenario[] = [
  {
    name: 'dun : payées d’abord, monnaie en chargées, deux achats sur la même carte',
    when: hasDun,
    async run(world) {
      const { charged, dun } = pair(world, 200);
      const { merchant, buyer } = await shop(world, {
        purse: [
          { uuid: charged.uuid, quantity: 1 },
          { uuid: dun.uuid, quantity: 2 },
        ],
      });
      const before = await wallet(world, buyer);
      const page = await openPurchase(world, merchant);
      const payment = await announced(page);
      assert.deepEqual(payment.given, [{ name: dun.name, quantity: 1 }]);
      assert.ok(payment.change.length && payment.change.every(({ name }) => !/dun/.test(name)));
      await confirm(page);
      await eventually(async () => {
        assert.deepEqual((await wallet(world, buyer)).counts, expected(before.counts, payment));
        assert.deepEqual((await wallet(world, merchant)).counts, { [dun.name]: 1 });
      });
      await eventually(async () => assert.match(await chat(page), /150 mk \(.*200 mk.*dun/));

      await page.locator(DIALOG).waitFor({ state: 'detached' });
      await page.click(`${MERCHANT} .sidebar-buttons span:has-text("Buy")`);
      await announced(page);
      await confirm(page);
      await eventually(async () => assert.equal(await quantityOf(world, buyer, 'objet'), 2));
      await eventually(async () => assert.match(await chat(page), /300 mk \(.*400 mk.*dun/));
    },
  },
  {
    name: 'dun : avec une commission, les chargées d’abord et les dun gardées',
    when: hasDun,
    async run(world) {
      const { charged, dun } = pair(world, 200);
      const { merchant, buyer } = await shop(world, {
        fee: 10,
        purse: [
          { uuid: charged.uuid, quantity: 1 },
          { uuid: dun.uuid, quantity: 1 },
        ],
      });
      const page = await openPurchase(world, merchant);
      const payment = await announced(page);
      assert.deepEqual(payment.given, [{ name: charged.name, quantity: 1 }]);
      assert.equal(await page.locator(`${PAYMENT} [role="alert"]`).count(), 0);
      await confirm(page);
      await eventually(async () => {
        const { counts, total } = await wallet(world, buyer);
        assert.equal(counts[dun.name], 1);
        assert.equal(total, 250);
      });
    },
  },
  {
    name: 'dun : avec une commission, complément en dun, coût annoncé, monnaie en dun',
    when: hasDun,
    async run(world) {
      const { dun } = pair(world, 200);
      const { merchant, buyer } = await shop(world, {
        price: 90,
        fee: 10,
        purse: [{ uuid: dun.uuid, quantity: 1 }],
      });
      const page = await openPurchase(world, merchant);
      const payment = await announced(page);
      assert.ok(payment.change.length && payment.change.every(({ name }) => /dun/.test(name)));
      const alert = nbsp((await page.locator(`${PAYMENT} [role="alert"]`).textContent()) ?? '');
      assert.match(alert, /\b10 mk/);
      await confirm(page);
      await eventually(async () => assert.equal((await wallet(world, buyer)).total, 100));
    },
  },
  {
    name: 'dun : avec une commission, un achat devenu trop cher est bloqué',
    when: hasDun,
    async run(world) {
      const { dun } = pair(world, 200);
      const { merchant, buyer } = await shop(world, {
        price: 200,
        fee: 10,
        purse: [{ uuid: dun.uuid, quantity: 1 }],
      });
      const page = await openPurchase(world, merchant);
      await page.locator(`${PAYMENT} [role="alert"]`).waitFor();
      assert.equal(await page.locator(`${DIALOG} footer button:first-child`).isDisabled(), true);
      // Le MJ refuse aussi une demande qui ne passe pas par la fenêtre.
      await page.evaluate(
        ([merchant, buyer]) => {
          const { game } = window as any;
          const seller = game.actors.get(merchant);
          const item = seller.items.find((i: any) => i.type === 'equipment');
          return game.itempiles.API.tradeItems(seller, game.actors.get(buyer), [
            { item, quantity: 1, paymentIndex: 0 },
          ]);
        },
        [merchant, buyer] as const,
      );
      assert.equal((await wallet(world, buyer)).total, 200);
      assert.equal(await quantityOf(world, buyer, 'objet'), 0);
    },
  },
  {
    name: 'dun : échange à la souris, dans la limite du stock, piles séparées',
    when: hasDun,
    async run(world) {
      const { charged, dun } = pair(world, 50);
      const { merchant, buyer } = await shop(world, {
        infinite: false,
        stock: [{ uuid: charged.uuid, quantity: 2 }],
        purse: [
          { uuid: charged.uuid, quantity: 1 },
          { uuid: dun.uuid, quantity: 3 },
        ],
      });
      const page = await openExchange(world, merchant);
      const bar = page.locator(`${MERCHANT} .cosmere-item-piles-exchange-button`);
      assert.match(nbsp((await bar.textContent()) ?? ''), /\(dun\s?: 150 mk\)/);
      // Trois dun, deux possibles : la fenêtre le dit et n'en prend que deux.
      assert.equal(await page.locator(`${EXCHANGE} input[value="recharge"]`).isChecked(), true);
      await page.locator(`${EXCHANGE} [role="alert"]`).waitFor();
      const button = page.locator(`${EXCHANGE} [data-action="exchange"]`);
      await button.click();
      await eventually(async () => {
        assert.deepEqual((await wallet(world, buyer)).counts, { [charged.name]: 3, [dun.name]: 1 });
        assert.deepEqual((await wallet(world, merchant)).counts, { [dun.name]: 2 });
      });
      await eventually(async () => {
        const card = await chat(page);
        assert.ok(card.includes(`2 ${dun.name} (100 mk)`), card);
        assert.ok(card.includes(`2 ${charged.name} (100 mk)`), card);
      });
    },
  },
  ...(['joueur', 'MJ'] as const).map((who): Scenario => ({
    name: `change : le plus de diamants, puis le moins de sphères, en ${who}`,
    when: hasSpheres,
    async run(world) {
      const big = await sphere(world, 'sapphire', 'broam');
      const broam = await sphere(world, 'diamond', 'broam');
      const { merchant, buyer } = await shop(world, {
        infinite: false,
        stock: [{ uuid: broam.uuid, quantity: 25 }],
        purse: [{ uuid: big.uuid, quantity: 1 }],
      });
      const session = who === 'MJ' ? world.gm : world.player;
      const play = (id: string | null) =>
        session.page.evaluate((id) => (window as any).game.user.update({ character: id }), id);
      if (who === 'MJ') await play(buyer);
      const page = await openExchange(world, merchant, session.page);
      assert.equal(await page.locator(`${EXCHANGE} input[value="recharge"]`).isDisabled(), true);
      assert.equal(await page.locator(`${EXCHANGE} input[value="compact"]`).isDisabled(), true);
      assert.equal(await page.locator(`${EXCHANGE} input[value="gems"]`).isChecked(), true);
      await shoot(page, `change-${who}`);
      await page.click(`${EXCHANGE} [data-action="exchange"]`);
      await eventually(async () => {
        assert.deepEqual((await wallet(world, buyer)).counts, { [broam.name]: 25 });
        assert.deepEqual((await wallet(world, merchant)).counts, { [big.name]: 1 });
      });
      await page.locator(EXCHANGE).waitFor({ state: 'detached' });

      await page.click(`${MERCHANT} .cosmere-item-piles-exchange-button`);
      await page.locator(`${EXCHANGE} input[value="compact"]`).check();
      await page.click(`${EXCHANGE} [data-action="exchange"]`);
      await eventually(async () => {
        assert.deepEqual((await wallet(world, buyer)).counts, { [big.name]: 1 });
        assert.deepEqual((await wallet(world, merchant)).counts, { [broam.name]: 25 });
      });
      if (who === 'MJ') await play(null);
    },
  })),
  {
    name: 'change : l’exemple du jalon, les trois choix et la commission refusée',
    when: hasDun,
    async run(world) {
      const big = await sphere(world, 'sapphire', 'broam');
      const garnet = await sphere(world, 'garnet', 'broam');
      const mark = await sphere(world, 'diamond', 'mark');
      const broam = await sphere(world, 'diamond', 'broam');
      const dun = world.dun.find((coin) => coin.item === garnet.item)!;
      const { merchant, buyer } = await shop(world, {
        fee: 10,
        purse: [
          { uuid: big.uuid, quantity: 1 },
          { uuid: dun.uuid, quantity: 3 },
          { uuid: mark.uuid, quantity: 10 },
        ],
      });
      const page = await openExchange(world, merchant);
      const shown = async () =>
        nbsp((await page.locator(`${EXCHANGE}-content`).textContent()) ?? '');
      assert.match(await shown(), /14 \(170 mk\), .* 3 dun/);
      assert.match(await shown(), /: 6 mk\)/);
      await page.locator(`${EXCHANGE} input[value="gems"]`).check();
      await shoot(page, 'change-exemple');
      await page.locator(`${EXCHANGE} input[name="dun"]`).uncheck();
      await page.click(`${EXCHANGE} [data-action="exchange"]`);
      // 100 mk de saphir et 10 marks : 110 mk en diamant ; les dun n'ont pas bougé.
      await eventually(async () =>
        assert.deepEqual((await wallet(world, buyer)).counts, {
          [broam.name]: 27,
          [mark.name]: 2,
          [dun.name]: 3,
        }),
      );
    },
  },
  {
    name: 'change : stock court complété et annoncé, refusé s’il change avant la confirmation',
    when: hasSpheres,
    async run(world) {
      const big = await sphere(world, 'sapphire', 'broam');
      const broam = await sphere(world, 'diamond', 'broam');
      const garnet = await sphere(world, 'garnet', 'broam');
      const ruby = await sphere(world, 'ruby', 'mark');
      const { merchant, buyer } = await shop(world, {
        infinite: false,
        stock: [
          { uuid: broam.uuid, quantity: 10 },
          { uuid: garnet.uuid, quantity: 3 },
          { uuid: ruby.uuid, quantity: 6 },
        ],
        purse: [{ uuid: big.uuid, quantity: 1 }],
      });
      const page = await openExchange(world, merchant);
      const announcedChange = async () => {
        await page.locator(`${EXCHANGE} [role="alert"]`).waitFor();
        const result = page.locator(`${EXCHANGE} .cosmere-item-piles-exchange-result`);
        const shown = nbsp((await result.textContent()) ?? '');
        assert.ok(shown.includes(`10 ${broam.name} (40 mk)`), shown);
        assert.ok(shown.includes(`3 ${garnet.name} (60 mk)`), shown);
      };
      const setGarnet = (quantity: number) =>
        world.gm.page.evaluate(
          ([id, name, quantity]) =>
            (window as any).game.actors
              .get(id)
              .items.find((i: any) => i.name === name)
              .update({ 'system.quantity': quantity }),
          [merchant, garnet.item, quantity] as const,
        );
      await announcedChange();
      await shoot(page, 'change-stock-court');
      await setGarnet(2);
      await page.click(`${EXCHANGE} [data-action="exchange"]`);
      await page.locator('#notifications .warning').first().waitFor();
      assert.deepEqual((await wallet(world, buyer)).counts, { [big.name]: 1 });
      assert.deepEqual((await wallet(world, merchant)).counts, {
        [broam.name]: 10,
        [garnet.name]: 2,
        [ruby.name]: 6,
      });

      await setGarnet(3);
      await page.click(`${MERCHANT} .cosmere-item-piles-exchange-button`);
      await announcedChange();
      await page.click(`${EXCHANGE} [data-action="exchange"]`);
      await eventually(async () =>
        assert.deepEqual((await wallet(world, buyer)).counts, {
          [broam.name]: 10,
          [garnet.name]: 3,
        }),
      );
    },
  },
  {
    name: 'dun : commission réglée par le MJ dans la fenêtre du marchand, puis retenue',
    when: hasDun,
    async run(world) {
      const { dun } = pair(world, 50);
      const { merchant, buyer } = await shop(world, {
        purse: [{ uuid: dun.uuid, quantity: 2 }],
      });
      const gm = world.gm.page;
      await openFromDirectory(gm, merchant);
      await gm.click(`${MERCHANT} .cosmere-item-piles-fee-button`);
      await gm.fill('.cosmere-item-piles-fee-content input', '10');
      await gm.click('.dialog [data-action="save"]');
      await gm.locator(`${MERCHANT} .cosmere-item-piles-fee-button:has-text("10 %")`).waitFor();

      const page = await openExchange(world, merchant);
      assert.equal(
        await page.locator(`${MERCHANT} .cosmere-item-piles-fee-button`).count(),
        0,
        'le joueur ne règle pas la commission',
      );
      const result = page.locator(`${EXCHANGE} .cosmere-item-piles-exchange-result`);
      assert.match(nbsp((await result.textContent()) ?? ''), /10 mk \(10 %\)/);
      await page.click(`${EXCHANGE} [data-action="exchange"]`);
      await eventually(async () => {
        const { total, counts } = await wallet(world, buyer);
        assert.equal(total, 90);
        assert.equal(counts[dun.name], undefined);
      });
    },
  },
  {
    name: 'dun : ramassées dans un tas avec des chargées de même nom, sans fusion',
    when: hasDun,
    async run(world) {
      const { charged, dun } = pair(world, 10);
      const coins = [
        { uuid: charged.uuid, quantity: 2 },
        { uuid: dun.uuid, quantity: 3 },
      ];
      const pile = await create(world, {
        name: 'tas dun',
        type: 'adversary',
        coins,
        pile: { type: 'container', deleteWhenEmpty: false },
      });
      const { buyer } = await shop(world, { purse: [{ uuid: charged.uuid, quantity: 1 }] });
      const token = await place(world, pile, 0);
      await place(world, buyer, 1);
      const { page } = world.player;
      await doubleClickToken(page, token);
      const names = page.locator('[id^="item-pile-inventory-"] .item-piles-name-container > p');
      await eventually(async () => {
        const shown = (await names.allTextContents()).map((name) => name.trim()).sort();
        assert.deepEqual(shown, [charged.name, dun.name].sort());
      });
      await world.gm.page.evaluate(
        ([from, to]) => {
          const { game } = window as any;
          return game.itempiles.API.transferAllCurrencies(
            game.actors.get(from),
            game.actors.get(to),
          );
        },
        [pile, buyer] as const,
      );
      await eventually(async () =>
        assert.deepEqual((await wallet(world, buyer)).counts, { [charged.name]: 3, [dun.name]: 3 }),
      );
    },
  },
  {
    name: 'sans monnaie dun : ni bouton, ni autre règle d’empilement',
    when: (world) => !hasDun(world),
    async run(world) {
      const { merchant } = await shop(world, {
        price: 3,
        purse: [{ uuid: coinAtLeast(world, 5).uuid, quantity: 1 }],
      });
      const page = await openPurchase(world, merchant);
      await announced(page);
      assert.equal(await page.locator('.cosmere-item-piles-dun-bar').count(), 0);
      const similarities = await page.evaluate(
        () => (window as any).game.itempiles.API.ITEM_SIMILARITIES as string[],
      );
      assert.deepEqual(similarities, ['name', 'type']);
    },
  },
];
