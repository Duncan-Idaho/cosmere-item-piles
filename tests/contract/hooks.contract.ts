// Ce qu'Item Piles appelle et ce qu'il offre : les hooks que le module écoute (noms et arguments), les
// méthodes de son API publique et la configuration d'intégration. Vérifié sur son code à la version
// visée ; les appels sont lus dans ses sources, qu'on ne peut pas exécuter sans Foundry.
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { buildIntegration } from '../../src/item-piles';
import { sources } from './fetch';

const read = (path: string) => readFileSync(`${sources}/src/${path}`, 'utf8');
/** Le source sans retour à la ligne ni indentation, pour y chercher un appel. */
const flat = (path: string) => read(path).replace(/\s+/g, ' ');

const registered: string[] = [];
let HOOKS: Record<string, unknown>;

beforeAll(async () => {
  const register = (name: string) => registered.push(name);
  vi.stubGlobal('Hooks', { on: register, once: register });
  await import('../../src/main');
  ({
    default: { HOOKS },
  } = await import('item-piles/constants/constants.js'));
});
afterAll(() => vi.unstubAllGlobals());

/** Tous les noms de hooks qu'Item Piles déclare. */
const names = (node: unknown): string[] =>
  typeof node === 'string' ? [node] : Object.values(node as object).flatMap(names);

describe('hooks d’Item Piles', () => {
  it('tous ceux que le module écoute existent', () => {
    const listened = registered.filter((name) => name.startsWith('item-piles-'));
    expect(listened.length).toBeGreaterThan(4);
    expect(names(HOOKS)).toEqual(expect.arrayContaining(listened));
  });

  it.each([
    [
      'preCalculateTradeItems(vendeur, acheteur, paiement), avant de l’appliquer',
      'API/private-api.js',
      'Helpers.hooks.call(CONSTANTS.HOOKS.ITEM.PRE_CALC_TRADE, sellingActor, buyingActor, itemPrices,',
    ],
    [
      'tradeItems(vendeur, acheteur), chez tous',
      'API/private-api.js',
      'CALL_HOOK, CONSTANTS.HOOKS.ITEM.TRADE, sellerUuid, buyerUuid,',
    ],
    [
      'openInterface(fenêtre, marchand)',
      'applications/merchant-app/merchant-app.js',
      'callAll(CONSTANTS.HOOKS.OPEN_INTERFACE, this, merchant,',
    ],
    [
      'renderMerchantItem(ligne, objet)',
      'stores/pile-item.js',
      'Hooks.callAll(this.RENDER_HOOK, element, this.item)',
    ],
    [
      'la ligne d’un marchand appelle renderMerchantItem',
      'stores/merchant-store.js',
      'RENDER_HOOK = CONSTANTS.HOOKS.RENDER_MERCHANT_ITEM',
    ],
    [
      'la fenêtre d’un marchand s’appelle MerchantApp (hook render…)',
      'applications/merchant-app/merchant-app.js',
      'class MerchantApp extends SvelteApplication',
    ],
    [
      'la ligne d’un tas appelle renderPileItem',
      'stores/pile-item.js',
      'RENDER_HOOK = CONSTANTS.HOOKS.RENDER_PILE_ITEM',
    ],
    [
      'la barre du haut d’un marchand',
      'applications/merchant-app/MerchantTopBar.svelte',
      'merchant-top-bar',
    ],
    [
      'le nom d’une ligne de tas',
      'applications/item-pile-inventory-app/ListEntry.svelte',
      '<div class="item-piles-name-container"> <p',
    ],
    [
      'la carte d’un achat répété additionne le coût',
      'API/chat-api.js',
      'priceInformation.totalCurrencyCost += incomingPriceInformation.totalCurrencyCost',
    ],
    ['ready', 'module.js', 'Hooks.callAll(CONSTANTS.HOOKS.READY)'],
    [
      'la fenêtre de confirmation s’appelle TradeMerchantItemDialog (hook render…)',
      'applications/dialogs/trade-merchant-item-dialog/trade-merchant-item-dialog.js',
      'class TradeMerchantItemDialog extends SvelteApplication',
    ],
    [
      'la fenêtre reçoit item, seller, buyer',
      'applications/dialogs/trade-merchant-item-dialog/trade-merchant-item-dialog.js',
      'props: { item, seller, buyer,',
    ],
    [
      'la fenêtre d’un marchand porte son identifiant',
      'applications/merchant-app/merchant-app.js',
      'id: `item-pile-merchant-${merchant.id}-',
    ],
  ])('%s', (_, file, call) => {
    expect(flat(file)).toContain(call);
  });

  it('le paiement réécrit au hook est celui qu’Item Piles applique ensuite', () => {
    const source = flat('API/private-api.js');
    const hook = source.indexOf('HOOKS.ITEM.PRE_CALC_TRADE');
    const applied = source.slice(hook, source.indexOf('HOOKS.ITEM.TRADE, sellerUuid'));
    for (const list of ['sellerReceive', 'finalPrices', 'buyerChange', 'sellerChangeGiven']) {
      expect(applied, list).toContain(`itemPrices.${list}`);
    }
  });

  it('saute toujours les feuilles AppV2, que le module enveloppe lui-même', () => {
    expect(flat('libwrapper.js')).toContain('RENDER_STATES === undefined');
  });
});

describe('API publique et intégration', () => {
  it.each([
    'addSystemIntegration',
    'CURRENCIES',
    'setCurrencies',
    'setSecondaryCurrencies',
    'ITEM_SIMILARITIES',
    'setItemSimilarities',
    'isItemPileMerchant',
    'getActorCurrencies',
    'getActorFlagData',
    'getPricesForItem',
    'updateItemPile',
    'isValidItemPile',
    'renderItemPileInterface',
  ])('API.%s existe', (name) => {
    expect(read('API/api.js')).toMatch(new RegExp(`^\\s*static (async )?(get )?${name}\\b`, 'm'));
  });

  it('chaque clé de l’intégration est connue d’Item Piles', () => {
    // `addSystemIntegration` ignore les clés absentes de ses réglages par défaut (`insertKeys: false`).
    const defaults = read('systems.js');
    for (const key of Object.keys(buildIntegration())) {
      expect(defaults, key).toMatch(new RegExp(`\\b${key}\\b`));
    }
  });

  it('les raccourci et réglage qui ouvrent la feuille gardent leurs noms', () => {
    expect(read('hotkeys.js')).toContain('force-open-item-pile-inventory');
    expect(read('constants/settings.js')).toContain('invertSheetOpen');
  });

  it('les traductions d’Item Piles que le module reprend existent', () => {
    const lang = JSON.parse(readFileSync(`${sources}/languages/en.json`, 'utf8'));
    expect(lang['ITEM-PILES'].Applications.TradeMerchantItem.Change).toBeTruthy();
  });
});
