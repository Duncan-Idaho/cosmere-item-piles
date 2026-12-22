// Le lien entre les monnaies (fonctions pures de `currencies.ts`) et Foundry : registre du système,
// index du compendium, réglage du MJ, objets du monde.
import { MODULE_ID } from './constants';
import { refreshMerchantDun, shuffleMerchant, type MerchantApi } from './merchants';
import {
  AUTO,
  CHARGED,
  DUN,
  INDEX_FIELDS,
  ITEMS_PACK,
  availableCurrencies,
  buildCurrencies,
  chooseCurrency,
  chargedByDun,
  currenciesAreStale,
  dunCurrency,
  dunItemData,
  isDunUuid,
  type CurrencyRegistry,
  type IndexEntry,
  withDun,
  type PriceData,
} from './currencies';

/** Le chemin qui distingue deux piles de même nom et d'état différent (`ITEM_SIMILARITIES`). */
const STATE_PATH = 'system.price.currency';

export const CURRENCY_SETTING = 'currency';
export const LIMITED_CHANGE_SETTING = 'limitedChange';

/** Ce qu'il faut pour calculer les monnaies d'Item Piles et les prix. */
export interface CurrencyContext {
  registry: CurrencyRegistry;
  index: IndexEntry[];
  currencyId: string | undefined;
  localize?: (key: string) => string;
  /** Option : un marchand à réserve limitée ne rend que les sphères qu'il possède. */
  limitedChange?: boolean;
}

interface LooseItem {
  system?: { isMoney?: boolean; price?: PriceData };
}

interface LooseGame {
  user?: { id?: string; isGM?: boolean };
  users?: { activeGM?: { id?: string } | null };
  i18n?: { localize(key: string): string };
  packs?: {
    get(
      id: string,
    ):
      | { index?: Iterable<IndexEntry>; getIndex?(options: { fields: string[] }): Promise<unknown> }
      | undefined;
  };
  items?: Iterable<LooseItem>;
  actors?: Iterable<{ items?: Iterable<LooseItem> }>;
  scenes?: Iterable<{ tokens?: Iterable<{ actorLink?: boolean; actor?: object | null }> }>;
  settings?: {
    register(namespace: string, key: string, data: object): void;
    get(namespace: string, key: string): unknown;
  };
  itempiles?: {
    API: Partial<MerchantApi> & {
      CURRENCIES?: { data?: { uuid?: string; item?: object }; exchangeRate?: number }[];
      setCurrencies(currencies: object[]): Promise<unknown>;
      setSecondaryCurrencies(currencies: object[]): Promise<unknown>;
      ITEM_SIMILARITIES?: string[];
      setItemSimilarities?(paths: string[]): Promise<unknown>;
    };
  };
}

interface LooseConfig {
  COSMERE?: { currencies?: CurrencyRegistry };
  Item?: { compendiumIndexFields?: string[] };
}

const foundryGame = () => game as unknown as LooseGame;
const foundryConfig = () => CONFIG as unknown as LooseConfig;
const localize = (key: string) => foundryGame().i18n?.localize(key) ?? key;

/**
 * À `init` : Foundry indexe alors les compendiums avec ces champs en plus, ce qui permet de reconnaître
 * les objets de monnaie sans charger leurs documents.
 */
export function addIndexFields(): void {
  const item = (foundryConfig().Item ??= {});
  const fields = (item.compendiumIndexFields ??= []);
  for (const field of INDEX_FIELDS) if (!fields.includes(field)) fields.push(field);
}

export function readRegistry(): CurrencyRegistry {
  return foundryConfig().COSMERE?.currencies ?? {};
}

/**
 * Foundry n'ajoute les champs de `compendiumIndexFields` à un index que sur un appel à `getIndex` :
 * sans lui, aucun objet de monnaie n'est reconnu.
 */
export async function loadIndex(): Promise<void> {
  await foundryGame().packs?.get(ITEMS_PACK)?.getIndex?.({ fields: INDEX_FIELDS });
}

function readIndex(): IndexEntry[] {
  return [...(foundryGame().packs?.get(ITEMS_PACK)?.index ?? [])];
}

function readSetting(key: string): unknown {
  try {
    return foundryGame().settings?.get(MODULE_ID, key);
  } catch {
    return undefined; // Réglage pas encore enregistré.
  }
}

/** Le nombre d'objets de monnaie de chaque monnaie dans le monde (objets du monde et des acteurs). */
export function countWorldMoney(): Record<string, number> {
  const counts: Record<string, number> = {};
  const count = (items: Iterable<LooseItem> | undefined) => {
    for (const item of items ?? []) {
      const state = item.system?.price?.currency;
      const currency = state === DUN ? CHARGED : state;
      if (item.system?.isMoney && currency) counts[currency] = (counts[currency] ?? 0) + 1;
    }
  };
  const { items, actors } = foundryGame();
  count(items);
  for (const actor of actors ?? []) count(actor.items);
  return counts;
}

export function readCurrencyContext(): CurrencyContext {
  const registry = readRegistry();
  const charged = readIndex();
  const index = withDun(charged, registry, localize);
  const available = availableCurrencies(registry, charged);
  const setting = readSetting(CURRENCY_SETTING);
  return {
    registry,
    index,
    currencyId: chooseCurrency(
      typeof setting === 'string' ? setting : undefined,
      available,
      countWorldMoney(),
    ),
    localize,
    limitedChange: readSetting(LIMITED_CHANGE_SETTING) === true,
  };
}

/**
 * Ce qui dit à Item Piles que deux objets sont les mêmes. Avec des sphères dun, leur état en plus :
 * deux piles de même nom et d'état différent ne doivent jamais fusionner. Sans elles, rien ne change.
 */
export function itemSimilarities(registry: CurrencyRegistry): string[] {
  return ['name', 'type', ...(registry[DUN] ? [STATE_PATH] : [])];
}

/** Les données de l'objet d'une monnaie ; `states` donne la sphère chargée de chaque dun. */
async function currencyItem(
  uuid: string,
  states: Map<string, string>,
): Promise<object | undefined> {
  const charged = states.get(uuid);
  const item = (await fromUuid(charged ?? uuid)) as { toObject(): object } | null;
  if (!item) return undefined;
  return charged ? dunItemData(item.toObject()) : item.toObject();
}

/** Réapplique les monnaies dans Item Piles (MJ seulement : ce sont des réglages du monde). */
export async function applyCurrencies(): Promise<void> {
  const { user, itempiles } = foundryGame();
  if (!user?.isGM || !itempiles) return;
  await loadIndex();
  const { registry, index, currencyId } = readCurrencyContext();
  const currencies = buildCurrencies(currencyId, registry, index, localize);
  // Item Piles rend la monnaie avec les données de l'objet, qu'il n'ajoute lui-même qu'au chargement.
  const states = dunCurrency(currencyId, registry) ? chargedByDun(index) : new Map();
  for (const currency of currencies) {
    const item = await currencyItem(currency.data.uuid, states);
    if (item) currency.data.item = item;
  }
  const previous = [...(itempiles.API.CURRENCIES ?? [])];
  await itempiles.API.setCurrencies(currencies);
  await itempiles.API.setSecondaryCurrencies([]);
  await redrawMerchants(previous as MerchantApi['CURRENCIES']);
}

/** Les marchands du monde : acteurs, et acteurs des jetons non liés de toutes les scènes. */
function worldMerchants(): object[] {
  const { actors, scenes } = foundryGame();
  const merchants: object[] = [...(actors ?? [])];
  for (const scene of scenes ?? []) {
    for (const token of scene.tokens ?? []) {
      if (!token.actorLink && token.actor) merchants.push(token.actor);
    }
  }
  return merchants;
}

/**
 * Les marchands tirés dans l'ancienne liste du monde gardent sinon d'anciens taux : un nouveau tirage
 * dans la nouvelle. Ceux que le MJ a configurés ne changent pas.
 */
async function redrawMerchants(previous: MerchantApi['CURRENCIES']): Promise<void> {
  if (!previous.length) return;
  await eachMerchant((api, merchant) => shuffleMerchant(api, merchant, { reference: previous }));
}

async function eachMerchant(
  update: (api: MerchantApi, merchant: object) => Promise<unknown>,
): Promise<void> {
  const api = foundryGame().itempiles?.API as MerchantApi | undefined;
  if (!api?.isItemPileMerchant || !api.getActorCurrencies) return;
  for (const merchant of worldMerchants()) {
    try {
      await update(api, merchant);
    } catch (error) {
      console.warn(`${MODULE_ID} | marchand non mis à jour`, error);
    }
  }
}

/** Au chargement : répare des monnaies vides, ou celles d'une autre monnaie que celle du monde. */
export async function syncCurrencies(): Promise<void> {
  const { user, itempiles } = foundryGame();
  if (!user?.isGM || !itempiles) return;
  await loadIndex();
  const { registry, index, currencyId } = readCurrencyContext();
  const managed = Object.keys(registry).flatMap((id) => buildCurrencies(id, registry, index));
  const target = buildCurrencies(currencyId, registry, index, localize);
  const { API } = itempiles;
  // Une version d'Item Piles réglée avant l'activation du Handbook confondrait les deux états.
  if (registry[DUN] && API.ITEM_SIMILARITIES && !API.ITEM_SIMILARITIES.includes(STATE_PATH)) {
    await API.setItemSimilarities?.([...API.ITEM_SIMILARITIES, STATE_PATH]);
  }
  if (currenciesAreStale(API.CURRENCIES ?? [], target, managed)) await applyCurrencies();
  // Les marchands tirés avant l'arrivée ou après le départ des sphères dun.
  await eachMerchant(refreshMerchantDun);
}

/**
 * Item Piles réapplique les défauts de l'intégration peu après `item-piles-ready` (monde neuf,
 * `INTEGRATION_VERSION` plus récente) : les monnaies y perdent les données de leur objet, et il ne
 * sait pas charger celles d'une sphère dun. Les rendre à la liste en place, sans y changer le reste.
 */
export async function restoreCurrencyData(): Promise<void> {
  const { user, users, itempiles } = foundryGame();
  if (!user?.isGM || !itempiles) return;
  if (users?.activeGM && users.activeGM.id !== user.id) return;
  const stored: { data?: { uuid?: string; item?: object } }[] = itempiles.API.CURRENCIES ?? [];
  if (!stored.some(({ data }) => isDunUuid(data?.uuid) && !data?.item)) return;
  await loadIndex();
  const states = chargedByDun(readCurrencyContext().index);
  let restored = false;
  const currencies = [];
  for (const currency of stored) {
    const { data } = currency;
    const item = data?.uuid && !data.item ? await currencyItem(data.uuid, states) : undefined;
    restored ||= !!item;
    currencies.push(item ? { ...currency, data: { ...data, item } } : currency);
  }
  if (restored) await itempiles.API.setCurrencies(currencies);
}

let restoring: ReturnType<typeof setTimeout> | undefined;

/** À chaque écriture d'un réglage : Item Piles écrit ses monnaies plusieurs fois de suite. */
export function watchCurrencySetting(setting: { key?: string }): void {
  if (setting.key !== 'item-piles.currencies') return;
  clearTimeout(restoring);
  restoring = setTimeout(() => void restoreCurrencyData(), 500);
}

/** À `setup` : le registre est rempli (le système l'alimente à son `init`, les modules aussi). */
export function registerCurrencySetting(): void {
  const registry = readRegistry();
  const choices: Record<string, string> = {
    [AUTO]: localize('COSMERE_ITEM_PILES.Settings.Currency.Auto'),
  };
  // Les dun accompagnent les sphères chargées : ce n'est pas un choix.
  const currencies = Object.entries(registry).filter(([id]) => id !== DUN);
  for (const [id, currency] of currencies) {
    const label = localize(currency.label);
    // Le système 3.1.2 déclare des libellés sans traduction : la clé s'afficherait telle quelle.
    choices[id] = label === currency.label ? id.charAt(0).toUpperCase() + id.slice(1) : label;
  }

  foundryGame().settings?.register(MODULE_ID, CURRENCY_SETTING, {
    name: 'COSMERE_ITEM_PILES.Settings.Currency.Name',
    hint: 'COSMERE_ITEM_PILES.Settings.Currency.Hint',
    scope: 'world',
    // Une seule monnaie possible : rien à choisir.
    config: currencies.length > 1,
    type: String,
    choices,
    default: AUTO,
    onChange: () => void applyCurrencies(),
  });
}

export function registerLimitedChangeSetting(): void {
  foundryGame().settings?.register(MODULE_ID, LIMITED_CHANGE_SETTING, {
    name: 'COSMERE_ITEM_PILES.Settings.LimitedChange.Name',
    hint: 'COSMERE_ITEM_PILES.Settings.LimitedChange.Hint',
    scope: 'world',
    config: true,
    type: Boolean,
    default: false,
  });
}
