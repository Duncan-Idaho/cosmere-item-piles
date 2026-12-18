import { describe, expect, it } from 'vitest';
import { rewriteTradePrices, tradePayment, type CurrencyEntry } from '../src/trade';
import { stubApi, world, type Wallets } from './fixtures/trade';

// Les échanges en Mistborn : boxings de 100, 5, 1, 0,5, 0,1 (deux métaux) et 0,05 bx.
const { context, currencies, uuidOf } = world('boxings');
const merchant = {};
const player = {};
const byValue = (entries: CurrencyEntry[]) =>
  entries.map((e) => [Math.round(e.exchangeRate! * 10000) / 100, e.quantity]);
const trade = (total: number, owned: Wallets) => {
  const prices = { totalCurrencyCost: total, primary: true, canBuy: true, finalPrices: [] };
  const done = rewriteTradePrices(
    stubApi(currencies, owned, merchant, true),
    context,
    merchant,
    player,
    prices,
  );
  return { done, prices: prices as Record<string, unknown> & typeof prices };
};
const wallet = (...coins: [string, number][]): Wallets => new Map([[player, new Map(coins)]]);

// La monnaie principale est toujours listée, au besoin en zéro exemplaire : elle n'est pas payée.
const paid = (entries: unknown) => (entries as CurrencyEntry[]).filter((entry) => entry.quantity);

describe('échange avec un marchand en boxings', () => {
  it('achat de 3 bx avec une pièce de 5 : la donne, reçoit 2 pièces de 1', () => {
    const { done, prices } = trade(0.03, wallet([uuidOf(5), 1]));
    expect(done).toBe(true);
    expect(byValue(paid(prices.finalPrices))).toEqual([[5, 1]]);
    expect(byValue(prices.buyerChange as CurrencyEntry[])).toEqual([[1, 2]]);
  });

  it('paie le compte juste avec les plus petites pièces', () => {
    const { prices } = trade(0.0015, wallet([uuidOf(0.1), 1], [uuidOf(0.05), 3], [uuidOf(100), 1]));
    expect(byValue(paid(prices.finalPrices)).sort()).toEqual([
      [0.05, 1],
      [0.1, 1],
    ]);
    expect(prices.buyerChange).toEqual([]);
  });

  it('les deux métaux de même valeur se complètent', () => {
    const { prices } = trade(0.002, wallet([uuidOf(0.1, 0), 1], [uuidOf(0.1, 1), 1]));
    expect(paid(prices.finalPrices).map((e) => e.quantity)).toEqual([1, 1]);
  });

  it('pas assez d’argent : Item Piles garde la main', () => {
    const { done, prices } = trade(0.5, wallet([uuidOf(5), 1]));
    expect(done).toBe(false);
    expect(prices.finalPrices).toEqual([]);
  });

  it('réserve limitée : le marchand ne rend que ses pièces et la perte est connue', () => {
    const owned = wallet([uuidOf(5), 1]);
    owned.set(merchant, new Map([[uuidOf(1), 1]]));
    const api = stubApi(currencies, owned, merchant, false);
    const payment = tradePayment(api, { ...context, limitedChange: true }, merchant, player, 0.03)!;
    expect([...payment.change]).toEqual([[uuidOf(1), 1]]);
    expect(payment.lost).toBe(20); // 1 bx, en pièces de 0,05.
  });

  it('une monnaie que le compendium ne connaît pas laisse Item Piles faire', () => {
    const custom = [...currencies, { ...currencies[0]!, data: { uuid: 'Item.a-moi' } }];
    const api = stubApi(custom, wallet([uuidOf(5), 1]), merchant, true);
    expect(tradePayment(api, context, merchant, player, 0.03)).toBeUndefined();
  });
});
