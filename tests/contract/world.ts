// Un monde de doublures autour du vrai code d'Item Piles : assez de Foundry pour ses calculs de prix et
// de paiement, avec l'intégration du module à la place des réglages qu'Item Piles en tire. Les tests
// qui l'emploient remplacent aussi ce qu'Item Piles importe sans le faire servir ici (sockets, API,
// fenêtres).
import { vi } from 'vitest';
import { buildCurrencies, chargedByDun, dunItemData, withDun } from '../../src/currencies';
import type { CurrencyContext } from '../../src/currency-context';
import { buildIntegration } from '../../src/item-piles';
import { fullSpheres, index, registry, registryWithDun } from '../fixtures/currencies';

const clone = <T>(value: T): T =>
  value && typeof value === 'object'
    ? Array.isArray(value)
      ? (value.map(clone) as T)
      : (Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, clone(entry)])) as T)
    : value;

const getProperty = (object: unknown, path: string): unknown =>
  path.split('.').reduce<unknown>((at, key) => (at as Record<string, unknown>)?.[key], object);

const setProperty = (object: object, path: string, value: unknown) => {
  const keys = path.split('.');
  const last = keys.pop()!;
  const at = keys.reduce<Record<string, unknown>>(
    (node, key) => (node[key] ??= {}) as Record<string, unknown>,
    object as Record<string, unknown>,
  );
  at[last] = value;
};

const mergeObject = (target: Record<string, unknown>, source: Record<string, unknown> = {}) => {
  for (const [key, value] of Object.entries(source ?? {})) {
    const current = target[key];
    if (value && typeof value === 'object' && !Array.isArray(value) && current) {
      mergeObject(current as Record<string, unknown>, value as Record<string, unknown>);
    } else target[key] = value;
  }
  return target;
};

/** Les clés de `changed` dont la valeur diffère d'`original`, comme `foundry.utils.diffObject`. */
const diffObject = (original: Record<string, unknown>, changed: Record<string, unknown>) =>
  Object.fromEntries(
    Object.entries(changed).filter(
      ([key, value]) => JSON.stringify(original[key]) !== JSON.stringify(value),
    ),
  );

// Foundry ajoute `filter` aux ensembles ; Item Piles s'en sert.
if (!('filter' in Set.prototype)) {
  Object.defineProperty(Set.prototype, 'filter', {
    configurable: true,
    value<T>(this: Set<T>, test: (value: T) => boolean): Set<T> {
      return new Set([...this].filter(test));
    },
  });
}

export class FakeItem {
  id: string;
  uuid: string;
  parent?: FakeActor;
  constructor(readonly data: Record<string, unknown>) {
    Object.assign(this, data);
    this.id = data._id as string;
    this.uuid = `Item.${this.id}`;
  }
  toObject() {
    return clone(this.data);
  }
}

export class FakeActor {
  uuid: string;
  items: FakeItem[] & { get(id: string): FakeItem | undefined };
  flags: object;
  constructor(
    readonly id: string,
    items: FakeItem[],
    pile?: object,
  ) {
    this.uuid = `Actor.${id}`;
    for (const item of items) item.parent = this;
    this.items = Object.assign([...items], {
      get: (itemId: string) => items.find((item) => item.id === itemId),
    });
    this.flags = pile ? { 'item-piles': { data: pile } } : {};
  }
}

export function createWorld(currencyId: 'spheres' | 'boxings' = 'spheres', { dun = false } = {}) {
  const known = dun ? registryWithDun() : registry();
  const entries = withDun(currencyId === 'spheres' ? fullSpheres() : index(), known);
  const context: CurrencyContext = {
    registry: known,
    index: entries,
    currencyId,
    localize: (key) => (key === 'COSMERE_ITEM_PILES.Units.chip' ? 'cp' : key),
  };
  const physical = { schema: { fields: { quantity: {}, price: {} } } };
  const integration = buildIntegration({ loot: physical, equipment: physical }, () => context);
  const currencies = buildCurrencies(currencyId, known, entries, context.localize);
  /** L'objet de chaque monnaie, tel que le compendium le donne. */
  const states = chargedByDun(entries);
  const coinData = new Map(
    currencies.map((currency) => {
      const charged = states.get(currency.data.uuid);
      if (charged) {
        const data = dunItemData(entries.find((e) => charged.endsWith(e._id))!);
        // Comme en jeu : Item Piles ne trouve pas de document dun, il lit l'objet écrit à côté.
        currency.data.item = data;
        return [currency.data.uuid, clone(data) as Record<string, unknown>];
      }
      const entry = entries.find((e) => currency.data.uuid.endsWith(e._id))!;
      return [currency.data.uuid, clone(entry) as unknown as Record<string, unknown>];
    }),
  );

  const API = {
    CURRENCIES: currencies,
    SECONDARY_CURRENCIES: [],
    ITEM_SIMILARITIES: integration.ITEM_SIMILARITIES,
    ITEM_FILTERS: integration.ITEM_FILTERS,
    ITEM_QUANTITY_ATTRIBUTE: integration.ITEM_QUANTITY_ATTRIBUTE,
    ITEM_PRICE_ATTRIBUTE: integration.ITEM_PRICE_ATTRIBUTE,
    QUANTITY_FOR_PRICE_ATTRIBUTE: 'flags.item-piles.system.quantityForPrice',
  };
  const settings: Record<string, unknown> = {
    currencyDecimalDigits: 0.00001,
    unstackableItemTypes: [],
  };

  // Ce que les modèles de données disent d'un objet : les types qui ont une quantité s'empilent.
  const dataModel = { schema: { getInitialValue: () => ({ system: undefined, quantity: 1 }) } };
  vi.stubGlobal('CONFIG', { Item: { dataModels: { loot: dataModel, equipment: dataModel } } });
  vi.stubGlobal('Actor', FakeActor);
  vi.stubGlobal('Item', FakeItem);
  vi.stubGlobal('game', {
    system: { id: 'cosmere-rpg' },
    itempiles: { API },
    i18n: { localize: (key: string) => key },
    settings: { get: (_: string, key: string) => settings[key] ?? null },
    actors: new Map(),
    user: { isGM: true },
  });
  let randoms = 0;
  vi.stubGlobal('foundry', {
    data: {}, // Sans `operators`, comme Foundry 13.
    abstract: { Document: class {} },
    utils: {
      deepClone: clone,
      getProperty,
      setProperty,
      hasProperty: (object: unknown, path: string) => getProperty(object, path) !== undefined,
      mergeObject,
      diffObject,
      isEmpty: (object: object) => !Object.keys(object ?? {}).length,
      fromUuidSync: () => undefined,
      randomID: () => `id${randoms++}`,
      debounce: () => () => {},
    },
  });

  let ids = 0;
  /** Une monnaie de la liste, en `quantity` exemplaires dans un inventaire. */
  const coins = (uuid: string, quantity: number) => {
    const data = clone(coinData.get(uuid)!);
    setProperty(data, integration.ITEM_QUANTITY_ATTRIBUTE, quantity);
    return new FakeItem({ ...data, _id: `coins${ids++}` });
  };
  const largest = currencyId === 'spheres' ? 200 : 100;
  const uuidOf = (value: number, dunState = false) =>
    currencies.find(
      (c) =>
        Math.abs(c.exchangeRate * largest - value) < 1e-9 && states.has(c.data.uuid) === dunState,
    )!.data.uuid;

  /** Un objet à vendre, au prix donné en dénomination de base. */
  const goods = (price: number, quantity = 1) =>
    new FakeItem({
      _id: `goods${ids++}`,
      name: 'Objet ordinaire',
      type: 'equipment',
      img: 'x.webp',
      system: {
        quantity,
        price: {
          value: price,
          currency: currencyId,
          denomination: {
            primary: currencyId === 'spheres' ? 'mark' : 'box',
            secondary: currencyId === 'spheres' ? 'diamond' : 'none',
          },
        },
      },
    });

  const merchant = (items: FakeItem[], flags: object = {}) =>
    new FakeActor('marchand', items, { enabled: true, type: 'merchant', ...flags });
  const player = (items: FakeItem[] = []) => new FakeActor('joueur', items);

  return {
    states,
    context,
    integration,
    currencies,
    coinData,
    API,
    coins,
    uuidOf,
    goods,
    merchant,
    player,
  };
}
