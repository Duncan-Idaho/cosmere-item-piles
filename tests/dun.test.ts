// Les sphères dun dans les monnaies d'Item Piles : présentes avec le Handbook, sans effet sans lui.
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildCurrencies,
  chargedByDun,
  currenciesAreStale,
  DUN,
  isShuffleOf,
  shuffleCurrencies,
  withDun,
  type ItemPilesCurrency,
} from '../src/currencies';
import {
  countWorldMoney,
  itemSimilarities,
  readCurrencyContext,
  registerCurrencySetting,
  restoreCurrencyData,
  syncCurrencies,
  watchCurrencySetting,
} from '../src/currency-context';
import { buildIntegration } from '../src/item-piles';
import { cleanFee, isManaged, merchantFee, refreshMerchantDun } from '../src/merchants';
import { fullSpheres, index, registry, registryWithDun } from './fixtures/currencies';
import { dunWorld } from './fixtures/trade';

const { context, currencies } = dunWorld();
const states = chargedByDun(context.index);
const isDun = ({ data }: { data?: { uuid?: string } }) => states.has(data?.uuid ?? '');
const charged = buildCurrencies('spheres', registry(), fullSpheres(), context.localize);

afterEach(() => vi.unstubAllGlobals());

describe('liste des monnaies', () => {
  it('une dun par sphère chargée, au même taux, derrière les chargées de même valeur', () => {
    expect(currencies).toHaveLength(60);
    expect(currencies.filter(isDun)).toHaveLength(30);
    expect(currencies[0]).toMatchObject({ primary: true });
    expect(isDun(currencies[0]!)).toBe(false);
    currencies.forEach((currency, i) => {
      const next = currencies[i + 1];
      if (next?.exchangeRate === currency.exchangeRate) {
        expect(isDun(currency) && !isDun(next)).toBe(false);
      }
    });
  });

  it('les chargées sont celles d’un monde sans dun : identifiants, taux, ordre', () => {
    const strip = ({ data, ...rest }: ItemPilesCurrency) => ({ ...rest, uuid: data.uuid });
    expect(currencies.filter((c) => !isDun(c)).map(strip)).toEqual(charged.map(strip));
  });

  it('les identifiants de texte restent uniques, et disent dun', () => {
    const ids = currencies.map((c) => c.abbreviation.toLowerCase());
    expect(new Set(ids).size).toBe(60);
    expect(currencies.filter(isDun).every((c) => c.abbreviation.includes('-dun'))).toBe(true);
  });

  it('un UUID valide pour Foundry, et un nom qui dit l’état', () => {
    for (const { data, name } of currencies.filter(isDun)) {
      expect(data.uuid).toMatch(/^Compendium\.cosmere-rpg\.items\.Item\.[A-Za-z0-9]{16}$/);
      expect(name).toMatch(/ \(dun\)$/);
      expect(data.item).toMatchObject({ system: { isMoney: true, price: { currency: DUN } } });
    }
  });

  it('sans monnaie dun au registre, rien ne change', () => {
    const entries = index();
    expect(withDun(entries, registry())).toBe(entries);
    expect(itemSimilarities(registry())).toEqual(['name', 'type']);
  });

  it('en boxings, pas de dun même avec le Handbook', () => {
    const known = registryWithDun();
    expect(buildCurrencies('boxings', known, withDun(index(), known))).toEqual(
      buildCurrencies('boxings', registry(), index()),
    );
  });

  it('un tirage laisse les dun derrière les chargées', () => {
    const drawn = shuffleCurrencies(currencies);
    expect(isShuffleOf(drawn, currencies)).toBe(true);
    drawn.forEach((currency, i) => {
      const next = drawn[i + 1];
      if (next?.exchangeRate === currency.exchangeRate) {
        expect(isDun(currency) && !isDun(next)).toBe(false);
      }
    });
  });
});

describe('mise à jour des réglages', () => {
  const managed = [...currencies];

  it('ajoute les dun à la liste complète d’un monde qui active le Handbook', () => {
    expect(currenciesAreStale(charged, currencies, managed)).toBe(true);
    expect(currenciesAreStale(currencies, currencies, managed)).toBe(false);
  });

  it('les retire quand le Handbook n’est plus là', () => {
    expect(currenciesAreStale(currencies, charged, charged)).toBe(true);
  });

  it('laisse une liste que le MJ a réduite ou complétée', () => {
    expect(currenciesAreStale(charged.slice(0, 5), currencies, managed)).toBe(false);
    const own = { ...charged[0]!, data: { uuid: 'Item.a-moi' } };
    expect(currenciesAreStale([...charged, own], currencies, managed)).toBe(false);
  });

  it('réécrit des dun sans les données de leur objet : Item Piles les ignorerait', () => {
    const bare = currencies.map((c) => ({ ...c, data: { uuid: c.data.uuid } }));
    expect(currenciesAreStale(bare, currencies, managed)).toBe(true);
  });
});

describe('dans Foundry', () => {
  function stub({
    stored = charged as object[],
    similarities = ['name', 'type'],
    dun = true,
    isGM = true,
  } = {}) {
    const API = {
      CURRENCIES: stored,
      ITEM_SIMILARITIES: similarities,
      setItemSimilarities: vi.fn(async () => {}),
      setCurrencies: vi.fn(async (list: object[]) => void (API.CURRENCIES = list)),
      setSecondaryCurrencies: vi.fn(async () => {}),
    };
    const register = vi.fn();
    vi.stubGlobal('fromUuid', async (uuid: string) => {
      const entry = fullSpheres().find((e) => uuid.endsWith(`.${e._id}`));
      return entry ? { toObject: () => ({ ...entry }) } : null;
    });
    vi.stubGlobal('CONFIG', {
      COSMERE: { currencies: dun ? registryWithDun() : registry() },
      Item: { dataModels: {} },
    });
    vi.stubGlobal('game', {
      user: { isGM },
      i18n: { localize: context.localize },
      packs: new Map([['cosmere-rpg.items', { index: fullSpheres() }]]),
      items: [{ system: { isMoney: true, price: { currency: 'dun' } } }],
      settings: { register, get: () => 'auto' },
      itempiles: { API },
    });
    return { API, register };
  }

  it('écrit les dun avec leur objet, et distingue les états à l’empilement', async () => {
    const { API } = stub();
    await syncCurrencies();
    expect(API.setItemSimilarities).toHaveBeenCalledWith(['name', 'type', 'system.price.currency']);
    const written = API.setCurrencies.mock.calls[0]![0] as ItemPilesCurrency[];
    expect(written).toHaveLength(60);
    for (const { data } of written.filter(isDun)) {
      expect(data.item).toMatchObject({ system: { price: { currency: 'dun' } } });
    }
    API.ITEM_SIMILARITIES.push('system.price.currency');
    vi.clearAllMocks();
    await syncCurrencies();
    expect(API.setCurrencies).not.toHaveBeenCalled();
    expect(API.setItemSimilarities).not.toHaveBeenCalled();
  });

  it('sans dun au registre, n’écrit rien', async () => {
    const { API } = stub({ dun: false });
    await syncCurrencies();
    expect(API.setItemSimilarities).not.toHaveBeenCalled();
    expect(API.setCurrencies).not.toHaveBeenCalled();
    expect(buildIntegration({}, readCurrencyContext).ITEM_SIMILARITIES).toEqual(['name', 'type']);
  });

  // Les défauts de l'intégration, qu'Item Piles réapplique à la première ouverture : sans objets.
  const bare = () => currencies.map((c) => ({ ...c, type: 'item', data: { uuid: c.data.uuid } }));

  it('rend leur objet aux monnaies qu’Item Piles vient de réécrire sans lui', async () => {
    const { API } = stub({ stored: bare().slice(0, 12) });
    await restoreCurrencyData();
    const written = API.setCurrencies.mock.calls[0]![0] as ItemPilesCurrency[];
    // La liste en place, ni complétée ni réordonnée.
    expect(written.map((c) => c.data.uuid)).toEqual(
      bare()
        .slice(0, 12)
        .map((c) => c.data.uuid),
    );
    for (const currency of written) {
      expect(currency.data.item).toMatchObject({
        system: { price: { currency: isDun(currency) ? 'dun' : 'spheres' } },
      });
    }
    vi.clearAllMocks();
    await restoreCurrencyData();
    expect(API.setCurrencies).not.toHaveBeenCalled();
  });

  it('ne touche à rien si aucune dun ne manque de données, ni chez un joueur', async () => {
    const { API } = stub({ stored: bare().filter((c) => !isDun(c)) });
    await restoreCurrencyData();
    expect(API.setCurrencies).not.toHaveBeenCalled();
    const player = stub({ stored: bare(), isGM: false });
    await restoreCurrencyData();
    expect(player.API.setCurrencies).not.toHaveBeenCalled();
  });

  it('après les écritures d’Item Piles, une seule réparation', async () => {
    vi.useFakeTimers();
    const { API } = stub({ stored: bare() });
    watchCurrencySetting({ key: 'item-piles.decimals' });
    await vi.runAllTimersAsync();
    expect(API.setCurrencies).not.toHaveBeenCalled();
    for (let write = 0; write < 3; write++) {
      watchCurrencySetting({ key: 'item-piles.currencies' });
      await vi.advanceTimersByTimeAsync(100);
    }
    expect(API.setCurrencies).not.toHaveBeenCalled();
    await vi.runAllTimersAsync();
    expect(API.setCurrencies).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
  });

  it('les dun ne sont pas une monnaie à choisir, et comptent comme des sphères', () => {
    const { register } = stub();
    expect(countWorldMoney()).toEqual({ spheres: 1 });
    expect(readCurrencyContext().currencyId).toBe('spheres');
    registerCurrencySetting();
    expect(Object.keys((register.mock.calls[0]![2] as { choices: object }).choices)).toEqual([
      'auto',
      'spheres',
      'boxings',
    ]);
  });
});

describe('marchands', () => {
  const api = (list: object[]) => ({
    CURRENCIES: currencies,
    isItemPileMerchant: () => true,
    getActorCurrencies: () => list as typeof currencies,
    updateItemPile: vi.fn(async () => {}),
  });

  it('un tirage d’avant les dun reste au module, et les reçoit', async () => {
    const old = api(charged);
    expect(isManaged(old, {})).toBe(true);
    expect(await refreshMerchantDun(old, {})).toBe(true);
    const [, data] = old.updateItemPile.mock.calls[0] as unknown as [
      object,
      { overrideCurrencies: object[] },
    ];
    expect(data.overrideCurrencies).toHaveLength(60);
  });

  it('un marchand à jour, ou réglé par le MJ, ne change pas', async () => {
    for (const list of [currencies, charged.slice(0, 4)]) {
      const current = api(list);
      expect(await refreshMerchantDun(current, {})).toBe(false);
      expect(current.updateItemPile).not.toHaveBeenCalled();
    }
  });

  it('la commission : un pour cent entier de 0 à 100, 0 par défaut', () => {
    expect([10, '12.4', -3, 250, 'x', undefined].map(cleanFee)).toEqual([10, 12, 0, 100, 0, 0]);
    expect(merchantFee({})).toBe(0);
    expect(merchantFee({ flags: { 'cosmere-item-piles': { dunFee: 15 } } })).toBe(15);
  });
});
