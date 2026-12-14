import { describe, expect, it, vi } from 'vitest';
import { buildCurrencies, isShuffleOf, type ListedCurrency } from '../src/currencies';
import { isManaged, prepareMerchant, shuffleMerchant, type MerchantApi } from '../src/merchants';
import { fullSpheres, registry } from './fixtures/currencies';

const world = buildCurrencies('spheres', registry(), fullSpheres());

/** Doublure de l'API d'Item Piles : un marchand et sa liste de monnaies. */
function stubApi(list: ListedCurrency[] = world, merchant = true) {
  const api: MerchantApi = {
    CURRENCIES: world,
    isItemPileMerchant: () => merchant,
    getActorCurrencies: () => list,
    updateItemPile: vi.fn(async () => {}),
  };
  return api;
}
const written = (api: MerchantApi) =>
  (vi.mocked(api.updateItemPile).mock.calls[0]?.[1] as { overrideCurrencies: ListedCurrency[] })
    ?.overrideCurrencies;

describe('monnaies propres à chaque marchand', () => {
  it('donne au marchand un mélange de la liste du monde', async () => {
    const api = stubApi();
    expect(await shuffleMerchant(api, {})).toBe(true);
    expect(isShuffleOf(written(api), world)).toBe(true);
  });

  it('ne touche pas aux monnaies configurées par le MJ, ni à ce qui n’est pas un marchand', async () => {
    const custom = stubApi(world.slice(0, 5));
    expect(isManaged(custom, {})).toBe(false);
    expect(await shuffleMerchant(custom, {})).toBe(false);
    expect(await shuffleMerchant(stubApi(world, false), {})).toBe(false);
    expect(custom.updateItemPile).not.toHaveBeenCalled();
  });

  it('retire au marchand un tirage de l’ancienne liste du monde', async () => {
    const old = world.map((c) => ({ ...c, exchangeRate: c.exchangeRate / 5 }));
    const api = stubApi(old);
    expect(await shuffleMerchant(api, {})).toBe(false);
    expect(await shuffleMerchant(api, {}, { reference: old })).toBe(true);
    expect(isShuffleOf(written(api), world)).toBe(true);
  });

  it('à l’ouverture, ne tire que pour un marchand qui a encore la liste du monde', async () => {
    const fresh = stubApi();
    expect(await prepareMerchant(fresh, {})).toBe(true);

    const drawn = stubApi([...world].reverse().sort((a, b) => b.exchangeRate - a.exchangeRate));
    expect(await prepareMerchant(drawn, {})).toBe(false);
  });
});
