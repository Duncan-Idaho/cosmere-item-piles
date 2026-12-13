import { describe, expect, it } from 'vitest';
import {
  availableCurrencies,
  baseValue,
  buildCurrencies,
  chooseCurrency,
  makeCostTransformer,
  primaryBaseValue,
  REFERENCE_COINS,
  type ItemPilesCurrency,
} from '../src/currencies';
import { boxingsOnlyIndex, coin, index, registry } from './fixtures/currencies';

const rates = (currencies: ItemPilesCurrency[]) => currencies.map((c) => c.exchangeRate);

// Reprise des calculs d'Item Piles 3.3.4 (`src/helpers/pile-utilities.js`) qui décident de la monnaie
// rendue : précision (`getDecimalDifferenceBetweenExchangeRates`), puis rendu glouton de la plus forte
// à la plus faible monnaie (`getPaymentData`).
const roundTo = (value: number, decimals: number) =>
  Math.round(value * 10 ** decimals) / 10 ** decimals;

function decimalsOf(currencies: ItemPilesCurrency[]): number {
  const defaults = 5;
  const all = rates(currencies);
  if (all.length === 1 || new Set(all).size === all.length) return defaults;
  const smallest = Math.min(...all);
  if (smallest >= 1) return 0;
  return (smallest / Math.max(...all)).toString().split('.')[1]!.length;
}

function change(currencies: ItemPilesCurrency[], owed: number): Map<string, number> {
  const decimals = decimalsOf(currencies);
  const given = new Map<string, number>();
  let left = owed;
  for (const currency of currencies) {
    if (!left) break;
    const count = Math.floor(roundTo(left / currency.exchangeRate, decimals));
    left = roundTo(left - count * currency.exchangeRate, decimals);
    if (count) given.set(currency.data.uuid, count);
  }
  expect(Math.abs(left)).toBe(0);
  return given;
}

const valueOf = (currencies: ItemPilesCurrency[], coins: Map<string, number>) =>
  [...coins].reduce(
    (sum, [uuid, count]) =>
      sum + count * currencies.find((c) => c.data.uuid === uuid)!.exchangeRate,
    0,
  );

describe('monnaies lues dans le registre du système', () => {
  it('dans un monde à sphères : un objet de monnaie par entrée, taux tirés du registre', () => {
    const currencies = buildCurrencies('spheres', registry(), index());

    expect(rates(currencies)).toEqual([40, 20, 10, 5, 4, 2, 1, 1, 0.2]);
    expect(currencies.filter((c) => c.primary)).toHaveLength(1);
    expect(currencies.find((c) => c.primary)?.exchangeRate).toBe(1);
    for (const currency of currencies) {
      expect(currency).toMatchObject({ type: 'item' });
      expect(currency.data.uuid).toMatch(/^Compendium\.cosmere-rpg\.items\.Item\.coin\d{12}$/);
    }
  });

  it('dans un monde à pièces : les fractions de la base restent justes', () => {
    const currencies = buildCurrencies('boxings', registry(), index());

    expect(rates(currencies)).toEqual([100, 5, 1, 0.5, 0.1, 0.1, 0.05]);
    expect(currencies.find((c) => c.primary)?.exchangeRate).toBe(1);
  });

  it('reconnaît les objets de monnaie par leurs identifiants, jamais par leur nom', () => {
    const entries = index().map((entry) => ({ ...entry, name: 'Même nom pour tous' }));
    const uuids = buildCurrencies('spheres', registry(), entries).map((c) => c.data.uuid);
    expect(uuids).toEqual(buildCurrencies('spheres', registry(), index()).map((c) => c.data.uuid));
    // Les objets ordinaires (sans `isMoney`) et ceux d'une autre monnaie ne sont jamais retenus.
    expect(uuids.some((uuid) => uuid.includes('plain'))).toBe(false);
  });

  it('garde l’UUID de l’index quand il est fourni', () => {
    const [entry] = index();
    const currencies = buildCurrencies('spheres', registry(), [
      { ...entry!, uuid: 'Compendium.ailleurs.Item.x' },
    ]);
    expect(currencies[0]?.data.uuid).toBe('Compendium.ailleurs.Item.x');
  });

  it('prend pour monnaie principale l’objet le plus proche de la base s’il n’y en a pas qui la vaille', () => {
    const entries = index().filter(
      (entry) => entry.system?.price?.currency === 'boxings' && entry.system.price.value !== 1,
    );
    const currencies = buildCurrencies('boxings', registry(), entries);
    expect(currencies.find((c) => c.primary)?.exchangeRate).toBe(1);
    expect(rates(currencies)).toEqual([200, 10, 1, 0.2, 0.2, 0.1]);
    expect(primaryBaseValue('boxings', registry(), entries)).toBe(0.5);
  });

  it('ne donne aucune monnaie pour une monnaie inconnue ou sans objet', () => {
    expect(buildCurrencies(undefined, registry(), index())).toEqual([]);
    expect(buildCurrencies('inconnue', registry(), index())).toEqual([]);
    expect(buildCurrencies('spheres', registry(), boxingsOnlyIndex())).toEqual([]);
  });
});

describe('désignation des prix', () => {
  const localize = (key: string) => (key === 'SYSTEME.Monnaie.Chip' ? 'Éclat' : key);
  const reference = () =>
    index().map((entry) =>
      entry.name === 'Objet 4' ? { ...entry, _id: REFERENCE_COINS[0]!, sort: 9 } : entry,
    );
  const abbreviations = (currencies: ItemPilesCurrency[]) =>
    new Map(currencies.map((c) => [c.name, c.abbreviation]));

  it('prend pour monnaie principale la pièce de référence, avant les autres de même valeur', () => {
    const currencies = buildCurrencies('spheres', registry(), reference(), localize);
    const ones = currencies.filter((c) => c.exchangeRate === 1);

    expect(ones.map((c) => c.name)).toEqual(['Objet 4', 'Objet 2']);
    expect(ones.map((c) => c.primary)).toEqual([true, false]);
  });

  it('affiche la monnaie principale avec l’unité de la base, pas le nom d’un objet', () => {
    const currencies = buildCurrencies('spheres', registry(), reference(), localize);
    expect(currencies.find((c) => c.primary)?.abbreviation).toBe('{#} mk');
    expect(
      buildCurrencies('boxings', registry(), index()).find((c) => c.primary)?.abbreviation,
    ).toBe('{#} bx');
  });

  it('nomme par sa dénomination la seule pièce qui en vaut une plus petite que la base', () => {
    const names = abbreviations(buildCurrencies('spheres', registry(), reference(), localize));
    expect(names.get('Objet 1')).toBe('{#} Éclat');
    // Les autres pièces gardent le nom de leur objet : ce sont des possessions distinctes.
    expect(names.get('Objet 2')).toBe('{#} Objet 2');
    expect(names.get('Objet 9')).toBe('{#} Objet 9');
  });

  it('garde le nom de l’objet sans traduction, sans unité, ou si la dénomination est partagée', () => {
    expect(abbreviations(buildCurrencies('spheres', registry(), reference())).get('Objet 1')).toBe(
      '{#} Objet 1',
    );

    const noUnit = registry();
    delete noUnit.spheres!.denominations.primary[0]!.unit;
    expect(
      buildCurrencies('spheres', noUnit, reference()).find((c) => c.primary)?.abbreviation,
    ).toBe('{#} Objet 4');

    const shared = [...reference(), coin(17, 'spheres', 0.2)];
    const names = abbreviations(buildCurrencies('spheres', registry(), shared, localize));
    expect(names.get('Objet 1')).toBe('{#} Objet 1');
    expect(names.get('Objet 17')).toBe('{#} Objet 17');
  });

  it('ne donne jamais deux fois la même désignation', () => {
    for (const id of ['spheres', 'boxings']) {
      const all = buildCurrencies(id, registry(), reference(), localize).map((c) => c.abbreviation);
      expect(new Set(all).size).toBe(all.length);
    }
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

describe('prix convertis dans la dénomination de base', () => {
  const cost = makeCostTransformer(registry);
  const item = (price: object) => ({ system: { price } });

  it('convertit une dénomination primaire et secondaire comme le système', () => {
    const price = {
      value: 3,
      currency: 'spheres',
      denomination: { primary: 'broam', secondary: 'ruby' },
    };
    expect(baseValue(price, registry())).toBe(120);
    expect(cost(item(price))).toBe(120);
    expect(cost(item({ ...price, denomination: { primary: 'chip', secondary: 'garnet' } }))).toBe(
      3,
    );
    expect(cost(item({ ...price, value: 7, denomination: { primary: 'chip' } }))).toBe(1.4);
  });

  it('prend la valeur telle quelle sans monnaie ni dénomination connue', () => {
    expect(cost(item({ value: 12, currency: 'none', denomination: { primary: 'none' } }))).toBe(12);
    expect(cost(item({ value: 12, currency: 'spheres', denomination: { primary: 'none' } }))).toBe(
      12,
    );
    expect(cost(item({ value: 12, currency: 'inconnue' }))).toBe(12);
    expect(cost({})).toBe(0);
    expect(cost(undefined)).toBe(0);
  });

  it('exprime le prix en monnaie principale quand elle ne vaut pas la base', () => {
    const half = makeCostTransformer(registry, () => 0.5);
    expect(half(item({ value: 3, currency: 'boxings', denomination: { primary: 'box' } }))).toBe(6);
  });
});

describe('monnaie rendue par un marchand', () => {
  it('monde à sphères : 7 petites dénominations payées avec un objet de 4 → 2,6 rendus en 2 + 3 × 0,2', () => {
    const currencies = buildCurrencies('spheres', registry(), index());
    const price = makeCostTransformer(registry)({
      system: { price: { value: 7, currency: 'spheres', denomination: { primary: 'chip' } } },
    });
    expect(price).toBe(1.4);

    const paid = currencies.find((c) => c.exchangeRate === 4)!;
    const coins = change(currencies, paid.exchangeRate - price);

    expect(valueOf(currencies, coins)).toBeCloseTo(2.6, 10);
    expect(
      [...coins].map(([uuid, n]) => [
        currencies.find((c) => c.data.uuid === uuid)!.exchangeRate,
        n,
      ]),
    ).toEqual([
      [2, 1],
      [0.2, 3],
    ]);
  });

  it('monde à pièces : 0,35 payé avec une pièce de 1 → 0,65 rendu en 0,5 + 0,1 + 0,05', () => {
    const currencies = buildCurrencies('boxings', registry(), index());
    const price = makeCostTransformer(registry)({
      system: { price: { value: 0.35, currency: 'boxings', denomination: { primary: 'box' } } },
    });

    const coins = change(currencies, 1 - price);

    expect(valueOf(currencies, coins)).toBeCloseTo(0.65, 10);
    expect(
      [...coins].map(([uuid, n]) => [
        currencies.find((c) => c.data.uuid === uuid)!.exchangeRate,
        n,
      ]),
    ).toEqual([
      [0.5, 1],
      [0.1, 1],
      [0.05, 1],
    ]);
  });
});
