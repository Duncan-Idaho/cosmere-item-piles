import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  addIndexFields,
  applyCurrencies,
  countWorldMoney,
  loadIndex,
  syncCurrencies,
  readCurrencyContext,
  registerCurrencySetting,
  registerLimitedChangeSetting,
} from '../src/currency-context';
import { buildCurrencies } from '../src/currencies';
import {
  buildIntegration,
  completeItemPilesIntegration,
  registerItemPilesIntegration,
} from '../src/item-piles';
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
  stored = [] as object[],
  // Comme Foundry : avant `getIndex`, l'index n'a pas les champs demandés (`system`).
  indexed = true,
} = {}) {
  const settings = new Map<string, unknown>([['cosmere-item-piles.currency', setting]]);
  const API = {
    addSystemIntegration: vi.fn(),
    CURRENCIES: stored,
    setCurrencies: vi.fn(async () => {}),
    setSecondaryCurrencies: vi.fn(async () => {}),
  };
  const register = vi.fn();
  let current = indexed ? entries : entries.map((entry) => ({ ...entry, system: undefined }));
  const pack = {
    get index() {
      return current;
    },
    getIndex: vi.fn(async () => (current = entries)),
  };
  vi.stubGlobal('fromUuid', async (uuid: string) => ({ toObject: () => ({ source: uuid }) }));
  vi.stubGlobal('CONFIG', { COSMERE: { currencies: registry() }, Item: { dataModels: {} } });
  vi.stubGlobal('game', {
    user: { isGM },
    i18n: { localize: (key: string) => `«${key}»` },
    packs: new Map([['cosmere-rpg.items', pack]]),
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
  return { API, register, settings, pack };
}

/** Les monnaies telles qu'elles sont écrites dans Item Piles : avec les données de leur objet. */
const withItems = (currencyId: string) =>
  buildCurrencies(currencyId, registry(), index(), (key) => `«${key}»`).map((currency) => ({
    ...currency,
    data: { ...currency.data, item: { source: currency.data.uuid } },
  }));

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

  it('nomme une monnaie par son identifiant quand le système n’en traduit pas le libellé', () => {
    const { register } = stubFoundry();
    const translations: Record<string, string> = { 'SYSTEME.Monnaie.Spheres': 'Traduite' };
    vi.stubGlobal('game', {
      ...game,
      i18n: { localize: (key: string) => translations[key] ?? key },
    });
    registerCurrencySetting();
    expect(register.mock.calls[0]?.[2]).toMatchObject({
      choices: { spheres: 'Traduite', boxings: 'Boxings' },
    });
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
    expect(data.ITEM_COST_TRANSFORMER({ system: { price } })).toBe(0.06); // 6 en base, en pièces de 100 (principale de la monnaie choisie).
  });

  it('réapplique les monnaies dans Item Piles quand le MJ change de monnaie', async () => {
    const { API, register, settings } = stubFoundry();
    registerCurrencySetting();
    settings.set('cosmere-item-piles.currency', 'boxings');
    (register.mock.calls[0]?.[2] as { onChange(): void }).onChange();
    await vi.waitFor(() => expect(API.setSecondaryCurrencies).toHaveBeenCalledWith([]));
    expect(API.setCurrencies).toHaveBeenCalledWith(withItems('boxings'));
  });

  it('demande à Foundry d’indexer le compendium avec les champs des monnaies', async () => {
    const { pack } = stubFoundry({ indexed: false });
    expect(readCurrencyContext().currencyId).toBeUndefined();
    await loadIndex();
    expect(pack.getIndex).toHaveBeenCalledWith({ fields: ['system.isMoney', 'system.price'] });
    expect(readCurrencyContext().currencyId).toBe('spheres');
  });

  it('réenregistre l’intégration si le compendium n’était pas encore indexé', async () => {
    const { API } = stubFoundry({ indexed: false });
    registerItemPilesIntegration();
    await completeItemPilesIntegration();

    const calls = API.addSystemIntegration.mock.calls as unknown as [{ CURRENCIES: object[] }][];
    expect(calls.map(([data]) => data.CURRENCIES.length)).toEqual([0, 9]);
    expect(API.setCurrencies).toHaveBeenCalledWith(withItems('spheres'));
  });

  it('ne réenregistre pas une intégration déjà complète', async () => {
    const { API } = stubFoundry();
    registerItemPilesIntegration();
    await completeItemPilesIntegration();
    expect(API.addSystemIntegration).toHaveBeenCalledTimes(1);
  });

  it('remplit les monnaies restées vides dans Item Piles', async () => {
    const { API } = stubFoundry();
    await syncCurrencies();
    expect(API.setCurrencies).toHaveBeenCalledWith(withItems('spheres'));
  });

  it('suit la monnaie du monde quand Item Piles a encore celle d’une autre', async () => {
    const { API } = stubFoundry({
      stored: buildCurrencies('spheres', registry(), index()),
      actors: [{ items: [money('boxings')] }],
    });
    await syncCurrencies();
    expect(API.setCurrencies).toHaveBeenCalledWith(withItems('boxings'));
  });

  it('laisse les monnaies du MJ : bonne monnaie, même réduite, ou monnaie à lui', async () => {
    const subset = buildCurrencies('spheres', registry(), index()).slice(0, 2);
    const custom = [
      ...buildCurrencies('boxings', registry(), index()),
      { data: { uuid: 'Item.a-moi' } },
    ];
    for (const stored of [subset, custom]) {
      const { API } = stubFoundry({ stored });
      await syncCurrencies();
      expect(API.setCurrencies).not.toHaveBeenCalled();
    }
  });

  it('ne touche pas aux réglages d’Item Piles pour un joueur', async () => {
    const { API } = stubFoundry({ isGM: false });
    await applyCurrencies();
    expect(API.setCurrencies).not.toHaveBeenCalled();
  });
});

describe('réglage de la réserve limitée', () => {
  it('réglage du monde, désactivé par défaut', () => {
    const { register } = stubFoundry();
    registerLimitedChangeSetting();
    expect(register).toHaveBeenCalledWith(
      'cosmere-item-piles',
      'limitedChange',
      expect.objectContaining({ scope: 'world', config: true, type: Boolean, default: false }),
    );
  });

  it('lu dans le contexte des monnaies', () => {
    const { settings } = stubFoundry();
    expect(readCurrencyContext().limitedChange).toBe(false);
    settings.set('cosmere-item-piles.limitedChange', true);
    expect(readCurrencyContext().limitedChange).toBe(true);
  });
});

describe('marchands au changement de monnaie', () => {
  // L'ancienne liste du monde (sphères) et des marchands : des acteurs dont un réglé par le MJ, un
  // jeton non lié et un jeton lié (déjà compté parmi les acteurs).
  function stubMerchants() {
    const previous = buildCurrencies('spheres', registry(), index());
    const { API } = stubFoundry({ setting: 'boxings', stored: previous });
    const actor = { name: 'acteur' };
    const unlinked = { name: 'jeton non lié' };
    const custom = { name: 'réglé par le MJ' };
    vi.stubGlobal('game', {
      ...game,
      actors: [actor, custom],
      scenes: [
        {
          tokens: [
            { actorLink: false, actor: unlinked },
            { actorLink: true, actor: { name: 'jeton lié' } },
            { actorLink: false, actor: null },
          ],
        },
        {},
      ],
    });
    const updateItemPile = vi.fn<(target: object, data: object) => Promise<void>>(async () => {});
    Object.assign(API, {
      isItemPileMerchant: () => true,
      getActorCurrencies: (target: object) => (target === custom ? previous.slice(0, 2) : previous),
      updateItemPile,
      setCurrencies: vi.fn(async (currencies: object[]) => {
        API.CURRENCIES = currencies;
      }),
    });
    return { actor, unlinked, updateItemPile };
  }

  it('retire dans la nouvelle monnaie les marchands tirés dans l’ancienne', async () => {
    const { actor, unlinked, updateItemPile } = stubMerchants();
    await applyCurrencies();
    expect(updateItemPile.mock.calls.map(([target]) => target)).toEqual([actor, unlinked]);
    const [, data] = updateItemPile.mock.calls[0]!;
    expect((data as { overrideCurrencies: object[] }).overrideCurrencies).toHaveLength(7);
  });

  it('un marchand qui échoue n’arrête pas les autres', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { updateItemPile } = stubMerchants();
    updateItemPile.mockRejectedValueOnce(new Error('refus'));
    await applyCurrencies();
    expect(updateItemPile).toHaveBeenCalledTimes(2);
    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });
});
