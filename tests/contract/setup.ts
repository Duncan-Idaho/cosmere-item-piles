// Le monde de doublures branché sur les calculs d'Item Piles : à appeler après les `vi.mock` du
// fichier de test, qui remplacent ce qu'Item Piles importe sans le faire servir ici.
import type { CurrencyEntry, ItemPrices, TradeApi } from '../../src/trade';
import { createWorld } from './world';

/* eslint-disable @typescript-eslint/no-explicit-any -- code d'Item Piles, sans types. */

export async function setup(cache: Map<string, object>) {
  createWorld(); // Les globales de Foundry, lues dès l'import.
  const module = 'item-piles';
  const PileUtilities: any = await import(/* @vite-ignore */ `${module}/helpers/pile-utilities.js`);
  const { SYSTEMS }: any = await import(/* @vite-ignore */ `${module}/systems.js`);
  let worlds = 0;

  /** Un monde neuf, avec l'intégration du module à la place des données de système d'Item Piles. */
  function world(currencyId: 'spheres' | 'boxings' = 'spheres', options = {}) {
    const created = createWorld(currencyId, options);
    Object.assign(SYSTEMS.DATA, created.integration);
    for (const [uuid, data] of created.coinData) {
      if (!created.states.has(uuid)) cache.set(uuid, data);
    }
    // Item Piles garde en mémoire les monnaies de chaque acteur, par UUID.
    const suffix = `-${worlds++}`;
    const fresh = <T extends { uuid: string }>(actor: T) => {
      actor.uuid += suffix;
      return actor;
    };
    return {
      ...created,
      merchant: (...args: Parameters<typeof created.merchant>) => fresh(created.merchant(...args)),
      player: (...args: Parameters<typeof created.player>) => fresh(created.player(...args)),
    };
  }

  /** L'API publique d'Item Piles, telle que `src/API/api.js` la relaie à ces fonctions. */
  const api = () =>
    ({
      getActorCurrencies: (actor: object, { getAll }: { getAll: boolean }): CurrencyEntry[] =>
        PileUtilities.getActorCurrencies(actor, { getAll }),
      isItemPileMerchant: (actor: object): boolean => PileUtilities.isItemPileMerchant(actor),
      getActorFlagData: (actor: object) => PileUtilities.getActorFlagData(actor),
      getPricesForItem: (item: unknown, options: object): any[] =>
        PileUtilities.getPriceData({ item, ...options }),
    }) satisfies TradeApi;

  const payment = (seller: object, buyer: object, item: object, quantity = 1) =>
    PileUtilities.getPaymentData({
      purchaseData: [{ item, quantity, paymentIndex: 0 }],
      seller,
      buyer,
    }) as ItemPrices & Record<string, any>;

  return { PileUtilities, world, api, payment };
}
