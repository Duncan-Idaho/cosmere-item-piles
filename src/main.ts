import {
  addIndexFields,
  loadIndex,
  readCurrencyContext,
  registerCurrencySetting,
  registerLimitedChangeSetting,
  watchCurrencySetting,
} from './currency-context';
import type { TradePriceInformation } from './currencies';
import { displayMerchantBar, displayPileItem, registerExchangeSocket } from './exchange';
import { completeItemPilesIntegration, registerItemPilesIntegration } from './item-piles';
import { prepareMerchant, shuffleMerchant, type MerchantApi } from './merchants';
import { addDunToMerged, displayChatMessage, displayMerchantItem } from './price-display';
import {
  displayTradeDialog,
  refreshTradeDialogs,
  rewriteTradePrices,
  type ItemPrices,
  type TradeApi,
  type TradeDialogProps,
} from './trade';

Hooks.once('init', addIndexFields);
Hooks.once('setup', () => {
  registerCurrencySetting();
  registerLimitedChangeSetting();
  void loadIndex();
});

// Hooks d'Item Piles, inconnus des types de Foundry.
const on = Hooks.on as (hook: string, callback: (...args: never[]) => unknown) => number;
const once = Hooks.once as (hook: string, callback: () => void) => number;

interface LooseGame {
  user?: { id?: string };
  users?: { activeGM?: { id?: string } | null };
  i18n?: { localize(key: string): string };
  itempiles?: { API: MerchantApi & TradeApi & Parameters<typeof displayMerchantItem>[2] };
}
const foundryGame = () => game as unknown as LooseGame;
const api = () => foundryGame().itempiles?.API;

// Le contexte des monnaies, relu au plus une fois par seconde : une fenêtre de marchand rend une ligne
// par objet.
let cached: { at: number; context: ReturnType<typeof readCurrencyContext> } | undefined;
function currencyContext() {
  const now = Date.now();
  if (!cached || now - cached.at > 1000) cached = { at: now, context: readCurrencyContext() };
  return cached.context;
}

const localize = (key: string) => foundryGame().i18n?.localize(key) ?? key;

once.call(Hooks, 'socketlib.ready', () => {
  registerExchangeSocket(api, readCurrencyContext, localize);
});

once.call(Hooks, 'item-piles-ready', () => {
  registerItemPilesIntegration();
  void completeItemPilesIntegration();
});

// Les monnaies qu'Item Piles réécrit sans leurs objets (voir `restoreCurrencyData`).
on.call(Hooks, 'createSetting', watchCurrencySetting);
on.call(Hooks, 'updateSetting', watchCurrencySetting);

// Un premier tirage des monnaies à l'ouverture d'un marchand qui n'en a pas encore.
on.call(Hooks, 'item-piles-openInterface', (_app: unknown, merchant: object) => {
  const itempiles = api();
  if (itempiles && merchant) void prepareMerchant(itempiles, merchant);
});

const uuidOf = (party: unknown) =>
  typeof party === 'string' ? party : (party as { uuid?: string } | null)?.uuid;

// La part payée en dun du dernier échange, pour la carte de chat qui le recevra.
let lastDun = { parties: '', value: 0 };
interface TradeFlags {
  source?: string;
  target?: string;
  priceInformation?: TradePriceInformation[];
}
const tradeFlags = (data: unknown) =>
  (data as { flags?: { 'item-piles'?: { data?: TradeFlags } } } | undefined)?.flags?.['item-piles']
    ?.data;
on.call(Hooks, 'preUpdateChatMessage', (message: { _source?: object }, changes: object) => {
  const before = tradeFlags(message._source ?? message);
  const after = tradeFlags(changes)?.priceInformation;
  if (!before?.priceInformation || !Array.isArray(after)) return;
  if (lastDun.parties !== `${before.source}|${before.target}`) return;
  addDunToMerged(before.priceInformation, after, lastDun.value);
});

// Après chaque échange, un nouveau tirage, par le MJ actif seulement (le hook est appelé partout,
// avec les documents du vendeur et de l'acheteur, ou leurs UUID).
on.call(Hooks, 'item-piles-tradeItems', (seller: unknown, buyer: unknown, prices?: ItemPrices) => {
  lastDun = { parties: `${uuidOf(seller)}|${uuidOf(buyer)}`, value: prices?.cosmereDun ?? 0 };
  const itempiles = api();
  const { user, users } = foundryGame();
  if (!itempiles || !user?.id || users?.activeGM?.id !== user.id) return;
  for (const party of [seller, buyer]) {
    const document = (typeof party === 'string' ? fromUuidSync(party) : party) as {
      actor?: object;
    } | null;
    const actor = document?.actor ?? document;
    if (actor) void shuffleMerchant(itempiles, actor);
  }
});

on.call(Hooks, 'item-piles-renderMerchantItem', (element: HTMLElement, item: object) => {
  const itempiles = api();
  if (!itempiles || !element) return;
  const windows = Object.values(ui.windows) as unknown as Parameters<typeof displayMerchantItem>[4];
  displayMerchantItem(element, item, itempiles, currencyContext, windows);
});

on.call(Hooks, 'item-piles-renderPileItem', (element: HTMLElement, item: object) => {
  const itempiles = api();
  if (itempiles && element && item) displayPileItem(element, item, itempiles, currencyContext());
});

// La barre des sphères dun, en haut de la fenêtre d'un marchand.
type BarWindow = Parameters<typeof displayMerchantBar>[0];
function showMerchantBar(app: BarWindow) {
  const itempiles = api();
  if (!itempiles) return;
  try {
    displayMerchantBar(app, itempiles, currencyContext, localize);
  } catch (error) {
    console.warn('cosmere-item-piles | échange de sphères indisponible', error);
  }
}
on.call(Hooks, 'renderMerchantApp', (app: BarWindow) => {
  setTimeout(() => showMerchantBar(app), 0);
  setTimeout(() => showMerchantBar(app), 100);
});
function refreshMerchantBars() {
  for (const app of Object.values(ui.windows) as unknown as BarWindow[]) {
    if (String(app.id).startsWith('item-pile-merchant-')) showMerchantBar(app);
  }
}

on.call(Hooks, 'renderChatMessageHTML', (message: object, html: HTMLElement) => {
  if (html instanceof HTMLElement) displayChatMessage(message, html, currencyContext);
});

// Les sphères échangées sont celles du module : dans l'échange (chez le MJ, avant qu'Item Piles
// n'applique son paiement) et dans la fenêtre de confirmation, avec le même calcul.
on.call(
  Hooks,
  'item-piles-preCalculateTradeItems',
  (seller: object, buyer: object, prices: ItemPrices) => {
    const itempiles = api();
    if (!itempiles || !seller || !buyer || !prices) return;
    try {
      const context = readCurrencyContext();
      // Commission retenue, l'acheteur n'a pas de quoi payer : l'échange n'a pas lieu.
      if (rewriteTradePrices(itempiles, context, seller, buyer, prices) === 'short') return false;
    } catch (error) {
      console.warn('cosmere-item-piles | paiement laissé à Item Piles', error);
    }
  },
);

// Les monnaies d'un marchand changent par son acteur ou son jeton (acteur non lié).
for (const hook of ['updateActor', 'updateToken']) {
  on.call(Hooks, hook, () => {
    setTimeout(refreshTradeDialogs, 0);
    setTimeout(refreshMerchantBars, 0);
  });
}

// La fenêtre est rendue en deux temps (Svelte, puis la fenêtre Foundry) : on attend qu'elle soit en
// place dans la page, retrouvée par son identifiant.
on.call(
  Hooks,
  'renderTradeMerchantItemDialog',
  (app: { id?: string; options?: { svelte?: { props?: TradeDialogProps } } }) => {
    const itempiles = api();
    const props = app.options?.svelte?.props;
    if (!itempiles || !props || !app.id) return;
    const show = () => {
      const root = document.getElementById(app.id!);
      if (root) displayTradeDialog(root, props, itempiles, currencyContext, localize);
    };
    setTimeout(show, 0);
    setTimeout(show, 100);
  },
);
