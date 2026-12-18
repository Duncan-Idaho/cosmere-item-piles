import { describe, expect, it } from 'vitest';
import { exchangeDun, spherePayment, type PaymentCoin } from '../src/payment';

// Valeurs en plus petites pièces. `c` : chargée, `d` : la même, dun.
const units = [200, 50, 10, 5, 1];
const charged: PaymentCoin[] = units.map((u) => ({ key: `c${u}`, units: u }));
const dun: PaymentCoin[] = units.map((u) => ({ key: `d${u}`, units: u }));
const owns = (coins: Record<string, number>) => new Map(Object.entries(coins));
const value = (coins: Map<string, number>, state = '') =>
  [...coins].reduce((sum, [k, n]) => sum + (k.startsWith(state) ? n * Number(k.slice(1)) : 0), 0);

const pay = (price: number, purse: Record<string, number>, options = {}) => {
  const payment = spherePayment({
    price,
    charged,
    dun,
    payer: owns(purse),
    receiver: 'infinite',
    ...options,
  });
  return (
    payment && {
      given: Object.fromEntries(payment.given),
      change: Object.fromEntries(payment.change),
      ...(payment.lost && { lost: payment.lost }),
      ...(payment.fee && { fee: payment.fee }),
      ...(payment.short && { short: true }),
    }
  );
};

describe('paiement sans commission : les dun d’abord', () => {
  it('paie tout en dun si elles suffisent, même avec l’appoint en chargées', () => {
    expect(pay(50, { c50: 1, d50: 1 })).toEqual({ given: { d50: 1 }, change: {} });
  });

  it('rend en chargées la monnaie d’un paiement en dun', () => {
    expect(pay(40, { d50: 1 })).toEqual({ given: { d50: 1 }, change: { c10: 1 } });
  });

  it('donne toutes les dun puis complète en chargées', () => {
    expect(pay(60, { d10: 1, c50: 1, c200: 1 })).toEqual({
      given: { d10: 1, c50: 1 },
      change: {},
    });
  });

  it('refuse si les deux ensemble ne suffisent pas', () => {
    expect(pay(100, { d50: 1, c10: 1 })).toBeUndefined();
  });

  it('réserve limitée : rend ses chargées, puis ses dun, avant de faire perdre', () => {
    const limited = (receiver: Record<string, number>) =>
      pay(40, { d50: 1 }, { receiver: owns(receiver), limitChange: true });
    expect(limited({ c5: 2, d10: 1 })).toEqual({ given: { d50: 1 }, change: { c5: 2 } });
    expect(limited({ d10: 1 })).toEqual({ given: { d50: 1 }, change: { d10: 1 } });
    expect(limited({ c5: 1 })).toEqual({ given: { d50: 1 }, change: { c5: 1 }, lost: 5 });
  });

  it('une même pièce n’est pas donnée et rendue à la fois', () => {
    // Toutes les dun puis la 200 : il revient 150 + 10, dont une dun de 10 que le marchand a déjà.
    const options = { receiver: owns({ c50: 3, d10: 4 }), limitChange: true };
    const payment = pay(50, { d10: 1, c200: 1 }, options)!;
    expect(payment).toEqual({ given: { c200: 1 }, change: { c50: 3 } });
  });

  it('réserve limitée : ne fait pas perdre de monnaie pour écouler des dun', () => {
    const options = { receiver: owns({}), limitChange: true };
    expect(pay(40, { d50: 1, c10: 4 }, options)).toEqual({ given: { c10: 4 }, change: {} });
  });
});

describe('paiement chez un marchand à commission : les chargées d’abord', () => {
  const fee = { fee: 10 };

  it('ne touche pas aux dun si les chargées suffisent', () => {
    expect(pay(50, { d50: 1, c200: 1 }, fee)).toEqual({ given: { c200: 1 }, change: { c50: 3 } });
  });

  it('complète en dun à leur valeur moins la commission, monnaie rendue en dun', () => {
    // Il manque 90, qui en coûtent 100 en dun.
    expect(pay(100, { c10: 1, d50: 2 }, fee)).toEqual({
      given: { c10: 1, d50: 2 },
      change: {},
      fee: 10,
    });
    // 45 coûtent 50 en dun ; le reste de la 200 revient en dun.
    expect(pay(45, { d200: 1 }, fee)).toEqual({
      given: { d200: 1 },
      change: { d50: 3 },
      fee: 5,
    });
  });

  it('un petit achat n’échange pas une grosse dun contre des chargées', () => {
    const payment = spherePayment({
      price: 1,
      charged,
      dun,
      payer: owns({ d200: 1 }),
      receiver: 'infinite',
      fee: 10,
    })!;
    expect(value(payment.change, 'c')).toBe(0);
    expect(payment.fee).toBe(1); // arrondie à la plus petite pièce, en faveur du marchand.
  });

  it('dit que les dun ne suffisent pas une fois la commission retenue', () => {
    expect(pay(50, { d50: 1 }, fee)).toEqual({ given: {}, change: {}, short: true });
    expect(pay(50, { d50: 1 }, { fee: 100 })).toMatchObject({ short: true });
    expect(pay(50, { d10: 1 }, fee)).toBeUndefined(); // ne suffisait déjà pas.
  });
});

describe('autres payeurs', () => {
  it('un marchand paie d’abord en chargées', () => {
    expect(pay(50, { d50: 1, c50: 1 }, { dunFirst: false })).toEqual({
      given: { c50: 1 },
      change: {},
    });
    expect(pay(50, { d50: 1 }, { dunFirst: false })).toEqual({ given: { d50: 1 }, change: {} });
  });

  it('une réserve infinie ne donne que des chargées', () => {
    expect(pay(60, {}, { payer: 'infinite' })).toEqual({ given: { c50: 1, c10: 1 }, change: {} });
  });

  it('sans monnaie dun, le paiement d’avant', () => {
    expect(pay(50, { c200: 1, c10: 5 }, { dun: [] })).toEqual({
      given: { c200: 1 },
      change: { c50: 3 },
    });
  });

  it('quel que soit le porte-monnaie, le compte est juste', () => {
    const purses: Record<string, number>[] = [
      { d200: 1, d10: 3, c50: 2, c1: 7 },
      { d1: 9, d5: 2, c10: 4, c200: 1 },
      { d50: 2, c5: 3 },
    ];
    for (const purse of purses) {
      for (const percent of [0, 7, 50]) {
        for (let price = 1; price <= 130; price++) {
          const payment = spherePayment({
            price,
            charged,
            dun,
            payer: owns(purse),
            receiver: 'infinite',
            fee: percent,
          });
          if (!payment || payment.short) continue;
          const spent = value(payment.given) - value(payment.change);
          expect(spent, `${price} à ${percent} %`).toBe(price + (payment.fee ?? 0));
          for (const [key, n] of payment.given) {
            expect(n).toBeLessThanOrEqual(owns(purse).get(key)!);
          }
        }
      }
    }
  });
});

describe('échange de dun contre des chargées', () => {
  const swap = (
    given: Record<string, number>,
    reserve: Record<string, number> | 'infinite',
    percent = 0,
  ) => {
    const result = exchangeDun({
      given: owns(given),
      charged,
      dun,
      chargedKey: (key) => key.replace('d', 'c'),
      reserve: reserve === 'infinite' ? reserve : owns(reserve),
      fee: percent,
    });
    return (
      result && {
        received: Object.fromEntries(result.received),
        given: result.units.given,
        fee: result.units.fee,
      }
    );
  };

  it('sans commission, une pour une : les mêmes sphères', () => {
    expect(swap({ d10: 3, d1: 2 }, 'infinite')).toEqual({
      received: { c10: 3, c1: 2 },
      given: 32,
      fee: 0,
    });
  });

  it('complète avec d’autres sphères de même valeur quand le marchand n’a pas les mêmes', () => {
    expect(swap({ d10: 2 }, { c10: 1, c5: 2 })?.received).toEqual({ c10: 1, c5: 2 });
    // La même 5 rendue d'abord bloquerait le compte : 10 se fait avec la 10.
    expect(swap({ d5: 2 }, { c5: 1, c10: 1 })?.received).toEqual({ c10: 1 });
  });

  it('refuse au-delà du stock de chargées', () => {
    expect(swap({ d50: 1 }, { c10: 4, d50: 9 })).toBeUndefined();
    expect(swap({ d5: 1 }, { c10: 4 })).toBeUndefined();
  });

  it('avec une commission, arrondie en faveur du marchand', () => {
    expect(swap({ d50: 2 }, 'infinite', 10)).toEqual({
      received: { c50: 1, c10: 4 },
      given: 100,
      fee: 10,
    });
    expect(swap({ d5: 1 }, 'infinite', 10)).toMatchObject({ received: { c1: 4 }, fee: 1 });
    expect(swap({ d1: 1 }, 'infinite', 10)).toBeUndefined(); // rien à rendre.
    expect(swap({ d50: 1 }, 'infinite', 100)).toBeUndefined();
  });

  it('rien donné, rien échangé', () => {
    expect(swap({}, 'infinite')).toBeUndefined();
  });
});
