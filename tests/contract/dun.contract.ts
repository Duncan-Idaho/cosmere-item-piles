// Les sphères chargées et dun, de même nom, dans le vrai code d'Item Piles : elles ne fusionnent jamais,
// et toutes deux paient.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { rewriteTradePrices, type CurrencyEntry } from '../../src/trade';
import { setup } from './setup';
import { FakeActor } from './world';

vi.mock('item-piles/systems.js', () => ({ SYSTEMS: { DATA: {} } }));
vi.mock('item-piles/socket.js', () => ({ default: {} }));
vi.mock('item-piles/settings.js', () => ({}));
vi.mock('item-piles/hotkeys.js', () => ({ hotkeyActionState: {} }));
vi.mock('item-piles/applications/editors/index.js', () => ({ default: {} }));
vi.mock('item-piles/API/api.js', () => ({ default: {} }));
vi.mock('item-piles/API/private-api.js', () => ({ default: {} }));
vi.mock('item-piles/helpers/compendium-utilities.js', () => ({
  getItemFromCache: (uuid: string) => cache.get(uuid) ?? false,
}));
const cache = new Map<string, object>();

/* eslint-disable @typescript-eslint/no-explicit-any -- code d'Item Piles, sans types. */
let item_piles: Awaited<ReturnType<typeof setup>>;
let Transaction: any;

beforeAll(async () => {
  item_piles = await setup(cache);
  const module = 'item-piles';
  ({ default: Transaction } = await import(/* @vite-ignore */ `${module}/helpers/transaction.js`));
});
afterAll(() => vi.unstubAllGlobals());

const world = () => item_piles.world('spheres', { dun: true });
const api = () => item_piles.api();
const owned = (actor: object) =>
  Object.fromEntries(
    api()
      .getActorCurrencies(actor, { getAll: true })
      .filter((e) => e.quantity)
      .map((e) => [e.data!.uuid, e.quantity]),
  );
const state = (item: { system: { price: { currency: string }; quantity: number } }) => [
  item.system.price.currency,
  item.system.quantity,
];
/** Les piles d'un inventaire après des entrées appliquées par la transaction d'Item Piles. */
async function applied(actor: FakeActor, entries: CurrencyEntry[], remove = false) {
  const transaction = new Transaction(actor);
  for (const { data, quantity } of entries) {
    await transaction.appendItemChanges([{ item: data!.item, quantity }], {
      type: 'currency',
      remove,
    });
  }
  const { itemsToUpdate, itemsToCreate } = transaction.prepareItemChanges();
  return { updated: itemsToUpdate, created: itemsToCreate };
}

describe('chargées et dun de même nom', () => {
  it('sont deux monnaies, chacune avec sa quantité', () => {
    const { coins, uuidOf, player } = world();
    const [charged, dun] = [uuidOf(10), uuidOf(10, true)];
    expect(owned(player([coins(charged, 3), coins(dun, 5)]))).toEqual({ [charged]: 3, [dun]: 5 });
    // Un autre monde : Item Piles garde en mémoire les monnaies d'un acteur, par UUID.
    const other = world();
    expect(owned(other.player([other.coins(dun, 5)]))).toEqual({ [dun]: 5 });
  });

  it('ne fusionnent pas : reçues dans un inventaire qui a déjà l’autre', async () => {
    const { coins, uuidOf, player, currencies } = world();
    const entry = (uuid: string): CurrencyEntry => ({
      data: { uuid, item: coins(uuid, 1).toObject() },
      quantity: 2,
    });
    expect(currencies).toHaveLength(60);
    const { updated, created } = await applied(player([coins(uuidOf(10), 3)]), [
      entry(uuidOf(10, true)),
    ]);
    expect(updated).toEqual([]);
    expect(created.map(state)).toEqual([['dun', 2]]);
  });

  it('ne fusionnent pas : toutes deux reçues dans un inventaire vide', async () => {
    const { uuidOf, player } = world();
    const buyer = player([]);
    const list = api().getActorCurrencies(buyer, { getAll: true });
    const pick = (uuid: string) => ({ ...list.find((e) => e.data!.uuid === uuid)!, quantity: 1 });
    const { created } = await applied(buyer, [pick(uuidOf(10)), pick(uuidOf(10, true))]);
    expect(created.map(state)).toEqual([
      ['spheres', 1],
      ['dun', 1],
    ]);
  });
});

describe('achat payé en dun', () => {
  it('Item Piles compte les dun dans ce que l’acheteur possède, et le module paie avec', async () => {
    const { context, coins, uuidOf, goods, merchant, player } = world();
    const item = goods(150);
    const seller = merchant([item], { infiniteCurrencies: true });
    const buyer = player([coins(uuidOf(200, true), 1), coins(uuidOf(200), 1)]);
    const prices = item_piles.payment(seller, buyer, item);
    expect(prices.canBuy).toBe(true);
    expect(rewriteTradePrices(api(), context, seller, buyer, prices)).toBe(true);
    const paid = prices.finalPrices!.filter((e) => e.quantity);
    expect(paid.map((e) => [e.data!.uuid, e.quantity])).toEqual([[uuidOf(200, true), 1]]);
    expect(prices.buyerChange!.map((e) => [e.data!.uuid, e.quantity])).toEqual([[uuidOf(50), 1]]);
    expect(prices.cosmereDun).toBe(200);

    const { updated } = await applied(buyer, paid, true);
    expect(updated.map(state)).toEqual([['dun', 0]]);
    const { created } = await applied(seller, prices.sellerReceive!);
    expect(created.map(state)).toEqual([['dun', 1]]);
  });

  it('Item Piles sait additionner deux achats payés sans la monnaie principale', () => {
    for (const dun of [true, false]) {
      const { context, coins, uuidOf, goods, merchant, player } = world();
      const item = goods(50);
      const seller = merchant([item], { infiniteCurrencies: true });
      const buyer = player([coins(uuidOf(50, dun), 1)]);
      const prices = item_piles.payment(seller, buyer, item);
      expect(rewriteTradePrices(api(), context, seller, buyer, prices)).toBe(true);
      // Ce que fait `_updateExistingMerchantMessage` pour la carte de chat.
      const total = 2 * prices.totalCurrencyCost!;
      expect(() => item_piles.PileUtilities.getPriceArray(total, prices.finalPrices)).not.toThrow();
    }
  });

  it('un acheteur qui n’a que des dun peut acheter', () => {
    const { coins, uuidOf, goods, merchant, player } = world();
    const item = goods(10);
    const seller = merchant([item], { infiniteCurrencies: true });
    const prices = item_piles.payment(seller, player([coins(uuidOf(5, true), 2)]), item);
    expect(prices.canBuy).toBe(true);
  });
});
