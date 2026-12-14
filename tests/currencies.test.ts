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
  smallestCoinValue,
  tradeValue,
  valueFormat,
  type ItemPilesCurrency,
} from '../src/currencies';
import { boxingsOnlyIndex, fullSpheres, index, registry } from './fixtures/currencies';
import { readAmount, writeAmount } from './fixtures/item-piles-text';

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
  it('dans un monde à sphères : la plus grosse pièce est la principale, les autres en fractions', () => {
    const currencies = buildCurrencies('spheres', registry(), index());

    expect(rates(currencies)).toEqual([1, 0.5, 0.25, 0.125, 0.1, 0.05, 0.025, 0.025, 0.005]);
    expect(currencies.map((c) => c.primary)).toEqual([true, ...Array(8).fill(false)]);
    for (const currency of currencies) {
      expect(currency).toMatchObject({ type: 'item' });
      expect(currency.data.uuid).toMatch(/^Compendium\.cosmere-rpg\.items\.Item\.coin\d{12}$/);
    }
    expect(primaryBaseValue('spheres', registry(), index())).toBe(40);
    expect(smallestCoinValue('spheres', registry(), index())).toBe(0.2);
  });

  it('dans un monde à pièces : les taux restent justes', () => {
    const currencies = buildCurrencies('boxings', registry(), index());

    expect(rates(currencies)).toEqual([1, 0.05, 0.01, 0.005, 0.001, 0.001, 0.0005]);
    expect(currencies[0]?.primary).toBe(true);
    expect(primaryBaseValue('boxings', registry(), index())).toBe(100);
    expect(smallestCoinValue('boxings', registry(), index())).toBe(0.05);
  });

  it('monnaies complètes du système : 30 pièces, 12 valeurs, 3 décimales de taux', () => {
    const currencies = buildCurrencies('spheres', registry(), fullSpheres());
    expect(currencies).toHaveLength(30);
    // Item Piles calcule avec autant de décimales que le rapport de la plus petite à la plus grosse.
    expect(String(Math.min(...rates(currencies)))).toBe('0.001');
    expect(new Set(rates(currencies)).size).toBe(12);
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

  it('abrège chaque pièce par sa valeur, sans espace, jamais par le nom d’une couleur seul', () => {
    const currencies = buildCurrencies('spheres', registry(), index(), localize);
    expect(currencies.map((c) => c.abbreviation)).toEqual([
      '{#}×40mk',
      '{#}×20mk',
      '{#}×10mk',
      '{#}×5mk',
      '{#}×4mk',
      '{#}×2mk',
      '{#}×1mk',
      '{#}×1mk-objet',
      '{#}×1cp',
    ]);
  });

  it('garde le nom de l’objet si la monnaie n’a pas d’unité', () => {
    const noUnit = registry();
    delete noUnit.spheres!.denominations.primary[0]!.unit;
    expect(buildCurrencies('spheres', noUnit, index())[0]?.abbreviation).toBe('{#}×objet');
  });
});

describe('montants en texte d’Item Piles', () => {
  const identifier = (abbreviation: string) => abbreviation.replace('{#}', '').trim().toLowerCase();
  const worlds = {
    'sphères du test': () => buildCurrencies('spheres', registry(), index(), localize),
    'sphères complètes': () => buildCurrencies('spheres', registry(), fullSpheres(), localize),
    'sphères sans petite unité': () => buildCurrencies('spheres', registry(), fullSpheres()),
    'pièces à décimales': () => buildCurrencies('boxings', registry(), index(), localize),
    'noms identiques': () =>
      buildCurrencies(
        'spheres',
        registry(),
        fullSpheres().map((entry) => ({ ...entry, name: 'Même nom' })),
        localize,
      ),
    'sans unité ni nom lisible': () => {
      const noUnit = registry();
      delete noUnit.spheres!.denominations.primary[0]!.unit;
      return buildCurrencies(
        'spheres',
        noUnit,
        fullSpheres().map((entry, i) => ({ ...entry, name: i % 2 ? '(+)' : '5 Objet' })),
      );
    },
  };

  for (const [world, build] of Object.entries(worlds)) {
    it(`${world} : chaque abréviation est unique, sans espace ni caractère retiré par Item Piles`, () => {
      const ids = build().map((c) => identifier(c.abbreviation));
      expect(new Set(ids).size).toBe(ids.length);
      for (const id of ids) {
        expect(id).toMatch(/^×/);
        // Un chiffre final se confondrait avec la quantité de la pièce suivante.
        expect(id).toMatch(/\D$/);
        expect(id).not.toMatch(/[\s,()[\]{}|*+?^$\\/]/);
      }
    });

    it(`${world} : Item Piles relit le texte qu’il écrit, pièce par pièce`, () => {
      const currencies = build();
      const amounts = currencies.map((currency, i) => ({ ...currency, cost: i + 2 }));
      const text = writeAmount(amounts);
      expect(readAmount(text, currencies)).toEqual(
        amounts.map(({ data, cost }) => ({ uuid: data.uuid, quantity: cost })),
      );
      for (const amount of amounts) {
        expect(readAmount(writeAmount([amount]), currencies)).toEqual([
          { uuid: amount.data.uuid, quantity: amount.cost },
        ]);
      }
    });
  }

  it('lit un montant saisi à la main, espaces et majuscules compris', () => {
    const currencies = buildCurrencies('spheres', registry(), index(), localize);
    const uuid = (abbreviation: string) =>
      currencies.find((c) => c.abbreviation === abbreviation)!.data.uuid;
    expect(readAmount('2 × 5 mk', currencies)).toEqual([{ uuid: uuid('{#}×5mk'), quantity: 2 }]);
    expect(readAmount('1×5mk, 10 × 1 MK', currencies)).toEqual([
      { uuid: uuid('{#}×5mk'), quantity: 1 },
      { uuid: uuid('{#}×1mk'), quantity: 10 },
    ]);
    expect(readAmount('3 × 1 mk-Objet 5 × 1 cp', currencies)).toEqual([
      { uuid: uuid('{#}×1mk-objet'), quantity: 3 },
      { uuid: uuid('{#}×1cp'), quantity: 5 },
    ]);
    expect(readAmount('12 × 10 mk', currencies)).toEqual([
      { uuid: uuid('{#}×10mk'), quantity: 12 },
    ]);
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
  // Plus grosse pièce : 200 mk ; plus petite : 0,2 mk.
  const cost = makeCostTransformer(
    registry,
    () => 200,
    () => 0.2,
  );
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
    expect(cost(item(price))).toBe(0.6);
    expect(cost(item({ ...price, value: 7, denomination: { primary: 'chip' } }))).toBe(0.007);
    expect(cost(marks(150))).toBe(0.75);
  });

  it('arrondit au cp supérieur : 0,1 mk coûte 1 cp, 0,5 mk passe à 0,6 mk', () => {
    expect(cost(marks(0.1))).toBe(0.001);
    expect(cost(marks(0.5))).toBe(0.003);
    expect(cost(marks(0.6))).toBe(0.003);
    expect(cost(marks(0))).toBe(0);
  });

  it('laisse en monnaie principale le montant qu’Item Piles retire ou paie (prix sans monnaie)', () => {
    // `removeCurrencies(acteur, "1×200mk")` : Item Piles évalue un objet fictif de prix 1.
    expect(cost(item({ value: 1 }))).toBe(1);
    expect(cost(item({ value: 0.255 }))).toBe(0.255);
    // Un objet du système a toujours une monnaie, au moins « none ».
    expect(cost(item({ value: 1, currency: 'none' }))).toBe(0.005);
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

  it('réécrit les abréviations de la v0.2.0, illisibles par Item Piles', () => {
    const previous = target.map((c) => ({
      ...c,
      abbreviation: c.abbreviation.replace('×', ' × '),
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
    expect(a.filter((c) => c.primary)).toEqual([a[0]]);
    expect(isShuffleOf(a, currencies)).toBe(true);
  });

  it('varie d’un mélange à l’autre', () => {
    const firstOf = (seed: number, rate: number) =>
      shuffleCurrencies(currencies, seeded(seed)).find((c) => c.exchangeRate === rate)!.data.uuid;
    // Les valeurs 100, 40, 25, 10, 5 et 1 mk, en fractions de la sphère de 200 mk.
    for (const rate of [0.5, 0.2, 0.125, 0.05, 0.025, 0.005]) {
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

describe('valeur d’un échange dans la carte de chat', () => {
  const values = coinValues(registry(), index());
  const [big, , , , , , , , small] = buildCurrencies('spheres', registry(), index());

  it('convertit le coût total par la valeur d’une pièce de l’échange', () => {
    expect(tradeValue({ totalCurrencyCost: 0.31, finalPrices: [big!] }, values)).toBe(12.4);
    expect(
      tradeValue({ totalCurrencyCost: 0.31, finalPrices: [], buyerChange: [small!] }, values),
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
