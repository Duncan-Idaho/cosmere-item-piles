// Doublure d'Item Piles pour les échanges : un marchand (réserve infinie ou non) et un joueur, avec
// leurs monnaies.
import { buildCurrencies } from '../../src/currencies';
import type { CurrencyContext } from '../../src/currency-context';
import type { CurrencyEntry, TradeApi } from '../../src/trade';
import { fullSpheres, index, registry } from './currencies';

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
