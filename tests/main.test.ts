// @vitest-environment happy-dom
// Le branchement des hooks : quels hooks, et avec quels arguments. Les modules appelés sont des
// doublures ; les noms et l'ordre des arguments côté Item Piles sont vérifiés sur son code par
// `tests/contract/`.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const calls = vi.hoisted(() => ({
  addIndexFields: vi.fn(),
  loadIndex: vi.fn(async () => {}),
  readCurrencyContext: vi.fn(() => ({ tag: 'contexte' })),
  registerCurrencySetting: vi.fn(),
  registerLimitedChangeSetting: vi.fn(),
  watchCurrencySetting: vi.fn(),
  registerItemPilesIntegration: vi.fn(),
  completeItemPilesIntegration: vi.fn(async () => {}),
  prepareMerchant: vi.fn(async () => true),
  shuffleMerchant: vi.fn(async () => true),
  displayMerchantItem: vi.fn<(...args: unknown[]) => void>(),
  displayChatMessage: vi.fn(),
  displayTradeDialog: vi.fn<(...args: unknown[]) => void>(),
  rewriteTradePrices: vi.fn<(...args: unknown[]) => unknown>(),
  refreshTradeDialogs: vi.fn(),
  registerExchangeSocket: vi.fn(),
  displayMerchantBar: vi.fn(),
  displayPileItem: vi.fn(),
  addDunToMerged: vi.fn(),
}));
vi.mock('../src/currency-context', () => calls);
vi.mock('../src/item-piles', () => calls);
vi.mock('../src/merchants', () => calls);
vi.mock('../src/price-display', () => calls);
vi.mock('../src/trade', () => calls);
vi.mock('../src/exchange', () => calls);

type Callback = (...args: unknown[]) => unknown;
let hooks: Map<string, { once: boolean; callback: Callback }>;
const api = {};
const game = {
  user: { id: 'mj' },
  users: { activeGM: { id: 'mj' } as { id: string } | null },
  i18n: { localize: (key: string) => `«${key}»` },
  itempiles: { API: api } as { API: object } | undefined,
};
const windows = { 1: { id: 'a' } };
const fire = (name: string, ...args: unknown[]) => hooks.get(name)!.callback(...args);

beforeEach(async () => {
  vi.resetModules();
  vi.clearAllMocks();
  hooks = new Map();
  const register = (once: boolean) => (name: string, callback: Callback) => {
    hooks.set(name, { once, callback });
    return 1;
  };
  vi.stubGlobal('Hooks', { on: register(false), once: register(true) });
  game.users.activeGM = { id: 'mj' };
  game.itempiles = { API: api };
  vi.stubGlobal('game', game);
  vi.stubGlobal('ui', { windows });
  vi.stubGlobal('fromUuidSync', (uuid: string) => ({ actor: { from: uuid } }));
  await import('../src/main');
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('hooks du module', () => {
  it('sont ceux-là, les uns une fois, les autres à chaque fois', () => {
    expect(Object.fromEntries([...hooks].map(([name, { once }]) => [name, once]))).toEqual({
      createSetting: false,
      updateSetting: false,
      init: true,
      setup: true,
      'item-piles-ready': true,
      'item-piles-openInterface': false,
      'item-piles-tradeItems': false,
      'item-piles-renderMerchantItem': false,
      renderChatMessageHTML: false,
      'item-piles-preCalculateTradeItems': false,
      renderTradeMerchantItemDialog: false,
      renderMerchantApp: false,
      'item-piles-renderPileItem': false,
      preUpdateChatMessage: false,
      'socketlib.ready': true,
      updateActor: false,
      updateToken: false,
    });
  });

  it('au démarrage : champs d’index, réglages, puis l’intégration', () => {
    fire('init');
    expect(calls.addIndexFields).toHaveBeenCalled();
    fire('setup');
    expect(calls.registerCurrencySetting).toHaveBeenCalled();
    expect(calls.registerLimitedChangeSetting).toHaveBeenCalled();
    expect(calls.loadIndex).toHaveBeenCalled();
    fire('item-piles-ready');
    expect(calls.registerItemPilesIntegration).toHaveBeenCalled();
    expect(calls.completeItemPilesIntegration).toHaveBeenCalled();
  });

  it('chaque écriture d’un réglage est suivie', () => {
    const setting = { key: 'item-piles.currencies' };
    fire('createSetting', setting, {});
    fire('updateSetting', setting, {});
    expect(calls.watchCurrencySetting.mock.calls.map(([first]) => first)).toEqual([
      setting,
      setting,
    ]);
  });

  it('openInterface(app, marchand) prépare le marchand', () => {
    const merchant = {};
    fire('item-piles-openInterface', {}, merchant, {});
    expect(calls.prepareMerchant).toHaveBeenCalledWith(api, merchant);
  });

  it('tradeItems(vendeur, acheteur) retire les deux, par UUID ou par document', () => {
    const buyer = { actor: { name: 'acheteur' } };
    fire('item-piles-tradeItems', 'Actor.vendeur', buyer);
    expect(calls.shuffleMerchant.mock.calls).toEqual([
      [api, { from: 'Actor.vendeur' }],
      [api, buyer.actor],
    ]);
  });

  it('tradeItems : le MJ actif seulement', () => {
    game.users.activeGM = { id: 'autre' };
    fire('item-piles-tradeItems', 'Actor.a', 'Actor.b');
    game.users.activeGM = null;
    fire('item-piles-tradeItems', 'Actor.a', 'Actor.b');
    expect(calls.shuffleMerchant).not.toHaveBeenCalled();
  });

  it('renderMerchantItem(élément, objet) écrit la valeur, avec les fenêtres ouvertes', () => {
    const element = document.createElement('div');
    const item = {};
    fire('item-piles-renderMerchantItem', element, item);
    expect(calls.displayMerchantItem).toHaveBeenCalledWith(
      element,
      item,
      api,
      expect.any(Function),
      [windows[1]],
    );
  });

  it('relit le contexte des monnaies au plus une fois par seconde', () => {
    vi.useFakeTimers({ now: 10_000 });
    fire('item-piles-renderMerchantItem', document.createElement('div'), {});
    const read = calls.displayMerchantItem.mock.calls[0]![3] as () => unknown;
    read();
    read();
    expect(calls.readCurrencyContext).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1001);
    read();
    expect(calls.readCurrencyContext).toHaveBeenCalledTimes(2);
  });

  it('renderChatMessageHTML(message, élément) écrit la valeur de la carte', () => {
    const message = {};
    const html = document.createElement('li');
    fire('renderChatMessageHTML', message, html);
    expect(calls.displayChatMessage).toHaveBeenCalledWith(message, html, expect.any(Function));
    fire('renderChatMessageHTML', message, [html]); // pas un élément (ancien rendu jQuery).
    expect(calls.displayChatMessage).toHaveBeenCalledTimes(1);
  });

  it('preCalculateTradeItems(vendeur, acheteur, prix) réécrit le paiement', () => {
    const [seller, buyer, prices] = [{}, {}, {}];
    fire('item-piles-preCalculateTradeItems', seller, buyer, prices, 'userId', 'interactionId');
    expect(calls.rewriteTradePrices).toHaveBeenCalledWith(
      api,
      { tag: 'contexte' },
      seller,
      buyer,
      prices,
    );
  });

  it('annule l’échange que la commission rend trop cher, et lui seul', () => {
    const trade = () => fire('item-piles-preCalculateTradeItems', {}, {}, {});
    calls.rewriteTradePrices.mockReturnValueOnce('short');
    expect(trade()).toBe(false);
    for (const result of [true, false]) {
      calls.rewriteTradePrices.mockReturnValueOnce(result);
      expect(trade()).not.toBe(false);
    }
  });

  it('un achat ajouté à une carte de chat : la part en dun du dernier échange suit', () => {
    const before = [{ totalCurrencyCost: 1 }];
    const after = [{ totalCurrencyCost: 2 }];
    const flags = (data: object) => ({ flags: { 'item-piles': { data } } });
    const update = (source: string) =>
      fire(
        'preUpdateChatMessage',
        { _source: flags({ source, target: 'b', priceInformation: before }) },
        flags({ priceInformation: after }),
      );
    fire('item-piles-tradeItems', { uuid: 'a' }, 'b', { cosmereDun: 5 });
    update('autre');
    expect(calls.addDunToMerged).not.toHaveBeenCalled();
    update('a');
    expect(calls.addDunToMerged).toHaveBeenCalledWith(before, after, 5);
    fire('preUpdateChatMessage', {}, { content: 'x' });
    expect(calls.addDunToMerged).toHaveBeenCalledTimes(1);
  });

  it('la barre d’un marchand : à son rendu, puis quand un acteur change', () => {
    vi.useFakeTimers();
    const app = { id: 'item-pile-merchant-m1' };
    fire('renderMerchantApp', app);
    vi.advanceTimersByTime(0);
    expect(calls.displayMerchantBar).toHaveBeenCalledWith(
      app,
      api,
      expect.any(Function),
      expect.any(Function),
    );
    vi.runAllTimers();
    calls.displayMerchantBar.mockClear();
    vi.stubGlobal('ui', { windows: { 1: app, 2: { id: 'autre' } } });
    fire('updateActor', {}, {});
    vi.runAllTimers();
    expect(calls.displayMerchantBar).toHaveBeenCalledTimes(1);
  });

  it('une erreur du calcul laisse le paiement à Item Piles, sans annuler l’échange', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    calls.rewriteTradePrices.mockImplementationOnce(() => {
      throw new Error('raté');
    });
    expect(fire('item-piles-preCalculateTradeItems', {}, {}, {})).not.toBe(false);
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it('renderTradeMerchantItemDialog(app) affiche le paiement une fois la fenêtre en place', () => {
    vi.useFakeTimers();
    const props = { item: {} };
    fire('renderTradeMerchantItemDialog', { id: 'dialogue', options: { svelte: { props } } });
    const root = document.createElement('div');
    root.id = 'dialogue';
    document.body.append(root);
    vi.advanceTimersByTime(100);
    expect(calls.displayTradeDialog).toHaveBeenCalledWith(
      root,
      props,
      api,
      expect.any(Function),
      expect.any(Function),
    );
    const localize = calls.displayTradeDialog.mock.calls[0]![4] as (key: string) => string;
    expect(localize('clé')).toBe('«clé»');
    root.remove();
  });

  it.each(['updateActor', 'updateToken'])(
    '%s : les fenêtres d’achat ouvertes se refont',
    (hook) => {
      vi.useFakeTimers();
      fire(hook, {}, {});
      vi.runAllTimers();
      expect(calls.refreshTradeDialogs).toHaveBeenCalled();
    },
  );

  it('sans Item Piles, aucun hook ne fait rien', () => {
    vi.useFakeTimers();
    game.itempiles = undefined;
    fire('item-piles-openInterface', {}, {});
    fire('item-piles-tradeItems', 'Actor.a', 'Actor.b');
    fire('item-piles-renderMerchantItem', document.createElement('div'), {});
    fire('item-piles-preCalculateTradeItems', {}, {}, {});
    fire('renderMerchantApp', { id: 'x' });
    fire('item-piles-renderPileItem', document.createElement('div'), {});
    fire('renderTradeMerchantItemDialog', { id: 'x', options: { svelte: { props: {} } } });
    vi.runAllTimers();
    for (const name of [
      'prepareMerchant',
      'shuffleMerchant',
      'displayMerchantItem',
      'rewriteTradePrices',
      'displayTradeDialog',
      'displayMerchantBar',
      'displayPileItem',
    ] as const) {
      expect(calls[name], name).not.toHaveBeenCalled();
    }
  });
});
