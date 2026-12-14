// Les monnaies propres à chaque marchand : la liste du monde, mélangée parmi les pièces de même valeur
// (`overrideCurrencies`, écrit par l'API publique `updateItemPile`). Item Piles prend la première
// pièce de la liste à valeur égale, pour l'aperçu comme pour l'échange : la couleur des sphères
// rendues est tirée au hasard, mais connue d'avance. Un marchand dont le MJ a configuré lui-même les
// monnaies n'est pas touché.
import { isShuffleOf, shuffleCurrencies, type ListedCurrency } from './currencies';

type Target = object;

export interface MerchantApi {
  CURRENCIES: ListedCurrency[];
  isItemPileMerchant(target: Target): boolean;
  getActorCurrencies(target: Target, options: { getAll: boolean }): ListedCurrency[];
  updateItemPile(target: Target, data: { overrideCurrencies: ListedCurrency[] }): Promise<unknown>;
}

/** Les monnaies d'un marchand, sans les secondaires (le module n'en déclare pas). */
function merchantList(api: MerchantApi, merchant: Target): ListedCurrency[] {
  return api
    .getActorCurrencies(merchant, { getAll: true })
    .filter((currency) => !(currency as { secondary?: boolean }).secondary);
}

/** Les monnaies du marchand sont-elles gérées par le module (celles du monde, mélangées ou non) ? */
export function isManaged(api: MerchantApi, merchant: Target, reference = api.CURRENCIES): boolean {
  return isShuffleOf(merchantList(api, merchant), reference);
}

/** Donne au marchand un nouveau tirage des monnaies du monde, s'il n'a pas de monnaies du MJ. */
export async function shuffleMerchant(
  api: MerchantApi,
  merchant: Target,
  { reference = api.CURRENCIES, random = Math.random } = {},
): Promise<boolean> {
  if (!api.isItemPileMerchant(merchant) || !isManaged(api, merchant, reference)) return false;
  await api.updateItemPile(merchant, {
    overrideCurrencies: shuffleCurrencies(api.CURRENCIES, random),
  });
  return true;
}

/**
 * À l'ouverture d'un marchand : s'il a encore exactement la liste du monde (jamais tiré), un premier
 * tirage, fait par le MJ à travers Item Piles.
 */
export async function prepareMerchant(api: MerchantApi, merchant: Target): Promise<boolean> {
  if (!api.isItemPileMerchant(merchant)) return false;
  const list = merchantList(api, merchant);
  const world = api.CURRENCIES;
  const same =
    list.length === world.length &&
    list.every((currency, i) => currency.data?.uuid === world[i]!.data?.uuid);
  return same ? shuffleMerchant(api, merchant) : false;
}
