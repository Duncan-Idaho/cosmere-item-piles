import { describe, expect, it } from 'vitest';
import { buildCurrencies } from '../src/currencies';
import type { CurrencyContext } from '../src/currency-context';
import { coinLabel, rewriteTradePrices, type CurrencyEntry, type TradeApi } from '../src/trade';
import { fullSpheres, registry } from './fixtures/currencies';

const context: CurrencyContext = {
  registry: registry(),
  index: fullSpheres(),
  currencyId: 'spheres',
};
const world = buildCurrencies('spheres', registry(), fullSpheres());
const uuidOf = (rate: number, color = 0) =>
  world.filter((c) => c.exchangeRate === rate)[color]!.data.uuid;

/** Doublure d'Item Piles : un marchand (réserve infinie ou non) et un joueur, avec leurs sphères. */
function stubApi(owned: Map<object, Map<string, number>>, merchant: object, infinite: boolean) {
  const api: TradeApi = {
    isItemPileMerchant: (actor) => actor === merchant,
    getActorFlagData: () => ({ infiniteCurrencies: infinite }),
    getPricesForItem: () => [],
    getActorCurrencies: (actor) =>
      world.map((c): CurrencyEntry => ({
        ...c,
        quantity: owned.get(actor)?.get(c.data.uuid) ?? 0,
        data: { ...c.data, item: { owner: actor === merchant ? 'marchand' : 'joueur' } },
      })),
  };
  return api;
}

describe('paiement réécrit avant qu’Item Piles ne l’applique', () => {
  const merchant = {};
  const player = {};

  it('achat de 150 mk avec une sphère de 200 et des petites : la 200, 50 rendus', () => {
    const owned = new Map([
      [
        player,
        new Map([
          [uuidOf(1), 1],
          [uuidOf(0.005), 30],
        ]),
      ],
    ]);
    const prices = { totalCurrencyCost: 0.75, primary: true, canBuy: true, finalPrices: [] };
    expect(
      rewriteTradePrices(stubApi(owned, merchant, true), context, merchant, player, prices),
    ).toBe(true);
    expect(prices.finalPrices).toEqual([
      expect.objectContaining({
        quantity: 1,
        isCurrency: true,
        data: expect.objectContaining({ uuid: uuidOf(1), item: { owner: 'joueur' } }),
      }),
    ]);
    expect(prices).toMatchObject({
      sellerReceive: [expect.objectContaining({ quantity: 1 })],
      buyerChange: [
        expect.objectContaining({
          quantity: 1,
          data: expect.objectContaining({ uuid: uuidOf(0.25), item: { owner: 'marchand' } }),
        }),
      ],
      // Réserve limitée sans la sphère : rien n'est retiré au marchand, la monnaie est créée.
      sellerChangeGiven: [expect.objectContaining({ quantity: 0 })],
    });
  });

  it('vente de 150 mk à un marchand à réserve infinie : 2 sphères', () => {
    const prices = { totalCurrencyCost: 0.75, primary: true, canBuy: true, finalPrices: [] };
    rewriteTradePrices(stubApi(new Map(), merchant, true), context, player, merchant, prices);
    expect(
      (prices.finalPrices as CurrencyEntry[]).map((e) => [e.exchangeRate, e.quantity]),
    ).toEqual([
      [0.5, 1],
      [0.25, 1],
    ]);
  });

  it('laisse Item Piles faire quand il refuse l’échange ou avec d’autres prix', () => {
    const api = stubApi(new Map(), merchant, true);
    const refused = { totalCurrencyCost: 0.75, primary: true, canBuy: false };
    expect(rewriteTradePrices(api, context, player, merchant, refused)).toBe(false);
    const other = {
      totalCurrencyCost: 0.75,
      primary: true,
      canBuy: true,
      finalPrices: [{ quantity: 2, isCurrency: false }],
    };
    expect(rewriteTradePrices(api, context, player, merchant, other)).toBe(false);
  });
});

describe('libellés des sphères dans la fenêtre de confirmation', () => {
  const format = { unit: 'mk', small: { value: 0.2, unit: 'cp' } };

  it('donne la valeur de la ligne entre parenthèses', () => {
    expect(coinLabel('Sphère A', 1, 200, format)).toBe('1 Sphère A (200\u00a0mk)');
    expect(coinLabel('Sphère B', 30, 1, format)).toBe('30 Sphère B (30\u00a0mk)');
    expect(coinLabel('Sphère C', 3, 0.2, format)).toBe('3 Sphère C (3\u00a0cp)');
    expect(coinLabel('Sphère D', 1, 12.4, format)).toBe('1 Sphère D (12\u00a0mk\u00a02\u00a0cp)');
  });

  it('sans valeur ni format, le nom seul', () => {
    expect(coinLabel('Sphère A', 1, undefined, format)).toBe('1 Sphère A');
    expect(coinLabel('Sphère A', 1, 200, undefined)).toBe('1 Sphère A');
  });
});
