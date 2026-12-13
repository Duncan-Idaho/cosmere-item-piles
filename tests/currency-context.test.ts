import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  addIndexFields,
  applyCurrencies,
  countWorldMoney,
  readCurrencyContext,
  registerCurrencySetting,
} from '../src/currency-context';
import { buildCurrencies } from '../src/currencies';
import { buildIntegration, registerItemPilesIntegration } from '../src/item-piles';
import { boxingsOnlyIndex, index, registry } from './fixtures/currencies';

const money = (currency: string) => ({ system: { isMoney: true, price: { currency } } });
const plain = (currency: string) => ({ system: { isMoney: false, price: { currency } } });

/** Doublure de Foundry : registre du système, compendium, réglage, objets du monde, Item Piles. */
function stubFoundry({
  entries = index(),
  setting = 'auto' as unknown,
  items = [] as object[],
  actors = [] as object[],
  isGM = true,
} = {}) {
  const settings = new Map<string, unknown>([['cosmere-item-piles.currency', setting]]);
  const API = {
    addSystemIntegration: vi.fn(),
    setCurrencies: vi.fn(async () => {}),
    setSecondaryCurrencies: vi.fn(async () => {}),
  };
  const register = vi.fn();
  vi.stubGlobal('CONFIG', { COSMERE: { currencies: registry() }, Item: { dataModels: {} } });
  vi.stubGlobal('game', {
    user: { isGM },
    i18n: { localize: (key: string) => `«${key}»` },
    packs: new Map([['cosmere-rpg.items', { index: entries }]]),
    items,
    actors,
    settings: {
      register,
      get: (namespace: string, key: string) => {
        const name = `${namespace}.${key}`;
        if (!settings.has(name)) throw new Error(`réglage inconnu : ${name}`);
        return settings.get(name);
      },
    },
    itempiles: { API },
  });
  return { API, register, settings };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('monnaies dans Foundry', () => {
  it('fait indexer par Foundry les champs qui reconnaissent les objets de monnaie', () => {
    vi.stubGlobal('CONFIG', { Item: { compendiumIndexFields: ['system.autre'] } });
    addIndexFields();
    addIndexFields();
    expect(CONFIG.Item.compendiumIndexFields).toEqual([
      'system.autre',
      'system.isMoney',
      'system.price',
    ]);
  });

  it('propose au MJ les monnaies du registre, en plus du choix automatique', () => {
    const { register } = stubFoundry();
    registerCurrencySetting();
    expect(register).toHaveBeenCalledWith(
      'cosmere-item-piles',
      'currency',
      expect.objectContaining({
        scope: 'world',
        config: true,
        default: 'auto',
        choices: {
          auto: '«COSMERE_ITEM_PILES.Settings.Currency.Auto»',
          spheres: '«SYSTEME.Monnaie.Spheres»',
          boxings: '«SYSTEME.Monnaie.Boxings»',
        },
      }),
    );
  });

  it('cache le réglage quand le registre n’a qu’une monnaie', () => {
    const { register } = stubFoundry();
    vi.stubGlobal('CONFIG', { COSMERE: { currencies: { boxings: registry().boxings } } });
    registerCurrencySetting();
    expect(register.mock.calls[0]?.[2]).toMatchObject({ config: false });
  });

  it('compte les objets de monnaie du monde et de ses acteurs', () => {
    stubFoundry({
      items: [money('boxings'), plain('spheres'), {}],
      actors: [{ items: [money('boxings'), money('spheres')] }, {}],
    });
    expect(countWorldMoney()).toEqual({ boxings: 2, spheres: 1 });
  });

  it('choisit la monnaie selon le monde en automatique, selon le MJ sinon', () => {
    stubFoundry({ actors: [{ items: [money('boxings')] }] });
    expect(readCurrencyContext().currencyId).toBe('boxings');

    stubFoundry({ setting: 'spheres', actors: [{ items: [money('boxings')] }] });
    expect(readCurrencyContext().currencyId).toBe('spheres');

    stubFoundry({ setting: 'spheres', entries: boxingsOnlyIndex() });
    expect(readCurrencyContext().currencyId).toBe('boxings');
  });

  it('se rabat sur l’automatique avant l’enregistrement du réglage', () => {
    const { settings } = stubFoundry();
    settings.clear();
    expect(readCurrencyContext().currencyId).toBe('spheres');
  });

  it('enregistre dans Item Piles les monnaies de la monnaie choisie et le transformateur de prix', () => {
    const { API } = stubFoundry({ setting: 'boxings' });
    registerItemPilesIntegration();

    const [data] = API.addSystemIntegration.mock.calls[0] as unknown as [
      ReturnType<typeof buildIntegration>,
    ];
    expect(data.CURRENCIES).toEqual(buildCurrencies('boxings', registry(), index()));
    const price = {
      value: 3,
      currency: 'spheres',
      denomination: { primary: 'chip', secondary: 'ruby' },
    };
    expect(data.ITEM_COST_TRANSFORMER({ system: { price } })).toBe(6);
  });

  it('réapplique les monnaies dans Item Piles quand le MJ change de monnaie', async () => {
    const { API, register, settings } = stubFoundry();
    registerCurrencySetting();
    settings.set('cosmere-item-piles.currency', 'boxings');
    (register.mock.calls[0]?.[2] as { onChange(): void }).onChange();
    await vi.waitFor(() => expect(API.setSecondaryCurrencies).toHaveBeenCalledWith([]));
    expect(API.setCurrencies).toHaveBeenCalledWith(buildCurrencies('boxings', registry(), index()));
  });

  it('ne touche pas aux réglages d’Item Piles pour un joueur', async () => {
    const { API } = stubFoundry({ isGM: false });
    await applyCurrencies();
    expect(API.setCurrencies).not.toHaveBeenCalled();
  });
});
