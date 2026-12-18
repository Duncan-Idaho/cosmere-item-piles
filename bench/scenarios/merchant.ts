// Chez le marchand, en joueur, à la souris : liste des prix, fenêtre de confirmation, échange, carte
// de chat. Ce que la fenêtre annonce doit être ce qui arrive aux inventaires.
import assert from 'node:assert/strict';
import type { Page } from 'playwright-core';
import {
  coinAtLeast,
  create,
  eventually,
  openFromDirectory,
  PLAYER,
  quantityOf,
  wallet,
  type World,
} from '../world.ts';
import type { Scenario } from './index.ts';

/* eslint-disable @typescript-eslint/no-explicit-any -- globales de Foundry dans la page. */

export const MERCHANT = '[id^="item-pile-merchant-"]';
export const DIALOG = '[id^="item-pile-buy-item-dialog-"]';
export const PAYMENT = `${DIALOG} .cosmere-item-piles-payment`;

/** Les prix du scénario, dans la monnaie du monde : un achat rond et un à centimes. */
const prices = (world: World) =>
  world.currency === 'spheres' ? { price: 150, small: 12.4 } : { price: 3, small: 0.35 };

export const nbsp = (text: string) => text.replace(/\u00a0/g, ' ').trim();

/** La fenêtre du module : lignes données et rendues (« n nom (valeur) »). */
export async function announced(page: Page) {
  await page.locator(PAYMENT).waitFor();
  const column = async (child: number) => {
    const texts = await page.locator(`${PAYMENT} > :nth-child(${child}) span`).allTextContents();
    return texts
      .map(nbsp)
      .map((text) => /^(\d+) (.+) \((.+)\)$/.exec(text))
      .filter((match) => match !== null)
      .map(([, quantity, name]) => ({ quantity: Number(quantity), name: name! }));
  };
  return { given: await column(3), change: await column(4) };
}

/** Le porte-monnaie attendu après le paiement annoncé. */
export function expected(
  before: Record<string, number>,
  { given, change }: Awaited<ReturnType<typeof announced>>,
) {
  const counts = { ...before };
  for (const { name, quantity } of given) counts[name] = (counts[name] ?? 0) - quantity;
  for (const { name, quantity } of change) counts[name] = (counts[name] ?? 0) + quantity;
  return Object.fromEntries(Object.entries(counts).filter(([, quantity]) => quantity));
}

interface Shop {
  merchant: string;
  buyer: string;
}

/** Un marchand et le personnage du joueur, qui n'a que la pièce juste au-dessus du prix. */
async function shop(
  world: World,
  price: number,
  {
    stock = 3,
    purse = 1,
    pile = {},
    merchantCoins = [] as { uuid: string; quantity: number }[],
  } = {},
): Promise<Shop> {
  const merchant = await create(world, {
    name: 'marchand',
    type: 'adversary',
    items: [{ name: 'objet', price, quantity: stock }],
    coins: merchantCoins,
    pile: { type: 'merchant', infiniteCurrencies: true, ...pile },
  });
  const buyer = await create(world, {
    name: 'acheteur',
    owner: PLAYER,
    coins: [{ uuid: coinAtLeast(world, price * 1.2).uuid, quantity: purse }],
  });
  await world.gm.page.evaluate(
    ([user, actor]) => {
      const { game } = window as any;
      return game.users.getName(user).update({ character: actor });
    },
    [PLAYER, buyer] as const,
  );
  return { merchant, buyer };
}

/** Attend que le joueur ait reçu le premier tirage des monnaies du marchand. */
async function drawn(page: Page, merchant: string) {
  await page.waitForFunction(
    (id) =>
      Array.isArray(
        (window as any).game.actors.get(id).flags['item-piles'].data.overrideCurrencies,
      ),
    merchant,
  );
}

/**
 * Ouvre le marchand et la fenêtre d'achat de son objet, en cliquant dès que le marchand est affiché,
 * donc peut-être avant que son premier tirage des monnaies n'arrive : la fenêtre doit le suivre.
 */
export async function openPurchase(world: World, merchant: string) {
  const { page } = world.player;
  await openFromDirectory(page, merchant);
  await page.locator(`${MERCHANT} .price-container small`).first().waitFor();
  await page.click(`${MERCHANT} .sidebar-buttons span:has-text("Buy")`);
  await page.locator(DIALOG).waitFor();
  await drawn(page, merchant);
  return page;
}

export const confirm = (page: Page) => page.click(`${DIALOG} footer button:first-child`);
const listPrice = async (page: Page) =>
  nbsp((await page.locator(`${MERCHANT} .price-container small`).first().textContent()) ?? '');
const chat = async (page: Page) =>
  nbsp((await page.locator('.chat-message .item-piles-chat-price').last().textContent()) ?? '');

export const merchantScenarios: Scenario[] = [
  {
    name: 'marchand : achat — prix, fenêtre, échange et chat disent la même chose',
    async run(world) {
      const { price } = prices(world);
      const { merchant, buyer } = await shop(world, price);
      const before = await wallet(world, buyer);
      const { page } = world.player;
      await openFromDirectory(page, merchant);
      await eventually(async () =>
        assert.match(await listPrice(page), new RegExp(`^${price} \\D`)),
      );
      const value = await listPrice(page);

      await openPurchase(world, merchant);
      const payment = await announced(page);
      assert.equal(payment.given.length, 1, 'une pièce donnée');
      assert.ok(payment.change.length, 'de la monnaie rendue');
      await confirm(page);

      await eventually(async () => {
        const after = await wallet(world, buyer);
        assert.deepEqual(after.counts, expected(before.counts, payment));
        assert.equal(after.total, Number((before.total - price).toFixed(4)));
        assert.equal(await quantityOf(world, buyer, 'objet'), 1);
        assert.equal(await quantityOf(world, merchant, 'objet'), 2);
      });
      await eventually(async () => assert.equal(await chat(page), value));
    },
  },
  {
    name: 'marchand : deux objets — le total de la fenêtre est la valeur payée',
    async run(world) {
      const { price } = prices(world);
      const { merchant, buyer } = await shop(world, price, { purse: 5 });
      const before = await wallet(world, buyer);
      const page = await openPurchase(world, merchant);
      await page.fill(`${DIALOG} input[type="number"]`, '2');
      await page.press(`${DIALOG} input[type="number"]`, 'Tab');
      const total = page.locator(`${DIALOG} div[style*="text-align: right"] > small`);
      await eventually(async () =>
        assert.match(nbsp((await total.textContent()) ?? ''), new RegExp(`^${price * 2} \\D`)),
      );
      await eventually(async () => {
        const payment = await announced(page);
        const counts = expected(before.counts, payment);
        const paid = world.coins.reduce(
          (sum, coin) =>
            sum - ((counts[coin.name] ?? 0) - (before.counts[coin.name] ?? 0)) * coin.value,
          0,
        );
        assert.equal(Number(paid.toFixed(4)), price * 2);
      });
      const payment = await announced(page);
      await confirm(page);
      await eventually(async () => {
        assert.deepEqual((await wallet(world, buyer)).counts, expected(before.counts, payment));
        assert.equal(await quantityOf(world, buyer, 'objet'), 2);
      });
    },
  },
  {
    name: 'marchand : prix à centimes, écrit et payé exactement',
    async run(world) {
      const { small } = prices(world);
      const { merchant, buyer } = await shop(world, small);
      const before = await wallet(world, buyer);
      const page = await openPurchase(world, merchant);
      const payment = await announced(page);
      if (world.currency === 'spheres') assert.equal(await listPrice(page), '12 mk 2 cp');
      await confirm(page);
      await eventually(async () => {
        const after = await wallet(world, buyer);
        assert.deepEqual(after.counts, expected(before.counts, payment));
        assert.equal(after.total, Number((before.total - small).toFixed(4)));
      });
    },
  },
  {
    name: 'marchand : monnaies retirées fenêtre ouverte — la fenêtre suit le nouveau tirage',
    async run(world) {
      const { small } = prices(world);
      const { merchant, buyer } = await shop(world, small);
      const before = await wallet(world, buyer);
      const page = await openPurchase(world, merchant);
      await announced(page);
      // Les couleurs inversées à valeur égale, les plus fortes restant devant.
      const uuids = await world.gm.page.evaluate(async (id) => {
        const { game } = window as any;
        const actor = game.actors.get(id);
        const list = [...game.itempiles.API.getActorFlagData(actor).overrideCurrencies]
          .reverse()
          .sort((a: any, b: any) => b.exchangeRate - a.exchangeRate);
        await game.itempiles.API.updateItemPile(actor, { overrideCurrencies: list });
        return list.map((currency: any) => currency.data.uuid);
      }, merchant);
      await page.waitForFunction(
        ([id, expected]) =>
          (window as any).game.actors
            .get(id)
            .flags['item-piles'].data.overrideCurrencies.map((c: any) => c.data.uuid)
            .join() === expected,
        [merchant, uuids.join()] as const,
      );
      const payment = await announced(page);
      await confirm(page);
      await eventually(async () => {
        assert.deepEqual((await wallet(world, buyer)).counts, expected(before.counts, payment));
      });
    },
  },
  {
    name: 'marchand : vente par le joueur, payée de la moitié du prix',
    async run(world) {
      const { price } = prices(world);
      const { merchant, buyer } = await shop(world, price);
      await world.gm.page.evaluate(
        ([from, to]) => {
          const { game } = window as any;
          const item = game.actors.get(from).items.find((i: any) => i.type === 'equipment');
          const data = { ...item.toObject(), system: { ...item.toObject().system, quantity: 1 } };
          return game.actors.get(to).createEmbeddedDocuments('Item', [data]);
        },
        [merchant, buyer] as const,
      );
      const before = await wallet(world, buyer);
      const { page } = world.player;
      await openFromDirectory(page, merchant);
      await page.click(`${MERCHANT} [data-tab="rest"]:has-text("Sell")`);
      await page.click(`${MERCHANT} .sidebar-buttons span:has-text("Sell")`);
      await announced(page);
      await confirm(page);
      await eventually(async () => {
        const after = await wallet(world, buyer);
        assert.equal(after.total, Number((before.total + price / 2).toFixed(4)));
        assert.equal(await quantityOf(world, buyer, 'objet'), 0);
      });
    },
  },
  {
    name: 'marchand à réserve limitée : la perte annoncée est la perte subie',
    async run(world) {
      const { price } = prices(world);
      await world.gm.page.evaluate(() =>
        (window as any).game.settings.set('cosmere-item-piles', 'limitedChange', true),
      );
      try {
        // Le module relit ses réglages au plus une fois par seconde.
        await world.player.page.waitForTimeout(1100);
        const given = coinAtLeast(world, price * 1.2);
        const change = Number((given.value - price).toFixed(4));
        // La réserve : une seule pièce, plus petite que la monnaie due.
        const only = world.coins.find((coin) => coin.value < change)!;
        const { merchant, buyer } = await shop(world, price, {
          pile: { infiniteCurrencies: false },
          merchantCoins: [{ uuid: only.uuid, quantity: 1 }],
        });
        const before = await wallet(world, buyer);
        const page = await openPurchase(world, merchant);
        await announced(page);
        const lost = Number((change - only.value).toFixed(4));
        const alert = nbsp((await page.locator(`${PAYMENT} [role="alert"]`).textContent()) ?? '');
        assert.match(alert, new RegExp(`\\b${lost} `), alert);
        await confirm(page);
        await eventually(async () => {
          const after = await wallet(world, buyer);
          assert.equal(after.total, Number((before.total - price - lost).toFixed(4)));
        });
      } finally {
        await world.gm.page.evaluate(() =>
          (window as any).game.settings.set('cosmere-item-piles', 'limitedChange', false),
        );
      }
    },
  },
];
