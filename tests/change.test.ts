// Le calcul du changeur de sphères, hors du jeu : valeurs, stock, commission.
import { describe, expect, it } from 'vitest';
import { changeSpheres, GOALS, type Goal } from '../src/change';
import { gemRates } from '../src/currencies';
import { fullSpheres, registry } from './fixtures/currencies';

type Purse = Record<string, number>;

// Six gemmes, en plus petites pièces (chip de diamant = 1) ; les mêmes en dun.
const GEMS: Record<string, number> = {
  diamond: 1,
  garnet: 5,
  ruby: 10,
  amethyst: 25,
  sapphire: 25,
  emerald: 50,
};
const SIZES = { broam: 20, mark: 5, chip: 1 };
const coins = (prefix: string) =>
  Object.entries(GEMS)
    .flatMap(([gem, rate]) =>
      Object.entries(SIZES).map(([size, units]) => ({
        key: `${prefix}${gem}_${size}`,
        units: rate * units,
      })),
    )
    .sort((a, b) => b.units - a.units);
const charged = coins('');
const dun = coins('dun_');
const units = new Map([...charged, ...dun].map((coin) => [coin.key, coin.units]));
const value = (purse: Iterable<[string, number]>) =>
  [...purse].reduce((sum, [key, n]) => sum + n * units.get(key)!, 0);

const change = (goal: Goal, purse: Purse, stock: Purse | 'infinite' = 'infinite', fee = 0) =>
  changeSpheres({
    goal,
    purse: new Map(Object.entries(purse)),
    charged,
    dun,
    chargedKey: (key) => key.replace('dun_', ''),
    gemRate: (key) => GEMS[key.split('_')[0]!],
    reserve: stock === 'infinite' ? stock : new Map(Object.entries(stock)),
    fee,
  });
const shown = (result: ReturnType<typeof change>) =>
  result && {
    given: Object.fromEntries(result.given),
    received: Object.fromEntries(result.received),
    complete: result.complete,
  };

describe('le plus de diamants', () => {
  it('un broam de saphir contre 25 broams de diamant', () => {
    expect(shown(change('gems', { sapphire_broam: 1 }, { diamond_broam: 25 }))).toEqual({
      given: { sapphire_broam: 1 },
      received: { diamond_broam: 25 },
      complete: true,
    });
  });

  it('toute la bourse, dun comprises, en gardant ce qui convient déjà', () => {
    const purse = { sapphire_broam: 1, dun_garnet_broam: 3, diamond_mark: 10 };
    expect(shown(change('gems', purse))).toEqual({
      given: { sapphire_broam: 1, dun_garnet_broam: 3, diamond_mark: 8 },
      received: { diamond_broam: 42 },
      complete: true,
    });
  });

  it('diamants épuisés : les gemmes les moins chères d’abord', () => {
    const stock = { diamond_broam: 10, garnet_broam: 9, ruby_mark: 9, emerald_mark: 9 };
    expect(shown(change('gems', { sapphire_broam: 1 }, stock))).toEqual({
      given: { sapphire_broam: 1 },
      received: { diamond_broam: 10, garnet_broam: 3 },
      complete: false,
    });
  });

  it('stock court : le joueur garde ce qui ne peut pas être changé', () => {
    expect(shown(change('gems', { sapphire_broam: 4 }, { diamond_broam: 30 }))).toEqual({
      given: { sapphire_broam: 1 },
      received: { diamond_broam: 25 },
      complete: false,
    });
  });

  it('rien à échanger : compte impossible, ou déjà fait', () => {
    expect(change('gems', { sapphire_broam: 1 }, { diamond_broam: 10 })).toBeUndefined();
    expect(change('gems', { diamond_broam: 3 })).toBeUndefined();
    expect(change('gems', { sapphire_broam: 1, amethyst_broam: 1 }, {})).toBeUndefined();
    expect(change('gems', {})).toBeUndefined();
  });

  it('les petites tailles se regroupent', () => {
    expect(shown(change('gems', { diamond_chip: 20 }))!.received).toEqual({ diamond_broam: 1 });
  });
});

describe('le moins de sphères', () => {
  it('toute la bourse en grosses gemmes', () => {
    const purse = { sapphire_broam: 1, dun_garnet_broam: 3, diamond_mark: 10 };
    expect(shown(change('compact', purse))).toEqual({
      given: { dun_garnet_broam: 3, diamond_mark: 10 },
      received: { emerald_mark: 1, garnet_broam: 1 },
      complete: true,
    });
  });

  it('ne remue pas une bourse qui ne peut pas être plus petite', () => {
    expect(change('compact', { sapphire_broam: 1, garnet_broam: 1 })).toBeUndefined();
    expect(change('compact', { diamond_mark: 5 }, { diamond_chip: 90 })).toBeUndefined();
  });

  it('fait au mieux avec le stock, et le dit', () => {
    expect(shown(change('compact', { diamond_mark: 10 }, { diamond_broam: 2 }))).toEqual({
      given: { diamond_mark: 8 },
      received: { diamond_broam: 2 },
      complete: false,
    });
  });
});

describe('recharger', () => {
  it('les mêmes, sans toucher aux chargées', () => {
    const purse = { dun_ruby_mark: 3, dun_diamond_chip: 2, ruby_chip: 5 };
    expect(shown(change('recharge', purse))).toEqual({
      given: { dun_ruby_mark: 3, dun_diamond_chip: 2 },
      received: { ruby_mark: 3, diamond_chip: 2 },
      complete: true,
    });
    expect(change('recharge', { ruby_mark: 3 })).toBeUndefined();
  });

  it('complète avec d’autres sphères, sinon en recharge moins', () => {
    const purse = { dun_ruby_mark: 2 };
    expect(shown(change('recharge', purse, { ruby_mark: 1, garnet_mark: 2 }))).toEqual({
      given: purse,
      received: { ruby_mark: 1, garnet_mark: 2 },
      complete: false,
    });
    expect(shown(change('recharge', purse, { ruby_mark: 1, ruby_broam: 1 }))).toEqual({
      given: { dun_ruby_mark: 1 },
      received: { ruby_mark: 1 },
      complete: false,
    });
    // La même rendue d'abord bloquerait le compte : deux de 25 se font avec une de 50.
    const blocked = change('recharge', { dun_garnet_mark: 2 }, { garnet_mark: 1, ruby_mark: 1 });
    expect(Object.fromEntries(blocked!.received)).toEqual({ ruby_mark: 1 });
    expect(change('recharge', purse, {})).toBeUndefined();
  });

  it('commission retenue, arrondie en faveur du marchand ; les mêmes autant que possible', () => {
    const result = change('recharge', { dun_garnet_broam: 3 }, 'infinite', 10)!;
    expect(result.units).toEqual({ given: 300, received: 270, fee: 30 });
    expect(result.received.get('garnet_broam')).toBe(2);
    expect(change('recharge', { dun_diamond_mark: 1 }, 'infinite', 10)!.units.fee).toBe(1);
  });

  it('une dun dont il ne resterait rien n’est pas prise', () => {
    expect(change('recharge', { dun_diamond_chip: 1 }, 'infinite', 10)).toBeUndefined();
    expect(change('gems', { dun_sapphire_broam: 1 }, 'infinite', 100)).toBeUndefined();
  });

  it('une bourse démesurée n’est pas calculée', () => {
    expect(change('gems', { emerald_broam: 1_000 })).toBeUndefined();
  });
});

describe('au hasard', () => {
  it.each(GOALS)('%s : compte exact, dans les limites des deux bourses', (goal) => {
    let seed = 7;
    const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    const some = (most: number) =>
      Object.fromEntries(
        [...charged, ...dun].map(({ key }) => [key, random(4) ? 0 : random(most)]),
      );
    let done = 0;
    for (let i = 0; i < 200; i++) {
      const purse = some(4);
      const stock = some(12);
      const fee = [0, 0, 10, 37][random(4)]!;
      const result = change(goal, purse, stock, fee);
      if (!result) continue;
      done++;
      const [gives, receives] = [value(result.given), value(result.received)];
      expect(gives - receives).toBe(result.units.fee);
      expect(result.units).toMatchObject({ given: gives, received: receives });
      const dunGiven = value([...result.given].filter(([key]) => key.startsWith('dun_')));
      expect(result.units.fee).toBe(Math.ceil((dunGiven * fee) / 100));
      for (const [key, n] of result.given) {
        expect(n).toBeGreaterThan(0);
        expect(n).toBeLessThanOrEqual(purse[key]!);
        expect(result.received.has(key)).toBe(false);
      }
      for (const [key, n] of result.received) {
        expect(key).not.toMatch(/^dun_/);
        expect(n).toBeGreaterThan(0);
        expect(n).toBeLessThanOrEqual(stock[key]!);
      }
    }
    expect(done).toBeGreaterThan(100);
  });
});

describe('gemme d’une sphère', () => {
  it('lue dans l’image, vérifiée par la valeur, jamais par le nom', () => {
    const spheres = fullSpheres();
    const rates = gemRates(registry(), spheres);
    expect(rates.size).toBe(30);
    expect([...rates.values()].filter((rate) => rate === 1)).toHaveLength(3);
    const wrong = { ...spheres[0]!, img: 'icons/sphere_emerald_broam.webp' };
    const custom = { ...spheres[1]!, img: 'icons/autre.webp' };
    expect(gemRates(registry(), [wrong, custom]).size).toBe(0);
    expect(gemRates({}, spheres).size).toBe(0);
  });
});
