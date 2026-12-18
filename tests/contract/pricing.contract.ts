// Les calculs d'Item Piles dont le module dépend, exécutés depuis son code : prix d'un objet, paiement
// (`getPaymentData`) que le module réécrit, monnaies d'un acteur, montants en texte.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { priceGroupValue, valueText } from '../../src/price-display';
import { coinValues, tradeValue, type TradePriceInformation } from '../../src/currencies';
import { rewriteTradePrices, type CurrencyEntry } from '../../src/trade';
import { setup } from './setup';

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
const world = (currencyId?: 'spheres' | 'boxings') => item_piles.world(currencyId);
const api = () => item_piles.api();
const payment = (seller: object, buyer: object, item: object) =>
  item_piles.payment(seller, buyer, item);

beforeAll(async () => {
  item_piles = await setup(cache);
});
afterAll(() => vi.unstubAllGlobals());

const amounts = (entries: CurrencyEntry[] = []) =>
  entries
    .filter((entry) => entry.quantity)
    .map((entry) => [Math.round(entry.exchangeRate! * 200 * 1000) / 1000, entry.quantity]);

describe('monnaies d’un acteur', () => {
  it('une entrée par monnaie, avec son identifiant, son taux et la quantité possédée', () => {
    const { coins, uuidOf, merchant, currencies } = world();
    const owner = merchant([coins(uuidOf(20), 3)]);
    const list = api().getActorCurrencies(owner, { getAll: true });
    expect(list.map((entry) => entry.data?.uuid)).toEqual(currencies.map((c) => c.data.uuid));
    const found = list.find((entry) => entry.data?.uuid === uuidOf(20))!;
    expect(found).toMatchObject({ quantity: 3, exchangeRate: 0.1 });
    expect(list.some((entry) => entry.secondary)).toBe(false);
  });
});

describe('prix d’un objet', () => {
  it('un seul groupe en monnaie principale, que le module écrit en valeur', () => {
    const { context, goods, merchant, player } = world();
    const item = goods(12.4);
    const groups = api().getPricesForItem(item, {
      seller: merchant([item]),
      buyer: player(),
      quantity: 1,
    }) as any[];
    expect(groups).toHaveLength(1);
    expect(groups[0]).toMatchObject({ primary: true, totalCost: 0.062, baseCost: 0.062 });
    expect(priceGroupValue(groups, 200)).toBe(12.4);
    expect(valueText(context, 12.4)).toBe('12 mk 2 cp');
  });

  it('un objet gratuit est signalé comme tel', () => {
    const { goods, merchant, player } = world();
    const item = goods(0);
    const groups = api().getPricesForItem(item, {
      seller: merchant([item]),
      buyer: player(),
      quantity: 1,
    });
    expect(groups[0]).toMatchObject({ free: true });
  });
});

describe('paiement qu’Item Piles calcule puis applique', () => {
  it('a les champs que le module lit et réécrit', () => {
    const { coins, uuidOf, goods, merchant, player } = world();
    const item = goods(150);
    const prices = payment(merchant([item]), player([coins(uuidOf(200), 1)]), item);
    expect(prices).toMatchObject({ totalCurrencyCost: 0.75, primary: true, canBuy: true });
    for (const list of ['finalPrices', 'sellerReceive', 'buyerChange', 'sellerChangeGiven']) {
      expect(Array.isArray(prices[list]), list).toBe(true);
    }
    expect(prices.finalPrices!.every((entry) => entry.isCurrency && entry.data?.uuid)).toBe(true);
    expect(prices.buyerReceive[0]).toMatchObject({ quantity: 1, name: 'Objet ordinaire' });
  });

  it('réécrit par le module : la sphère de 200 donnée, 50 rendus, et la carte dit 150 mk', () => {
    const { context, coins, uuidOf, goods, merchant, player } = world();
    const item = goods(150);
    const seller = merchant([item], { infiniteCurrencies: true });
    const buyer = player([coins(uuidOf(200), 1)]);
    const prices = payment(seller, buyer, item);
    expect(rewriteTradePrices(api(), context, seller, buyer, prices)).toBe(true);
    expect(amounts(prices.finalPrices)).toEqual([[200, 1]]);
    expect(amounts(prices.sellerReceive)).toEqual([[200, 1]]);
    expect(amounts(prices.buyerChange)).toEqual([[50, 1]]);
    // Les champs d'une entrée qu'Item Piles lit pour appliquer le paiement.
    for (const entry of [...prices.finalPrices!, ...prices.buyerChange!]) {
      expect(entry).toMatchObject({ type: 'item', isCurrency: true });
      expect((entry.data as { item?: object }).item).toBeTruthy();
    }
    const value = tradeValue(
      prices as TradePriceInformation,
      coinValues(context.registry, context.index),
    );
    expect(value).toBe(150);
  });

  it('réserve limitée : le marchand ne donne que ses sphères', () => {
    const { context, coins, uuidOf, goods, merchant, player } = world();
    const item = goods(150);
    const seller = merchant([item, coins(uuidOf(20), 1)], { infiniteCurrencies: false });
    const buyer = player([coins(uuidOf(200), 1)]);
    const prices = payment(seller, buyer, item);
    rewriteTradePrices(api(), { ...context, limitedChange: true }, seller, buyer, prices);
    expect(amounts(prices.buyerChange)).toEqual([[20, 1]]);
    expect(amounts(prices.sellerChangeGiven)).toEqual([[20, 1]]);
  });

  it('vente du joueur au marchand : le marchand paie', () => {
    const { context, goods, merchant, player } = world();
    const item = goods(150);
    const seller = player([item]);
    const buyer = merchant([], {
      infiniteCurrencies: true,
      buyPriceModifier: 1,
      sellPriceModifier: 1,
    });
    const prices = payment(seller, buyer, item);
    expect(prices.canBuy).toBe(true);
    expect(rewriteTradePrices(api(), context, seller, buyer, prices)).toBe(true);
    const total = prices.finalPrices!.reduce((s, e) => s + e.exchangeRate! * e.quantity!, 0);
    expect(total).toBeCloseTo(Number(prices.totalCurrencyCost));
  });

  it('en boxings : 3 bx payés avec une pièce de 5', () => {
    const { context, coins, uuidOf, goods, merchant, player } = world('boxings');
    const item = goods(3);
    const seller = merchant([item], { infiniteCurrencies: true });
    const buyer = player([coins(uuidOf(5), 1)]);
    const prices = payment(seller, buyer, item);
    expect(rewriteTradePrices(api(), context, seller, buyer, prices)).toBe(true);
    expect(prices.finalPrices!.map((e) => e.quantity).filter(Boolean)).toEqual([1]);
    expect(prices.buyerChange!.map((e) => e.quantity)).toEqual([2]);
  });
});

describe('montants en texte', () => {
  // Ce qu'Item Piles lit d'un montant : les abréviations des monnaies, et le total en monnaie
  // principale. Les abréviations du module sont essayées en jeu par le banc.
  it('getPriceFromString lit les abréviations et rend le total', () => {
    world();
    vi.stubGlobal(
      'Roll',
      class {
        total: number;
        constructor(formula: string) {
          this.total = Number(formula);
        }
        evaluateSync() {
          return this;
        }
      },
    );
    const list = [
      { abbreviation: '{#}a', exchangeRate: 1 },
      { abbreviation: '{#}b', exchangeRate: 0.1 },
    ];
    const parsed = item_piles.PileUtilities.getPriceFromString('2a 3b', list);
    expect(parsed.overallCost).toBeCloseTo(2.3);
    expect(parsed.currencies.map((c: { quantity: number }) => c.quantity)).toEqual([2, 3]);
  });
});
