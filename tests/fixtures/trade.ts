// Doublure d'Item Piles pour les échanges : un marchand (réserve infinie ou non) et un joueur, avec
// leurs monnaies.
import { buildCurrencies, chargedByDun, dunItemData, withDun } from '../../src/currencies';
import type { CurrencyContext } from '../../src/currency-context';
import type { CurrencyEntry, TradeApi } from '../../src/trade';
import { fullSpheres, index, registry, registryWithDun } from './currencies';

export type Wallets = Map<object, Map<string, number>>;

/** La monnaie d'un monde : contexte, liste d'Item Piles et la pièce d'une valeur donnée. */
export function world(currencyId: 'spheres' | 'boxings') {
  const entries = currencyId === 'spheres' ? fullSpheres() : index();
  const context: CurrencyContext = {
    registry: registry(),
    index: entries,
    currencyId,
    localize: (key) => (key === 'COSMERE_ITEM_PILES.Units.chip' ? 'cp' : key),
  };
  const currencies = buildCurrencies(currencyId, registry(), entries);
  // Le taux est rapporté à la plus grosse pièce (200 mk, ou 100 bx).
  const largest = currencyId === 'spheres' ? 200 : 100;
  const uuidOf = (value: number, color = 0) =>
    currencies.filter((c) => Math.abs(c.exchangeRate * largest - value) < 1e-9)[color]!.data.uuid;
  return { context, currencies, uuidOf };
}

/** Un monde Stormlight avec le Handbook : sphères chargées et dun. */
export function dunWorld() {
  const entries = withDun(fullSpheres(), registryWithDun());
  const context: CurrencyContext = {
    registry: registryWithDun(),
    index: entries,
    currencyId: 'spheres',
    localize: (key) => (key === 'COSMERE_ITEM_PILES.Units.chip' ? 'cp' : key),
  };
  const currencies = buildCurrencies('spheres', context.registry, entries, context.localize);
  const states = chargedByDun(entries);
  for (const currency of currencies) {
    const charged = states.get(currency.data.uuid) ?? currency.data.uuid;
    const entry = entries.find((e) => charged.endsWith(`.${e._id}`))!;
    currency.data.item = states.has(currency.data.uuid) ? dunItemData(entry) : entry;
  }
  const uuidOf = (value: number, state: 'charged' | 'dun' = 'charged') =>
    currencies.find(
      (c) =>
        Math.abs(c.exchangeRate * 200 - value) < 1e-9 &&
        states.has(c.data.uuid) === (state === 'dun'),
    )!.data.uuid;
  return { context, currencies, uuidOf };
}

export function stubApi(
  currencies: ReturnType<typeof buildCurrencies>,
  owned: Wallets,
  merchant: object,
  infinite: boolean,
): TradeApi {
  return {
    isItemPileMerchant: (actor) => actor === merchant,
    getActorFlagData: () => ({ infiniteCurrencies: infinite }),
    getPricesForItem: () => [],
    getActorCurrencies: (actor) =>
      currencies.map((c): CurrencyEntry => ({
        ...c,
        quantity: owned.get(actor)?.get(c.data.uuid) ?? 0,
        data: { ...c.data, item: { owner: actor === merchant ? 'marchand' : 'joueur' } },
      })),
  };
}
