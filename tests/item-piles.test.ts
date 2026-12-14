import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildIntegration,
  INTEGRATION_VERSION,
  registerItemPilesIntegration,
} from '../src/item-piles';

// Doublure de `CONFIG.Item.dataModels` : seuls les champs de premier niveau comptent.
const model = (...fields: string[]) => ({
  schema: { fields: Object.fromEntries(fields.map((field) => [field, {}])) },
});
const physical = () => model('description', 'quantity', 'weight', 'price');

const PHYSICAL = ['weapon', 'armor', 'equipment', 'loot'];
const OTHERS = [
  'ancestry',
  'culture',
  'path',
  'talent',
  'trait',
  'action',
  'injury',
  'connection',
  'goal',
  'power',
  'effects_container',
  'talent_tree',
];

const dataModels = () => ({
  ...Object.fromEntries(PHYSICAL.map((type) => [type, physical()])),
  ...Object.fromEntries(OTHERS.map((type) => [type, model('description')])),
});

/** Les types qu'Item Piles garde : sa liste de filtres est une liste d'exclusion sur `type`. */
function accepted(data: ReturnType<typeof buildIntegration>, types: string[]) {
  const [filter] = data.ITEM_FILTERS;
  expect(filter?.path).toBe('type');
  const excluded = filter?.filters.split(',') ?? [];
  return types.filter((type) => !excluded.includes(type));
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('intégration Item Piles', () => {
  it('accepte les seuls types physiques du système', () => {
    const data = buildIntegration(dataModels());
    expect(accepted(data, [...PHYSICAL, ...OTHERS])).toEqual(PHYSICAL);
  });

  it('dérive les types des modèles de données, pas d’une liste en dur', () => {
    const data = buildIntegration({
      'autre-module.gem': physical(),
      'autre-module.note': model('description'),
      // `quantity` seule ne suffit pas à faire un objet physique.
      'autre-module.counter': model('quantity'),
      weapon: physical(),
    });
    expect(
      accepted(data, ['autre-module.gem', 'autre-module.note', 'autre-module.counter', 'weapon']),
    ).toEqual(['autre-module.gem', 'weapon']);
  });

  it('écarte un modèle dont le schéma est illisible sans abandonner les autres', () => {
    const broken = {
      get schema(): never {
        throw new Error('schéma cassé');
      },
    };
    const data = buildIntegration({ loot: physical(), broken });
    expect(accepted(data, ['loot', 'broken'])).toEqual(['loot']);
  });

  it('se replie sur les types connus du système 3.x si la détection échoue', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    for (const broken of [undefined, {}, { action: model('description') }]) {
      const data = buildIntegration(broken);
      expect(accepted(data, [...PHYSICAL, ...OTHERS])).toEqual(PHYSICAL);
    }
    expect(warn).toHaveBeenCalledTimes(3);
  });

  it('indique quantité, prix, empilement et types non empilables', () => {
    const data = buildIntegration(dataModels());
    expect(data).toMatchObject({
      VERSION: INTEGRATION_VERSION,
      ACTOR_CLASS_TYPE: 'adversary',
      ITEM_QUANTITY_ATTRIBUTE: 'system.quantity',
      ITEM_PRICE_ATTRIBUTE: 'system.price.value',
      ITEM_SIMILARITIES: ['name', 'type'],
      UNSTACKABLE_ITEM_TYPES: ['weapon', 'armor'],
      CURRENCIES: [],
      SECONDARY_CURRENCIES: [],
    });
    expect(data.ITEM_COST_TRANSFORMER({ system: { price: { value: 4 } } })).toBe(4);
  });

  it('s’enregistre par l’API publique avec la configuration tirée de `CONFIG`', () => {
    const addSystemIntegration = vi.fn();
    vi.stubGlobal('CONFIG', { Item: { dataModels: dataModels() } });
    vi.stubGlobal('game', { itempiles: { API: { addSystemIntegration } } });

    registerItemPilesIntegration();

    expect(addSystemIntegration).toHaveBeenCalledOnce();
    const { ITEM_COST_TRANSFORMER, ...data } = buildIntegration(dataModels());
    expect(addSystemIntegration).toHaveBeenCalledWith({
      ...data,
      ITEM_COST_TRANSFORMER: expect.any(Function),
    });
    expect(ITEM_COST_TRANSFORMER).toBeTypeOf('function');
  });

  it('a une version supérieure à celle des taux en marques, pour qu’Item Piles réapplique ses défauts', () => {
    expect(INTEGRATION_VERSION).toBe('1.3.0');
  });
});
