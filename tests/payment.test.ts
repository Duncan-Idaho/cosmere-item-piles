import { describe, expect, it } from 'vitest';
import { buildCurrencies, coinValues, shuffleCurrencies } from '../src/currencies';
import { realisticPayment, type Holdings, type PaymentCoin } from '../src/payment';
import { fullSpheres, registry } from './fixtures/currencies';

// La monnaie complète du système : 30 sphères, 12 valeurs. Unités : la sphère de 0,2 mk.
const currencies = buildCurrencies('spheres', registry(), fullSpheres());
const values = coinValues(registry(), fullSpheres());
const toCoins = (list: typeof currencies): PaymentCoin[] =>
  list.map((c) => ({ key: c.data.uuid, units: Math.round(values.get(c.data.uuid)! / 0.2) }));
const coins = toCoins(currencies);
const ofValue = (mk: number) => coins.filter((c) => c.units === Math.round(mk / 0.2));
const one = (mk: number, color = 0) => ofValue(mk)[color]!.key;
const mk = (value: number) => Math.round(value / 0.2);
/** Les pièces par valeur (couleurs confondues), de la plus forte à la plus faible. */
function asValues(map: Map<string, number>): number[][] {
  const byValue = new Map<number, number>();
  for (const [key, n] of map) {
    const value = values.get(key)!;
    byValue.set(value, (byValue.get(value) ?? 0) + n);
  }
  return [...byValue].sort((a, b) => b[0] - a[0]);
}
const wallet = (...entries: [string, number][]): Holdings => new Map(entries);

const pay = (price: number, payer: Holdings, receiver: Holdings = 'infinite', list = coins) =>
  realisticPayment({ price: mk(price), coins: list, payer, receiver });

describe('sphères échangées pour un prix', () => {
  it('vente de 150 mk à un marchand à réserve infinie : 2 sphères, pas 150', () => {
    const payment = pay(150, 'infinite')!;
    expect(asValues(payment.given)).toEqual([
      [100, 1],
      [50, 1],
    ]);
    expect(payment.change.size).toBe(0);
  });

  it('achat de 150 mk avec une sphère de 200 : la donne, reçoit 50 en une sphère', () => {
    const payment = pay(150, wallet([one(200), 1]))!;
    expect(asValues(payment.given)).toEqual([[200, 1]]);
    expect(asValues(payment.change)).toEqual([[50, 1]]);
  });

  it('avec deux sphères de 100 : les donne, reçoit 50', () => {
    const payment = pay(150, wallet([one(100, 0), 1], [one(100, 1), 1]))!;
    expect(asValues(payment.given)).toEqual([[100, 2]]);
    expect(asValues(payment.change)).toEqual([[50, 1]]);
  });

  it('avec une 200 et 30 petites : donne la 200 et garde ses petites', () => {
    const payment = pay(150, wallet([one(200), 1], [one(1), 30]))!;
    expect(asValues(payment.given)).toEqual([[200, 1]]);
    expect(asValues(payment.change)).toEqual([[50, 1]]);
  });

  it('avec une 100 de n’importe quelle couleur et 60 petites : le compte juste', () => {
    const payment = pay(150, wallet([one(100, 1), 1], [one(1, 2), 60]))!;
    expect(new Map(payment.given)).toEqual(
      new Map([
        [one(100, 1), 1],
        [one(1, 2), 50],
      ]),
    );
    expect(payment.change.size).toBe(0);
  });

  it('avec une 200 et 200 petites : donne la 200 plutôt que de compter 150 petites', () => {
    const payment = pay(150, wallet([one(200), 1], [one(1), 200]))!;
    expect(asValues(payment.given)).toEqual([[200, 1]]);
  });

  it('avec seulement des sphères de 1 mk : 150', () => {
    expect(asValues(pay(150, wallet([one(1), 200]))!.given)).toEqual([[1, 150]]);
  });

  it('12 mk 2 cp avec une sphère de 20 : rend 7 mk 3 cp en plus grosses sphères', () => {
    const payment = pay(12.4, wallet([one(20), 1]))!;
    expect(asValues(payment.given)).toEqual([[20, 1]]);
    expect(asValues(payment.change)).toEqual([
      [5, 1],
      [2, 1],
      [0.2, 3],
    ]);
  });

  it('ne peut pas payer : rien', () => {
    expect(pay(150, wallet([one(100), 1]))).toBeUndefined();
    expect(pay(150, wallet())).toBeUndefined();
  });

  it('prix nul : rien n’est échangé', () => {
    expect(pay(0, wallet())).toEqual({ given: new Map(), change: new Map() });
  });
});

describe('monnaie rendue', () => {
  it('à valeur égale, la première sphère de la liste du marchand, qui varie d’un mélange à l’autre', () => {
    const seen = new Set<string>();
    for (let seed = 1; seed <= 30; seed++) {
      let state = seed;
      const random = () => ((state = (state * 16807) % 2147483647) - 1) / 2147483646;
      const list = toCoins(shuffleCurrencies(currencies, random));
      const payment = pay(175, wallet([one(200), 1]), 'infinite', list)!;
      const first25 = list.find((c) => c.units === mk(25))!.key;
      expect([...payment.change]).toEqual([[first25, 1]]);
      seen.add(first25);
    }
    expect(seen.size).toBe(2);
  });

  it('un marchand à réserve limitée rend ce qu’il a, à valeur égale', () => {
    const payment = pay(175, wallet([one(200), 1]), wallet([one(25, 1), 3]))!;
    expect([...payment.change]).toEqual([[one(25, 1), 1]]);
  });

  it('un marchand sans la monnaie la rend quand même, comme Item Piles', () => {
    const payment = pay(175, wallet([one(200), 1]), wallet())!;
    expect(asValues(payment.change)).toEqual([[25, 1]]);
  });
});

describe('monnaie rendue limitée à la réserve du marchand', () => {
  const strict = (price: number, payer: Holdings, receiver: Holdings) =>
    realisticPayment({
      price: mk(price),
      coins,
      payer,
      receiver,
      limitChange: true,
    })!;

  it('sans la monnaie : ne rend rien, la perte est exacte', () => {
    const payment = strict(150, wallet([one(200), 1]), wallet());
    expect(asValues(payment.given)).toEqual([[200, 1]]);
    expect(payment.change.size).toBe(0);
    expect(payment.lost).toBe(mk(50));
  });

  it('une partie de la monnaie : rend ce qu’il a, sans rien créer', () => {
    const payment = strict(150, wallet([one(200), 1]), wallet([one(20), 2], [one(1), 3]));
    expect(asValues(payment.change)).toEqual([
      [20, 2],
      [1, 3],
    ]);
    expect(payment.lost).toBe(mk(7));
  });

  it('rend tout quand c’est possible, même sans commencer par la plus grosse', () => {
    const payment = strict(170, wallet([one(200), 1]), wallet([one(25), 1], [one(10), 3]));
    expect(asValues(payment.change)).toEqual([[10, 3]]);
    expect(payment.lost).toBeUndefined();
  });

  it('à nombre égal de sphères, les plus grosses d’abord', () => {
    const payment = strict(
      170,
      wallet([one(200), 1]),
      wallet([one(25), 1], [one(20), 1], [one(10), 1], [one(5), 1]),
    );
    expect(asValues(payment.change)).toEqual([
      [25, 1],
      [5, 1],
    ]);
  });

  it('à valeur égale, les couleurs dans l’ordre de la liste, et seulement celles possédées', () => {
    const payment = strict(150, wallet([one(200), 1]), wallet([one(25, 1), 2]));
    expect([...payment.change]).toEqual([[one(25, 1), 2]]);
  });

  it('préfère le compte juste à une grosse sphère avec perte', () => {
    const payment = strict(150, wallet([one(200), 1], [one(1), 150]), wallet());
    expect(asValues(payment.given)).toEqual([[1, 150]]);
    expect(payment.lost).toBeUndefined();
  });

  it('choisit la façon de payer qui perd le moins', () => {
    const payment = strict(150, wallet([one(200), 1], [one(100), 1], [one(20), 3]), wallet());
    expect(asValues(payment.given)).toEqual([
      [100, 1],
      [20, 3],
    ]);
    expect(payment.lost).toBe(mk(10));
  });

  it('marchand à réserve infinie : jamais de perte', () => {
    const payment = strict(150, wallet([one(200), 1]), 'infinite');
    expect(asValues(payment.change)).toEqual([[50, 1]]);
    expect(payment.lost).toBeUndefined();
  });
});
