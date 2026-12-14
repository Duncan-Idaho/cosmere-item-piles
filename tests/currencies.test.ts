import { describe, expect, it } from 'vitest';
import {
  availableCurrencies,
  baseValue,
  buildCurrencies,
  chooseCurrency,
  coinValues,
  currenciesAreStale,
  formatValue,
  isShuffleOf,
  makeCostTransformer,
  primaryBaseValue,
  shuffleCurrencies,
  tradeValue,
  valueFormat,
  type ItemPilesCurrency,
} from '../src/currencies';
import { boxingsOnlyIndex, fullSpheres, index, registry } from './fixtures/currencies';
import { payment } from './fixtures/item-piles-payment';

const rates = (currencies: ItemPilesCurrency[]) => currencies.map((c) => c.exchangeRate);
const localize = (key: string) => (key === 'COSMERE_ITEM_PILES.Units.chip' ? 'cp' : key);

/** Générateur pseudo-aléatoire à graine (mulberry32) : des mélanges reproductibles. */
function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('monnaies lues dans le registre du système', () => {
  it('dans un monde à sphères : la plus petite pièce est la principale, les autres en multiples', () => {
    const currencies = buildCurrencies('spheres', registry(), index());

    expect(rates(currencies)).toEqual([200, 100, 50, 25, 20, 10, 5, 5, 1]);
    expect(currencies.map((c) => c.primary)).toEqual([...Array(8).fill(false), true]);
    for (const currency of currencies) {
      expect(currency).toMatchObject({ type: 'item' });
      expect(currency.data.uuid).toMatch(/^Compendium\.cosmere-rpg\.items\.Item\.coin\d{12}$/);
    }
    expect(primaryBaseValue('spheres', registry(), index())).toBe(0.2);
  });

  it('dans un monde à pièces : les fractions de la base deviennent des taux entiers', () => {
    const currencies = buildCurrencies('boxings', registry(), index());

    expect(rates(currencies)).toEqual([2000, 100, 20, 10, 2, 2, 1]);
    expect(currencies.at(-1)?.primary).toBe(true);
    expect(primaryBaseValue('boxings', registry(), index())).toBe(0.05);
  });

  it('monnaies complètes du système : 30 pièces, 12 valeurs, toutes multiples entiers de la plus petite', () => {
    const currencies = buildCurrencies('spheres', registry(), fullSpheres());
    expect(currencies).toHaveLength(30);
    expect([...new Set(rates(currencies))]).toEqual([
      1000, 500, 250, 200, 125, 100, 50, 25, 20, 10, 5, 1,
    ]);
    expect(currencies.every((c) => Number.isInteger(c.exchangeRate))).toBe(true);
  });

  it('reconnaît les objets de monnaie par leurs identifiants, jamais par leur nom', () => {
    const entries = index().map((entry) => ({ ...entry, name: 'Même nom pour tous' }));
    const uuids = buildCurrencies('spheres', registry(), entries).map((c) => c.data.uuid);
    expect(uuids).toEqual(buildCurrencies('spheres', registry(), index()).map((c) => c.data.uuid));
    expect(uuids.some((uuid) => uuid.includes('plain'))).toBe(false);
  });

  it('garde l’UUID de l’index quand il est fourni', () => {
    const [entry] = index();
    const currencies = buildCurrencies('spheres', registry(), [
      { ...entry!, uuid: 'Compendium.ailleurs.Item.x' },
    ]);
    expect(currencies[0]?.data.uuid).toBe('Compendium.ailleurs.Item.x');
  });

  it('ne donne aucune monnaie pour une monnaie inconnue ou sans objet', () => {
    expect(buildCurrencies(undefined, registry(), index())).toEqual([]);
    expect(buildCurrencies('inconnue', registry(), index())).toEqual([]);
    expect(buildCurrencies('spheres', registry(), boxingsOnlyIndex())).toEqual([]);
  });
});

describe('écriture des valeurs', () => {
  const spheres = valueFormat('spheres', registry(), index(), localize)!;

  it('écrit les marques et les petites pièces : « 150 mk », « 12 mk 2 cp »', () => {
    expect(spheres).toEqual({ unit: 'mk', small: { value: 0.2, unit: 'cp' } });
    expect(formatValue(150, spheres)).toBe('150 mk');
    expect(formatValue(12.4, spheres)).toBe('12 mk 2 cp');
    expect(formatValue(0.4, spheres)).toBe('2 cp');
    expect(formatValue(0.6000000000000001, spheres)).toBe('3 cp');
    expect(formatValue(0, spheres)).toBe('0 mk');
  });

  it('écrit en décimales de la base sans abréviation pour la plus petite pièce', () => {
    expect(valueFormat('spheres', registry(), index())).toEqual({ unit: 'mk' });
    const boxings = valueFormat('boxings', registry(), index(), localize)!;
    expect(boxings).toEqual({ unit: 'bx' });
    expect(formatValue(0.25, boxings)).toBe('0.25 bx');
  });

  it('retire les symboles de l’unité du registre', () => {
    const symbol = registry();
    symbol.spheres!.denominations.primary[0]!.unit = 'mk ●';
    expect(valueFormat('spheres', symbol, index())?.unit).toBe('mk');
  });

  it('abrège chaque pièce par sa valeur, jamais par le nom d’une couleur', () => {
    const currencies = buildCurrencies('spheres', registry(), index(), localize);
    expect(currencies.map((c) => c.abbreviation)).toEqual([
      '{#} × 40 mk',
      '{#} × 20 mk',
      '{#} × 10 mk',
      '{#} × 5 mk',
      '{#} × 4 mk',
      '{#} × 2 mk',
      '{#} × 1 mk',
      '{#} × 1 mk',
      '{#} × 1 cp',
    ]);
  });

  it('garde le nom de l’objet si la monnaie n’a pas d’unité', () => {
    const noUnit = registry();
    delete noUnit.spheres!.denominations.primary[0]!.unit;
    expect(buildCurrencies('spheres', noUnit, index())[0]?.abbreviation).toBe('{#} Objet 9');
  });
});

describe('choix de la monnaie selon le monde', () => {
  it('liste les monnaies du registre qui ont des objets dans le compendium', () => {
    expect(availableCurrencies(registry(), index())).toEqual(['spheres', 'boxings']);
    expect(availableCurrencies(registry(), boxingsOnlyIndex())).toEqual(['boxings']);
  });

  it('suit le réglage du MJ quand la monnaie choisie est possible', () => {
    expect(chooseCurrency('boxings', ['spheres', 'boxings'])).toBe('boxings');
    expect(chooseCurrency('spheres', ['spheres', 'boxings'], { boxings: 9 })).toBe('spheres');
  });

  it('prend la seule monnaie possible, quel que soit le réglage', () => {
    expect(chooseCurrency('spheres', ['boxings'])).toBe('boxings');
    expect(chooseCurrency('auto', ['boxings'])).toBe('boxings');
  });

  it('en automatique, prend la monnaie la plus présente dans le monde, puis l’ordre du registre', () => {
    expect(chooseCurrency('auto', ['spheres', 'boxings'], { boxings: 3, spheres: 1 })).toBe(
      'boxings',
    );
    expect(chooseCurrency('auto', ['spheres', 'boxings'], { boxings: 2, spheres: 2 })).toBe(
      'spheres',
    );
    expect(chooseCurrency(undefined, ['spheres', 'boxings'])).toBe('spheres');
    expect(chooseCurrency('auto', [])).toBeUndefined();
  });
});

describe('prix convertis en monnaie principale', () => {
  const cost = makeCostTransformer(registry, () => 0.2);
  const item = (price: object) => ({ system: { price } });
  const marks = (value: number) =>
    item({ value, currency: 'spheres', denomination: { primary: 'mark' } });

  it('convertit une dénomination primaire et secondaire comme le système', () => {
    const price = {
      value: 3,
      currency: 'spheres',
      denomination: { primary: 'broam', secondary: 'ruby' },
    };
    expect(baseValue(price, registry())).toBe(120);
    expect(cost(item(price))).toBe(600);
    expect(cost(item({ ...price, value: 7, denomination: { primary: 'chip' } }))).toBe(7);
    expect(cost(marks(150))).toBe(750);
  });

  it('arrondit au cp supérieur : 0,1 mk coûte 1 cp, 0,5 mk passe à 0,6 mk', () => {
    expect(cost(marks(0.1))).toBe(1);
    expect(cost(marks(0.5))).toBe(3);
    expect(cost(marks(0.6))).toBe(3);
    expect(cost(marks(0))).toBe(0);
  });

  it('prend la valeur telle quelle sans monnaie ni dénomination connue', () => {
    const plain = makeCostTransformer(registry);
    expect(plain(item({ value: 12, currency: 'none', denomination: { primary: 'none' } }))).toBe(
      12,
    );
    expect(plain(item({ value: 12, currency: 'inconnue' }))).toBe(12);
    expect(plain({})).toBe(0);
    expect(plain(undefined)).toBe(0);
  });
});

describe('réécriture des monnaies des mondes existants', () => {
  const target = buildCurrencies('spheres', registry(), index());
  const managed = [...target, ...buildCurrencies('boxings', registry(), index())];

  it('réécrit les monnaies réglées par la version précédente (principale à 1 mk)', () => {
    const previous = target.map((c) => ({
      ...c,
      exchangeRate: c.exchangeRate / 5,
      primary: c.data.uuid === target[6]!.data.uuid,
    }));
    expect(currenciesAreStale(previous, target, managed)).toBe(true);
  });

  it('réécrit des monnaies vides ou d’une autre monnaie', () => {
    expect(currenciesAreStale([], target, managed)).toBe(true);
    expect(
      currenciesAreStale(buildCurrencies('boxings', registry(), index()), target, managed),
    ).toBe(true);
  });

  it('laisse des monnaies à jour, ou que le MJ a changées', () => {
    expect(currenciesAreStale(target, target, managed)).toBe(false);
    expect(currenciesAreStale(target.slice(0, 3), target, managed)).toBe(false);
    expect(currenciesAreStale([...target, { data: { uuid: 'Item.du-mj' } }], target, managed)).toBe(
      false,
    );
    expect(currenciesAreStale([], [], managed)).toBe(false);
  });
});

describe('mélange des pièces de même valeur', () => {
  const currencies = buildCurrencies('spheres', registry(), fullSpheres());

  it('est reproductible avec la même graine, et ne mélange qu’à valeur égale', () => {
    const a = shuffleCurrencies(currencies, seeded(1));
    expect(shuffleCurrencies(currencies, seeded(1))).toEqual(a);
    expect(rates(a)).toEqual(rates(currencies));
    expect(a.filter((c) => c.primary)).toEqual([a.at(-1)]);
    expect(isShuffleOf(a, currencies)).toBe(true);
  });

  it('varie d’un mélange à l’autre', () => {
    const firstOf = (seed: number, rate: number) =>
      shuffleCurrencies(currencies, seeded(seed)).find((c) => c.exchangeRate === rate)!.data.uuid;
    for (const rate of [500, 100, 50, 25, 5]) {
      const seen = new Set(Array.from({ length: 40 }, (_, seed) => firstOf(seed, rate)));
      expect(seen.size).toBeGreaterThan(1);
    }
  });

  it('reconnaît une liste que le MJ a configurée lui-même', () => {
    expect(isShuffleOf(currencies.slice(1), currencies)).toBe(false);
    expect(isShuffleOf([...currencies].reverse(), currencies)).toBe(false);
    const other = currencies.map((c, i) => (i ? c : { ...c, exchangeRate: 3 }));
    expect(isShuffleOf(other, currencies)).toBe(false);
    expect(isShuffleOf([], [])).toBe(false);
  });
});

describe('échanges avec un marchand (calculs d’Item Piles 3.3.4)', () => {
  const currencies = buildCurrencies('spheres', registry(), fullSpheres());
  const values = coinValues(registry(), fullSpheres());
  const uuidsOf = (value: number) =>
    currencies.filter((c) => values.get(c.data.uuid) === value).map((c) => c.data.uuid);
  const one = (value: number) => uuidsOf(value)[0]!;
  const price150 = makeCostTransformer(
    registry,
    () => 0.2,
  )({
    system: { price: { value: 150, currency: 'spheres', denomination: { primary: 'mark' } } },
  });
  const asValues = (coins: Map<string, number>) =>
    [...coins].map(([uuid, count]) => [values.get(uuid), count]);

  it('vente de 150 mk à un marchand à réserve infinie : 2 sphères, pas 150', () => {
    const { given, change } = payment(price150, currencies, 'infinite');
    expect(asValues(given)).toEqual([
      [100, 1],
      [50, 1],
    ]);
    expect(change.size).toBe(0);
  });

  // Échoue avec Item Piles 3.3.4 : taux en double ⇒ 0 décimale, le rendu de monnaie arrondit 0,5 à 1 (question dans #17).
  it.fails('achat de 150 mk avec une sphère de 200 mk : rend 50 mk en une sphère', () => {
    const { given, change } = payment(price150, currencies, new Map([[one(200), 1]]));
    expect(asValues(given)).toEqual([[200, 1]]);
    expect(asValues(change)).toEqual([[50, 1]]);
  });

  it.fails('achat de 150 mk avec deux sphères de 100 mk : les donne et reçoit 50 mk', () => {
    const [a, b] = uuidsOf(100);
    const { given, change } = payment(
      price150,
      currencies,
      new Map([
        [a!, 1],
        [b!, 1],
      ]),
    );
    expect([...given.values()].reduce((s, n) => s + n, 0)).toBe(2);
    expect(asValues(change)).toEqual([[50, 1]]);
  });

  it('achat de 150 mk avec 100 mk et 60 × 1 mk : la grosse et 50 petites, sans monnaie', () => {
    const { given, change } = payment(
      price150,
      currencies,
      new Map([
        [uuidsOf(100)[1]!, 1],
        [one(1), 60],
      ]),
    );
    expect(asValues(given)).toEqual([
      [100, 1],
      [1, 50],
    ]);
    expect(change.size).toBe(0);
  });

  it('achat de 150 mk avec seulement des sphères de 1 mk : 150', () => {
    const { given } = payment(price150, currencies, new Map([[one(1), 200]]));
    expect(asValues(given)).toEqual([[1, 150]]);
  });

  it.fails(
    'la monnaie rendue est la première de sa valeur dans la liste mélangée du marchand',
    () => {
      const price175 = 875;
      const seen = new Set<string>();
      for (let seed = 0; seed < 20; seed++) {
        const list = shuffleCurrencies(currencies, seeded(seed));
        const { change } = payment(price175, list, new Map([[one(200), 1]]));
        const first25 = list.find((c) => values.get(c.data.uuid) === 25)!.data.uuid;
        expect([...change]).toEqual([[first25, 1]]);
        seen.add(first25);
      }
      expect(seen.size).toBe(2);
    },
  );
});

describe('valeur d’un échange dans la carte de chat', () => {
  const values = coinValues(registry(), index());
  const [big, , , , , , , , small] = buildCurrencies('spheres', registry(), index());

  it('convertit le coût total par la valeur d’une pièce de l’échange', () => {
    expect(tradeValue({ totalCurrencyCost: 62, finalPrices: [big!] }, values)).toBe(12.4);
    expect(
      tradeValue({ totalCurrencyCost: 62, finalPrices: [], buyerChange: [small!] }, values),
    ).toBe(12.4);
  });

  it('reste juste pour une carte écrite avec les taux de la version précédente', () => {
    const old = { ...big!, exchangeRate: 40 };
    expect(tradeValue({ totalCurrencyCost: 12.4, finalPrices: [old] }, values)).toBe(12.4);
  });

  it('ne dit rien sans coût ni pièce connue', () => {
    expect(tradeValue({ totalCurrencyCost: 0, finalPrices: [big!] }, values)).toBeUndefined();
    expect(
      tradeValue(
        { totalCurrencyCost: 5, finalPrices: [{ exchangeRate: 1, data: { uuid: 'x' } }] },
        values,
      ),
    ).toBeUndefined();
  });
});
