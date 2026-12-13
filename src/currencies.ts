// Monnaies du système Cosmere RPG 3.x pour Item Piles : fonctions pures, sans Foundry.
//
// Le registre (`CONFIG.COSMERE.currencies`, rempli par `cosmereRPG.api.registerCurrency`) donne
// chaque monnaie et ses dénominations : taux par rapport à la dénomination de base (`conversionRate`),
// primaires et secondaires (le prix de base est `valeur × taux primaire × taux secondaire`, comme le
// fait le mixin physique du système). Les objets de monnaie viennent du compendium du système : on les
// reconnaît à `system.isMoney` et à `system.price.currency` (l'identifiant de la monnaie), jamais à
// leur nom ; le nom et l'image ne sont que lus en jeu pour l'affichage.

export interface Denomination {
  id: string;
  label?: string;
  conversionRate: number;
  base?: boolean;
  unit?: string;
}

export interface CurrencyConfig {
  label: string;
  icon?: string;
  denominations: { primary: Denomination[]; secondary?: Denomination[] };
}

export type CurrencyRegistry = Record<string, CurrencyConfig>;

export interface PriceData {
  value?: number;
  currency?: string;
  denomination?: { primary?: string; secondary?: string };
}

/** Une entrée de l'index d'un compendium d'objets, avec les champs ajoutés par `compendiumIndexFields`. */
export interface IndexEntry {
  _id: string;
  uuid?: string;
  name: string;
  img?: string;
  type?: string;
  sort?: number;
  system?: { isMoney?: boolean; price?: PriceData };
}

/** Une monnaie au format d'Item Piles (`CURRENCIES` de `addSystemIntegration`). */
export interface ItemPilesCurrency {
  primary: boolean;
  type: 'item';
  name: string;
  img: string;
  abbreviation: string;
  data: { uuid: string; item?: object };
  exchangeRate: number;
}

/** Le compendium d'objets du système, qui mêle les objets de monnaie de plusieurs mondes. */
export const ITEMS_PACK = 'cosmere-rpg.items';

/** Les champs de l'index du compendium dont dépend la reconnaissance des objets de monnaie. */
export const INDEX_FIELDS = ['system.isMoney', 'system.price'];

/**
 * Les pièces dont les règles font la référence des prix, par identifiant dans le compendium du système :
 * la monnaie principale d'Item Piles et la monnaie rendue en priorité parmi les pièces de même valeur.
 * Rien dans les données ne les distingue des autres.
 */
export const REFERENCE_COINS = ['sehxreTsfKdN4lnZ'];

/** Valeur du réglage qui laisse le module choisir la monnaie d'après le monde. */
export const AUTO = 'auto';

/** Arrondi qui efface les erreurs de virgule flottante des taux (0,2 × 3 = 0,6000000000000001). */
function clean(value: number): number {
  return Number(value.toPrecision(12));
}

/**
 * La valeur d'un prix dans la dénomination de base de sa monnaie : le calcul de `price.baseValue`
 * du mixin physique du système. Sans monnaie ni dénomination connue, la valeur est prise telle quelle.
 */
export function baseValue(price: PriceData | undefined, registry: CurrencyRegistry): number {
  const value = Number(price?.value) || 0;
  const currency = price?.currency ? registry[price.currency] : undefined;
  if (!currency) return value;

  const { primary, secondary } = currency.denominations;
  const primaryRate = primary.find((d) => d.id === price?.denomination?.primary)?.conversionRate;
  if (primaryRate === undefined) return value;
  const secondaryRate =
    secondary?.find((d) => d.id === price?.denomination?.secondary)?.conversionRate ?? 1;
  return clean(value * primaryRate * secondaryRate);
}

/** Les objets de monnaie de l'index qui appartiennent à une monnaie du registre. */
export function moneyItems(index: Iterable<IndexEntry>, currencyId: string): IndexEntry[] {
  return [...index].filter(
    (entry) => entry.system?.isMoney === true && entry.system.price?.currency === currencyId,
  );
}

/** Les monnaies du registre qui ont au moins un objet de monnaie dans l'index, dans l'ordre du registre. */
export function availableCurrencies(
  registry: CurrencyRegistry,
  index: Iterable<IndexEntry>,
): string[] {
  const entries = [...index];
  return Object.keys(registry).filter((id) => moneyItems(entries, id).length > 0);
}

/**
 * La monnaie retenue : celle du réglage du MJ si elle est possible ; sinon la seule possible ; sinon
 * (réglage automatique) celle dont le monde contient le plus d'objets de monnaie, l'ordre du registre
 * départageant les égalités.
 */
export function chooseCurrency(
  setting: string | undefined,
  available: string[],
  worldCounts: Record<string, number> = {},
): string | undefined {
  if (setting && setting !== AUTO && available.includes(setting)) return setting;
  return available.reduce<string | undefined>(
    (best, id) =>
      best === undefined || (worldCounts[id] ?? 0) > (worldCounts[best] ?? 0) ? id : best,
    undefined,
  );
}

/** Les objets de monnaie d'une monnaie, avec leur valeur dans la dénomination de base. */
function valuedMoneyItems(
  currencyId: string,
  registry: CurrencyRegistry,
  index: Iterable<IndexEntry>,
): { entry: IndexEntry; value: number }[] {
  return moneyItems(index, currencyId)
    .map((entry) => ({ entry, value: baseValue(entry.system?.price, registry) }))
    .filter(({ value }) => value > 0)
    .sort(
      (a, b) =>
        b.value - a.value ||
        Number(REFERENCE_COINS.includes(b.entry._id)) -
          Number(REFERENCE_COINS.includes(a.entry._id)) ||
        (a.entry.sort ?? 0) - (b.entry.sort ?? 0) ||
        a.entry._id.localeCompare(b.entry._id),
    );
}

/**
 * La valeur de base de la monnaie principale d'Item Piles : celle d'un objet qui vaut exactement une
 * dénomination de base s'il y en a un, sinon celle de l'objet le plus proche.
 */
function primaryValue(values: number[]): number | undefined {
  if (!values.length) return undefined;
  if (values.includes(1)) return 1;
  return values.reduce((best, value) =>
    Math.abs(Math.log(value)) < Math.abs(Math.log(best)) ? value : best,
  );
}

/**
 * La désignation d'un prix qui n'exige aucune pièce précise (le change est libre) : l'unité de la
 * dénomination de base pour la monnaie principale qui la vaut, le libellé d'une dénomination plus
 * petite pour la seule pièce qui la vaut. Sinon `undefined` : la pièce est désignée par son nom.
 */
function neutralName(
  currency: CurrencyConfig,
  value: number,
  isPrimary: boolean,
  isAlone: boolean,
  localize: (key: string) => string,
): string | undefined {
  const { primary } = currency.denominations;
  if (isPrimary) return value === 1 ? primary.find((d) => d.base)?.unit : undefined;
  if (value >= 1 || !isAlone) return undefined;

  const label = primary.find((d) => !d.base && d.conversionRate === value)?.label;
  const name = label && localize(label);
  return name === label ? undefined : name;
}

/**
 * Les monnaies d'Item Piles pour une monnaie du système : un objet de monnaie du compendium par
 * entrée, de la plus forte à la plus faible, avec son taux par rapport à la monnaie principale.
 */
export function buildCurrencies(
  currencyId: string | undefined,
  registry: CurrencyRegistry,
  index: Iterable<IndexEntry>,
  localize: (key: string) => string = (key) => key,
): ItemPilesCurrency[] {
  const currency = currencyId ? registry[currencyId] : undefined;
  if (!currencyId || !currency) return [];
  const items = valuedMoneyItems(currencyId, registry, index);
  const primary = primaryValue(items.map(({ value }) => value));
  if (primary === undefined) return [];

  let primaryTaken = false;
  return items.map(({ entry, value }) => {
    const isPrimary = !primaryTaken && value === primary;
    primaryTaken ||= isPrimary;
    const isAlone = items.filter((other) => other.value === value).length === 1;
    const neutral = neutralName(currency, value, isPrimary, isAlone, localize);
    return {
      primary: isPrimary,
      type: 'item',
      name: entry.name,
      img: entry.img ?? '',
      abbreviation: `{#} ${neutral ?? entry.name}`,
      data: { uuid: entry.uuid ?? `Compendium.${ITEMS_PACK}.Item.${entry._id}` },
      exchangeRate: clean(value / primary),
    };
  });
}

/**
 * Faut-il réécrire les monnaies d'Item Piles ? Oui si elles sont vides, ou si toutes viennent du
 * compendium et qu'une au moins est d'une autre monnaie que la cible. Une liste que le MJ a réduite
 * ou complétée de ses objets reste la sienne.
 */
export function currenciesAreStale(
  stored: { data?: { uuid?: string } }[],
  target: ItemPilesCurrency[],
  managed: ItemPilesCurrency[],
): boolean {
  if (!target.length) return false;
  const targetUuids = new Set<string | undefined>(target.map(({ data }) => data.uuid));
  const managedUuids = new Set<string | undefined>(managed.map(({ data }) => data.uuid));
  return (
    !stored.length ||
    (stored.every(({ data }) => managedUuids.has(data?.uuid)) &&
      stored.some(({ data }) => !targetUuids.has(data?.uuid)))
  );
}

/** La valeur de base de la monnaie principale retenue (1 dans les monnaies du système). */
export function primaryBaseValue(
  currencyId: string | undefined,
  registry: CurrencyRegistry,
  index: Iterable<IndexEntry>,
): number {
  if (!currencyId || !registry[currencyId]) return 1;
  return primaryValue(valuedMoneyItems(currencyId, registry, index).map(({ value }) => value)) ?? 1;
}

/**
 * L'`ITEM_COST_TRANSFORMER` d'Item Piles : le prix d'un objet (document ou données brutes) exprimé en
 * monnaie principale d'Item Piles, à partir de sa valeur dans la dénomination de base.
 */
export function makeCostTransformer(
  getRegistry: () => CurrencyRegistry,
  getPrimaryBase: () => number = () => 1,
) {
  return (item: unknown): number => {
    const price = (item as { system?: { price?: PriceData } } | undefined)?.system?.price;
    return clean(baseValue(price, getRegistry()) / (getPrimaryBase() || 1));
  };
}
