// Doublures du registre des monnaies du système et du compendium d'objets.
// Identifiants seulement : les noms d'objets sont fictifs (en jeu, ils sont lus dans le compendium).
import type { CurrencyRegistry, IndexEntry } from '../../src/currencies';

/** Le registre tel que le système 3.1.2 le remplit : deux monnaies, l'une à deux niveaux de dénominations. */
export const registry = (): CurrencyRegistry => ({
  spheres: {
    label: 'SYSTEME.Monnaie.Spheres',
    denominations: {
      primary: [
        { id: 'mark', conversionRate: 1, base: true, unit: 'mk' },
        { id: 'chip', conversionRate: 0.2, label: 'SYSTEME.Monnaie.Chip' },
        { id: 'broam', conversionRate: 4 },
      ],
      secondary: [
        { id: 'diamond', conversionRate: 1, base: true },
        { id: 'garnet', conversionRate: 5 },
        { id: 'heliodor', conversionRate: 5 },
        { id: 'topaz', conversionRate: 5 },
        { id: 'ruby', conversionRate: 10 },
        { id: 'smokestone', conversionRate: 10 },
        { id: 'zircon', conversionRate: 10 },
        { id: 'amethyst', conversionRate: 25 },
        { id: 'sapphire', conversionRate: 25 },
        { id: 'emerald', conversionRate: 50 },
      ],
    },
  },
  boxings: {
    label: 'SYSTEME.Monnaie.Boxings',
    denominations: { primary: [{ id: 'box', conversionRate: 1, base: true, unit: 'bx' }] },
  },
});

/** Le registre complété par le Handbook : les sphères dun, mêmes dénominations que les chargées. */
export const registryWithDun = (): CurrencyRegistry => {
  const base = registry();
  return { ...base, dun: { ...base.spheres!, label: 'SYSTEME.Monnaie.Dun' } };
};

/** Un objet de monnaie du compendium, prix exprimé en dénomination de base comme dans le système. */
export function coin(
  counter: number,
  currency: string,
  value: number,
  denomination = 'mark',
): IndexEntry {
  const id = `coin${String(counter).padStart(12, '0')}`;
  return {
    _id: id,
    name: `Objet ${counter}`,
    img: `icons/${id}.webp`,
    type: 'loot',
    system: {
      isMoney: true,
      price: { value, currency, denomination: { primary: denomination, secondary: 'none' } },
    },
  };
}

/** Le compendium d'objets du système : monnaies des deux mondes mêlées, et des objets ordinaires. */
export function index(): IndexEntry[] {
  return [
    // Monnaie à deux niveaux : 3 dénominations primaires × 3 secondaires, valeurs en dénomination de base.
    coin(1, 'spheres', 0.2), // chip × diamond
    coin(2, 'spheres', 1), // mark × diamond
    coin(3, 'spheres', 4), // broam × diamond
    coin(4, 'spheres', 1), // chip × garnet
    coin(5, 'spheres', 5), // mark × garnet
    coin(6, 'spheres', 20), // broam × garnet
    coin(7, 'spheres', 2), // chip × ruby
    coin(8, 'spheres', 10), // mark × ruby
    coin(9, 'spheres', 40), // broam × ruby
    // Monnaie à un niveau, avec des fractions de la base.
    coin(10, 'boxings', 0.05, 'box'),
    coin(11, 'boxings', 0.1, 'box'),
    coin(12, 'boxings', 0.1, 'box'),
    coin(13, 'boxings', 0.5, 'box'),
    coin(14, 'boxings', 1, 'box'),
    coin(15, 'boxings', 5, 'box'),
    coin(16, 'boxings', 100, 'box'),
    // Objets ordinaires, avec un prix : jamais des monnaies.
    {
      _id: 'plain00000000001',
      name: 'Objet ordinaire',
      type: 'equipment',
      system: { price: { value: 3, currency: 'spheres' } },
    },
    {
      _id: 'plain00000000002',
      name: 'Objet ordinaire',
      type: 'loot',
      system: { isMoney: false, price: { value: 1, currency: 'boxings' } },
    },
  ];
}

/** L'index d'un monde qui n'a que la monnaie à un niveau dans son compendium. */
export const boxingsOnlyIndex = () =>
  index().filter((entry) => entry.system?.price?.currency !== 'spheres');

/**
 * Une monnaie à sphères complète, comme celle du système 3.1.2 : trois tailles × dix gemmes, 30 objets
 * pour 12 valeurs. L'image dit la gemme et la taille, comme en jeu.
 */
export function fullSpheres(): IndexEntry[] {
  const { primary, secondary } = registry().spheres!.denominations;
  return ['chip', 'mark', 'broam'].flatMap((size, s) =>
    secondary!.map((gem, g) => {
      const rate = primary.find(({ id }) => id === size)!.conversionRate;
      const value = Number((rate * gem.conversionRate).toFixed(1));
      return {
        ...coin(100 + s * 10 + g, 'spheres', value),
        img: `icons/sphere_${gem.id}_${size}.webp`,
      };
    }),
  );
}
