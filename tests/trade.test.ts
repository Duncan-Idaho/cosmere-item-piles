import { describe, expect, it } from 'vitest';
import { buildCurrencies } from '../src/currencies';
import type { CurrencyContext } from '../src/currency-context';
import {
  coinLabel,
  amountWarning,
  rewriteTradePrices,
  type CurrencyEntry,
  type TradeApi,
} from '../src/trade';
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

  it('rend dans l’ordre des drapeaux du marchand, pas dans celui gardé par Item Piles', () => {
    const api = stubApi(new Map([[player, new Map([[uuidOf(1), 1]])]]), merchant, true);
    const redrawn = [...world].reverse().sort((a, b) => b.exchangeRate - a.exchangeRate);
    api.getActorFlagData = () => ({
      infiniteCurrencies: true,
      overrideCurrencies: redrawn as unknown as CurrencyEntry[],
    });
    // 190 mk payés avec 200 : 10 mk rendus, une valeur que plusieurs sphères partagent.
    const prices: { buyerChange?: CurrencyEntry[] } & Record<string, unknown> = {
      totalCurrencyCost: 0.95,
      primary: true,
      canBuy: true,
      finalPrices: [],
    };
    rewriteTradePrices(api, context, merchant, player, prices);
    const first = redrawn.find((c) => c.exchangeRate === 0.05)!.data.uuid;
    expect(first).not.toBe(uuidOf(0.05));
    expect(prices.buyerChange!.map((entry) => entry.data!.uuid)).toEqual([first]);
  });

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
      [1, 0], // la monnaie principale, qu'Item Piles cherche toujours là.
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

describe('réserve limitée du marchand (option)', () => {
  const merchant = {};
  const player = {};
  const limited: CurrencyContext = { ...context, limitedChange: true };
  const owned = () =>
    new Map([
      [player, new Map([[uuidOf(1), 1]])],
      [merchant, new Map([[uuidOf(0.1), 1]])],
    ]);
  const valueOf = (entries: CurrencyEntry[]) =>
    entries.reduce((sum, e) => sum + e.exchangeRate! * e.quantity!, 0);
  const purchase = () => ({
    totalCurrencyCost: 0.75,
    primary: true,
    canBuy: true,
    finalPrices: [],
  });

  it('le marchand ne donne que ce qu’il a', () => {
    const prices = purchase();
    rewriteTradePrices(stubApi(owned(), merchant, false), limited, merchant, player, prices);
    const change = [expect.objectContaining({ quantity: 1, exchangeRate: 0.1 })];
    expect(prices).toMatchObject({
      sellerReceive: [expect.objectContaining({ quantity: 1, exchangeRate: 1 })],
      buyerChange: change,
      sellerChangeGiven: change,
    });
  });

  it('rien à rendre : le marchand garde la sphère, le joueur ne reçoit rien', () => {
    const prices = purchase();
    const wallets = new Map([[player, new Map([[uuidOf(1), 1]])]]);
    rewriteTradePrices(stubApi(wallets, merchant, false), limited, merchant, player, prices);
    expect(prices).toMatchObject({ buyerChange: [], sellerChangeGiven: [] });
  });

  it('option désactivée ou réserve infinie : toute la monnaie est rendue', () => {
    for (const [ctx, infinite] of [
      [context, false],
      [limited, true],
    ] as const) {
      const prices = purchase() as ReturnType<typeof purchase> & { buyerChange: CurrencyEntry[] };
      rewriteTradePrices(stubApi(owned(), merchant, infinite), ctx, merchant, player, prices);
      expect(valueOf(prices.buyerChange)).toBe(0.25);
    }
  });

  it('vente au marchand : la monnaie rendue par le joueur n’est pas limitée', () => {
    const prices = purchase() as ReturnType<typeof purchase> & { buyerChange: CurrencyEntry[] };
    const wallets = new Map([[merchant, new Map([[uuidOf(1), 1]])]]);
    rewriteTradePrices(stubApi(wallets, merchant, false), limited, player, merchant, prices);
    expect(valueOf(prices.buyerChange)).toBe(0.25);
  });

  it('l’alerte dit la perte exacte', () => {
    const format = { unit: 'mk', small: { value: 0.2, unit: 'cp' } };
    const localize = (key: string) => `${key} : {amount}`;
    expect(amountWarning('COSMERE_ITEM_PILES.Trade.Loss', 12.4, format, localize)).toBe(
      'COSMERE_ITEM_PILES.Trade.Loss : 12\u00a0mk\u00a02\u00a0cp',
    );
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
