// Le lien entre les monnaies (fonctions pures de `currencies.ts`) et Foundry : registre du système,
// index du compendium, réglage du MJ, objets du monde.
import { MODULE_ID } from './constants';
import {
  AUTO,
  INDEX_FIELDS,
  ITEMS_PACK,
  availableCurrencies,
  buildCurrencies,
  chooseCurrency,
  type CurrencyRegistry,
  type IndexEntry,
  type PriceData,
} from './currencies';

export const CURRENCY_SETTING = 'currency';

/** Ce qu'il faut pour calculer les monnaies d'Item Piles et les prix. */
export interface CurrencyContext {
  registry: CurrencyRegistry;
  index: IndexEntry[];
  currencyId: string | undefined;
}

interface LooseItem {
  system?: { isMoney?: boolean; price?: PriceData };
}

interface LooseGame {
  user?: { isGM?: boolean };
  i18n?: { localize(key: string): string };
  packs?: { get(id: string): { index?: Iterable<IndexEntry> } | undefined };
  items?: Iterable<LooseItem>;
  actors?: Iterable<{ items?: Iterable<LooseItem> }>;
  settings?: {
    register(namespace: string, key: string, data: object): void;
    get(namespace: string, key: string): unknown;
  };
  itempiles?: {
    API: {
      setCurrencies(currencies: object[]): Promise<unknown>;
      setSecondaryCurrencies(currencies: object[]): Promise<unknown>;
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

function readIndex(): IndexEntry[] {
  return [...(foundryGame().packs?.get(ITEMS_PACK)?.index ?? [])];
}

function readSetting(): string | undefined {
  try {
    const value = foundryGame().settings?.get(MODULE_ID, CURRENCY_SETTING);
    return typeof value === 'string' ? value : undefined;
  } catch {
    return undefined; // Réglage pas encore enregistré.
  }
}

/** Le nombre d'objets de monnaie de chaque monnaie dans le monde (objets du monde et des acteurs). */
export function countWorldMoney(): Record<string, number> {
  const counts: Record<string, number> = {};
  const count = (items: Iterable<LooseItem> | undefined) => {
    for (const item of items ?? []) {
      const currency = item.system?.price?.currency;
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
  const index = readIndex();
  const available = availableCurrencies(registry, index);
  return {
    registry,
    index,
    currencyId: chooseCurrency(readSetting(), available, countWorldMoney()),
  };
}

/** Réapplique les monnaies dans Item Piles (MJ seulement : ce sont des réglages du monde). */
export async function applyCurrencies(): Promise<void> {
  const { user, itempiles } = foundryGame();
  if (!user?.isGM || !itempiles) return;
  const { registry, index, currencyId } = readCurrencyContext();
  await itempiles.API.setCurrencies(buildCurrencies(currencyId, registry, index));
  await itempiles.API.setSecondaryCurrencies([]);
}

/** À `setup` : le registre est rempli (le système l'alimente à son `init`, les modules aussi). */
export function registerCurrencySetting(): void {
  const registry = readRegistry();
  const choices: Record<string, string> = {
    [AUTO]: localize('COSMERE_ITEM_PILES.Settings.Currency.Auto'),
  };
  for (const [id, currency] of Object.entries(registry)) choices[id] = localize(currency.label);

  foundryGame().settings?.register(MODULE_ID, CURRENCY_SETTING, {
    name: 'COSMERE_ITEM_PILES.Settings.Currency.Name',
    hint: 'COSMERE_ITEM_PILES.Settings.Currency.Hint',
    scope: 'world',
    // Une seule monnaie possible : rien à choisir.
    config: Object.keys(registry).length > 1,
    type: String,
    choices,
    default: AUTO,
    onChange: () => void applyCurrencies(),
  });
}
