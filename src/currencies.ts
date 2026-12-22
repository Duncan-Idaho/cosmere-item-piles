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

/** Les deux états d'une sphère, chacun une monnaie du registre : chargée, et déchargée (Handbook). */
export const CHARGED = 'spheres';
export const DUN = 'dun';

/** Clé de traduction du nom d'une sphère dun (`{name}` : le nom de la sphère). */
export const DUN_NAME_KEY = 'COSMERE_ITEM_PILES.DunName';

/** Valeur du réglage qui laisse le module choisir la monnaie d'après le monde. */
export const AUTO = 'auto';

/** Préfixe des clés de traduction des abréviations de dénominations (`cp` pour `chip`). */
export const UNIT_KEY = 'COSMERE_ITEM_PILES.Units';

/** Arrondi qui efface les erreurs de virgule flottante des taux (0,2 × 3 = 0,6000000000000001). */
export function clean(value: number): number {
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

/**
 * L'identifiant d'une sphère dun, tiré de celui de la sphère chargée. Aucun compendium n'a d'objet
 * dun : une sphère dun est la même, avec `dun` pour monnaie de son prix. Le document n'existe donc
 * pas, et Item Piles se sert des données de l'objet écrites à côté (`currency.data.item`). Il faut un
 * identifiant à part (il fusionnerait sinon les deux états) et valide pour Foundry.
 */
export const dunId = (id: string) => DUN + id.slice(DUN.length);

const uuidOfEntry = (entry: IndexEntry) =>
  entry.uuid ?? `Compendium.${ITEMS_PACK}.Item.${entry._id}`;

export const isDunUuid = (uuid: string | undefined) => /\.dun[A-Za-z0-9]{13}$/.test(uuid ?? '');

/** La monnaie des sphères déchargées qui accompagne une monnaie, si le registre la connaît. */
export function dunCurrency(
  currencyId: string | undefined,
  registry: CurrencyRegistry,
): string | undefined {
  return currencyId === CHARGED && registry[DUN] ? DUN : undefined;
}

/** L'index complété des sphères dun, une par sphère chargée, si le registre connaît leur monnaie. */
export function withDun(
  index: IndexEntry[],
  registry: CurrencyRegistry,
  localize: (key: string) => string = (key) => key,
): IndexEntry[] {
  if (!dunCurrency(CHARGED, registry)) return index;
  const label = localize(DUN_NAME_KEY);
  const dun = moneyItems(index, CHARGED).map((entry) => {
    const uuid = uuidOfEntry(entry);
    return {
      ...entry,
      _id: dunId(entry._id),
      uuid: uuid.slice(0, uuid.lastIndexOf('.') + 1) + dunId(entry._id),
      name: label.includes('{name}') ? label.replace('{name}', entry.name) : `${entry.name} (dun)`,
      system: { ...entry.system, price: { ...entry.system?.price, currency: DUN } },
    };
  });
  return [...index, ...dun];
}

/** La sphère chargée de chaque sphère dun de l'index, par UUID. */
export function chargedByDun(index: Iterable<IndexEntry>): Map<string, string> {
  const entries = [...index];
  const dun = new Map(moneyItems(entries, DUN).map((entry) => [entry._id, uuidOfEntry(entry)]));
  return new Map(
    moneyItems(entries, CHARGED).flatMap((entry) => {
      const uuid = dun.get(dunId(entry._id));
      return uuid ? [[uuid, uuidOfEntry(entry)] as const] : [];
    }),
  );
}

/** Les données de la sphère dun, depuis celles de la chargée : ce qu'il faut pour la créer. */
export function dunItemData(charged: object): object {
  const { name, type, img, system, _id } = charged as IndexEntry;
  return {
    _id: dunId(_id ?? ''),
    name,
    type,
    img,
    system: { ...system, quantity: 1, price: { ...system?.price, currency: DUN } },
  };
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

/**
 * Le facteur de la gemme de chaque sphère chargée (1 : la gemme de base), par UUID. Le prix est
 * toujours écrit en marks et le nom est traduit : seule l'image dit la gemme et la taille
 * (`sphere_<gemme>_<taille>`). Elle n'est crue que si le registre connaît les deux dénominations et
 * qu'elles font bien la valeur de l'objet.
 */
export function gemRates(
  registry: CurrencyRegistry,
  index: Iterable<IndexEntry>,
): Map<string, number> {
  const { primary = [], secondary = [] } = registry[CHARGED]?.denominations ?? {};
  const rates = new Map<string, number>();
  for (const entry of moneyItems(index, CHARGED)) {
    const [, gem, size] = /(?:^|\/)sphere_([^_/]+)_([^_/.]+)\.\w+$/i.exec(entry.img ?? '') ?? [];
    const gemRate = secondary.find(({ id }) => id === gem)?.conversionRate;
    const sizeRate = primary.find(({ id }) => id === size)?.conversionRate;
    if (!gemRate || !sizeRate) continue;
    if (clean(gemRate * sizeRate) !== baseValue(entry.system?.price, registry)) continue;
    rates.set(uuidOfEntry(entry), gemRate);
  }
  return rates;
}

/** Les objets de monnaie d'une monnaie, avec leur valeur dans la dénomination de base, du plus fort au plus faible. */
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
        (a.entry.sort ?? 0) - (b.entry.sort ?? 0) ||
        a.entry._id.localeCompare(b.entry._id),
    );
}

/** La valeur de base de chaque objet de monnaie de l'index, par UUID (toutes monnaies). */
export function coinValues(
  registry: CurrencyRegistry,
  index: Iterable<IndexEntry>,
): Map<string, number> {
  const values = new Map<string, number>();
  for (const entry of index) {
    if (entry.system?.isMoney !== true) continue;
    values.set(uuidOfEntry(entry), baseValue(entry.system.price, registry));
  }
  return values;
}

/** Comment écrire une valeur : unité de la base (« mk »), et la plus petite pièce si elle a une abréviation. */
export interface ValueFormat {
  unit: string;
  small?: { value: number; unit: string };
}

/**
 * Le format des valeurs d'une monnaie. L'unité de la base vient du registre, débarrassée de ses
 * symboles (« mk ● » → « mk »). La plus petite pièce s'écrit à part (« 2 cp ») si elle vaut une
 * fraction entière de la base et que sa dénomination a une abréviation traduite
 * (`COSMERE_ITEM_PILES.Units.<dénomination>`) ; sinon la valeur s'écrit en décimales de la base.
 */
export function valueFormat(
  currencyId: string | undefined,
  registry: CurrencyRegistry,
  index: Iterable<IndexEntry>,
  localize: (key: string) => string = (key) => key,
): ValueFormat | undefined {
  const currency = currencyId ? registry[currencyId] : undefined;
  if (!currencyId || !currency) return undefined;
  const { primary } = currency.denominations;
  const unit = (primary.find((d) => d.base)?.unit ?? '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  if (!unit) return undefined;

  const values = valuedMoneyItems(currencyId, registry, index).map(({ value }) => value);
  const smallest = values.length ? Math.min(...values) : undefined;
  if (smallest === undefined || smallest >= 1 || !Number.isInteger(clean(1 / smallest))) {
    return { unit };
  }
  const denomination = primary.find((d) => !d.base && d.conversionRate === smallest);
  const key = denomination && `${UNIT_KEY}.${denomination.id}`;
  const small = key && localize(key);
  return small && small !== key ? { unit, small: { value: smallest, unit: small } } : { unit };
}

/** Une valeur de base écrite pour le joueur : « 150 mk », « 12 mk 2 cp », « 2 cp », « 0.25 bx ». */
export function formatValue(value: number, format: ValueFormat): string {
  const { unit, small } = format;
  if (!small) return `${clean(value)} ${unit}`;

  const perUnit = Math.round(1 / small.value);
  const count = Math.round(clean(value / small.value));
  const whole = Math.floor(count / perUnit);
  const rest = count - whole * perUnit;
  const parts = [];
  if (whole || !rest) parts.push(`${whole} ${unit}`);
  if (rest) parts.push(`${rest} ${small.unit}`);
  return parts.join(' ');
}

/** Le nom d'un objet réduit à ses lettres et chiffres, en minuscules, sans chiffre final. */
function slug(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '')
    .replace(/\p{N}+$/u, '');
}

/** Un suffixe de lettres pour départager des identifiants : 1 → « b », 2 → « c », 26 → « ba »… */
function letters(n: number): string {
  let text = '';
  for (let rest = n; rest >= 0; rest = Math.floor(rest / 26) - 1) {
    text = String.fromCharCode(97 + (rest % 26)) + text;
  }
  return text;
}

/**
 * L'identifiant de chaque pièce dans les montants en texte d'Item Piles (« 2 × 5 mk »). Item Piles
 * retire espaces et virgules du texte saisi, le met en minuscules, puis le découpe par les
 * abréviations (`getPriceFromString` au tag 3.3.4) : un identifiant est donc unique, sans espace
 * ni virgule, commence par « × » (jamais confondu avec la quantité qui le précède) et finit par une
 * lettre (jamais confondu avec la quantité qui le suit). La première pièce de chaque valeur a la
 * valeur seule (« ×5mk ») ; les autres y ajoutent le nom de l'objet lu en jeu (« ×5mk-<nom> »).
 */
function identifiers(labels: { value: string; name: string; dun?: boolean }[]): string[] {
  const taken = new Set<string>();
  const unique = (base: string) => {
    let id = base;
    for (let n = 1; taken.has(id.toLowerCase()); n++) id = base + letters(n);
    taken.add(id.toLowerCase());
    return id;
  };
  const label = ({ value, name, dun }: (typeof labels)[number]) => {
    const plain = value ? `×${value}${dun ? '-dun' : ''}` : '';
    if (plain && !taken.has(plain.toLowerCase())) return unique(plain);
    const named = slug(name) || 'coin';
    return unique(plain ? `${plain}-${named}` : `×${named}`);
  };
  // Les dun en dernier : leur présence ne change pas l'identifiant des autres pièces.
  const ids = new Map([...labels].sort((a, b) => +!!a.dun - +!!b.dun).map((l) => [l, label(l)]));
  return labels.map((l) => ids.get(l)!);
}

/**
 * Les monnaies d'Item Piles pour une monnaie du système : un objet de monnaie du compendium par
 * entrée, de la plus forte à la plus faible. La monnaie principale d'Item Piles est la plus grosse
 * pièce (taux 1, les autres en fractions) : avec plusieurs pièces de même valeur, une principale au
 * plus petit taux ferait calculer Item Piles sans décimale, et son rendu de monnaie serait faux
 * (`getDecimalDifferenceBetweenExchangeRates`, `getPaymentData` au tag 3.3.4). Les sphères échangées
 * avec un marchand sont de toute façon décidées par le module (`payment.ts`).
 * L'abréviation, qu'Item Piles n'affiche que là où le module ne remplace pas son texte, dit la valeur
 * de la pièce (« 2×50mk ») plutôt que le nom d'une couleur au hasard, et sert aux montants en texte
 * (`identifiers`). Les sphères dun de l'index (`withDun`) suivent les chargées de même valeur.
 */
export function buildCurrencies(
  currencyId: string | undefined,
  registry: CurrencyRegistry,
  index: Iterable<IndexEntry>,
  localize: (key: string) => string = (key) => key,
): ItemPilesCurrency[] {
  const currency = currencyId ? registry[currencyId] : undefined;
  if (!currencyId || !currency) return [];
  const entries = [...index];
  const items = valuedMoneyItems(currencyId, registry, entries);
  if (!items.length) return [];
  const dun = dunCurrency(currencyId, registry);
  if (dun) {
    items.push(...valuedMoneyItems(dun, registry, entries));
    items.sort((a, b) => b.value - a.value); // tri stable : chargées d'abord.
  }
  const largest = items[0]!.value;
  const format = valueFormat(currencyId, registry, entries, localize);
  const ids = identifiers(
    items.map(({ entry, value }) => ({
      value: format ? formatValue(value, format).replace(/\s+/g, '') : '',
      name: entry.name,
      dun: !!dun && entry.system?.price?.currency === dun,
    })),
  );

  return items.map(({ entry, value }, position) => ({
    primary: position === 0,
    type: 'item',
    name: entry.name,
    img: entry.img ?? '',
    abbreviation: `{#}${ids[position]}`,
    data: { uuid: uuidOfEntry(entry) },
    exchangeRate: clean(value / largest),
  }));
}

interface StoredCurrency {
  primary?: boolean;
  abbreviation?: string;
  exchangeRate?: number;
  data?: { uuid?: string; item?: object };
}

/**
 * Faut-il réécrire les monnaies d'Item Piles ? Oui si elles sont vides, ou si toutes viennent du
 * compendium et qu'elles diffèrent de la cible : autre monnaie, autres taux ou autre monnaie
 * principale, autres abréviations (mondes réglés par une version précédente). Une liste que le MJ a réduite ou complétée
 * de ses objets reste la sienne. Les sphères dun suivent le registre : toutes les chargées sans
 * aucune dun, c'est une liste d'avant l'activation du Handbook ; des dun hors de la cible, une liste
 * d'avant sa désactivation.
 */
export function currenciesAreStale(
  stored: StoredCurrency[],
  target: ItemPilesCurrency[],
  managed: ItemPilesCurrency[],
): boolean {
  if (!target.length) return false;
  if (!stored.length) return true;
  const managedUuids = new Set<string | undefined>(managed.map(({ data }) => data.uuid));
  const ours = (uuid?: string) => managedUuids.has(uuid) || isDunUuid(uuid);
  if (!stored.every(({ data }) => ours(data?.uuid))) return false;
  const byUuid = new Map(target.map((currency) => [currency.data.uuid, currency]));
  const uuids = new Set(stored.map(({ data }) => data?.uuid));
  const missesDun =
    target.some(({ data }) => isDunUuid(data.uuid)) &&
    !stored.some(({ data }) => isDunUuid(data?.uuid)) &&
    target.every(({ data }) => isDunUuid(data.uuid) || uuids.has(data.uuid));
  if (missesDun) return true;
  return stored.some(({ data, exchangeRate, primary, abbreviation }) => {
    const wanted = byUuid.get(data?.uuid ?? '');
    return (
      !wanted ||
      // Item Piles ne sait pas charger une sphère dun : il lui faut les données de l'objet.
      (isDunUuid(data?.uuid) && !data?.item) ||
      wanted.exchangeRate !== exchangeRate ||
      wanted.primary !== !!primary ||
      wanted.abbreviation !== abbreviation
    );
  });
}

/** La valeur de base de la monnaie principale retenue : celle de la plus grosse pièce. */
export function primaryBaseValue(
  currencyId: string | undefined,
  registry: CurrencyRegistry,
  index: Iterable<IndexEntry>,
): number {
  if (!currencyId || !registry[currencyId]) return 1;
  return valuedMoneyItems(currencyId, registry, index)[0]?.value ?? 1;
}

/** La valeur de base de la plus petite pièce de la monnaie retenue : l'unité des arrondis. */
export function smallestCoinValue(
  currencyId: string | undefined,
  registry: CurrencyRegistry,
  index: Iterable<IndexEntry>,
): number | undefined {
  if (!currencyId || !registry[currencyId]) return undefined;
  return valuedMoneyItems(currencyId, registry, index).at(-1)?.value;
}

/**
 * L'`ITEM_COST_TRANSFORMER` d'Item Piles : le prix d'un objet (document ou données brutes) exprimé en
 * monnaie principale d'Item Piles, arrondi à la plus petite pièce supérieure. Un prix non nul plus
 * petit que la plus petite pièce en coûte donc une (Item Piles le compterait sinon gratuit).
 * Un prix sans monnaie n'est pas celui d'un objet du système (qui en a toujours une, au moins
 * « none ») : c'est l'objet fictif par lequel Item Piles évalue un montant déjà en monnaie
 * principale (`getPriceData` au tag 3.3.4, pour `removeCurrencies`, `transferCurrencies`,
 * `getPaymentData`) ; il est pris tel quel.
 */
export function makeCostTransformer(
  getRegistry: () => CurrencyRegistry,
  getPrimaryBase: () => number = () => 1,
  getSmallest: () => number | undefined = getPrimaryBase,
) {
  return (item: unknown): number => {
    const price = (item as { system?: { price?: PriceData } } | undefined)?.system?.price;
    if (price && price.currency === undefined) return Number(price.value) || 0;
    const primary = getPrimaryBase() || 1;
    const smallest = getSmallest() || primary;
    const coins = Math.ceil(clean(baseValue(price, getRegistry()) / smallest));
    return clean((coins * smallest) / primary);
  };
}

/** Une monnaie telle qu'Item Piles la range dans une liste ou un paiement. */
export interface ListedCurrency {
  primary?: boolean;
  exchangeRate: number;
  data?: { uuid?: string };
}

/**
 * Une liste de monnaies mélangée parmi les pièces de même valeur, de la plus forte à la plus faible :
 * Item Piles prend toujours la première de la liste à valeur égale, pour l'aperçu comme pour
 * l'échange. La monnaie principale est la première des plus grosses pièces. Les sphères dun restent
 * derrière les chargées de même valeur.
 */
export function shuffleCurrencies<T extends ListedCurrency>(
  list: T[],
  random: () => number = Math.random,
): T[] {
  const sorted = [...list].sort((a, b) => b.exchangeRate - a.exchangeRate);
  const result: T[] = [];
  for (let start = 0; start < sorted.length;) {
    let end = start;
    while (end < sorted.length && sorted[end]!.exchangeRate === sorted[start]!.exchangeRate) end++;
    const group = sorted.slice(start, end);
    for (let i = group.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [group[i], group[j]] = [group[j]!, group[i]!];
    }
    const dun = (currency: T) => isDunUuid(currency.data?.uuid);
    result.push(...group.filter((c) => !dun(c)), ...group.filter(dun));
    start = end;
  }
  return result.map((currency, position) => ({
    ...currency,
    primary: position === 0,
  }));
}

/**
 * La liste d'un marchand est-elle un mélange de la référence (même pièces, mêmes taux, de la plus
 * forte à la plus faible) ? Sinon, c'est le MJ qui l'a configurée et le module n'y touche pas.
 */
export function isShuffleOf(stored: ListedCurrency[], reference: ListedCurrency[]): boolean {
  if (!reference.length || stored.length !== reference.length) return false;
  const key = ({ data, exchangeRate }: ListedCurrency) => `${data?.uuid}|${exchangeRate}`;
  const keys = (list: ListedCurrency[]) => list.map(key).sort().join('\n');
  const descending = stored.every(
    (currency, i) => i === 0 || stored[i - 1]!.exchangeRate >= currency.exchangeRate,
  );
  return descending && keys(stored) === keys(reference);
}

/** Une liste de monnaies sans ses sphères dun. */
export const withoutDun = <T extends ListedCurrency>(list: T[]): T[] =>
  list.filter(({ data }) => !isDunUuid(data?.uuid));

/** Les informations de prix d'un échange, telles qu'Item Piles les garde dans sa carte de chat. */
export interface TradePriceInformation {
  totalCurrencyCost?: number;
  finalPrices?: ListedCurrency[];
  buyerChange?: ListedCurrency[];
  /** La part payée en sphères dun, en valeur de base (écrite par le module). */
  cosmereDun?: number;
}

/**
 * La valeur de base d'un échange de la carte de chat : son coût total en monnaie principale, converti
 * par la valeur d'une pièce connue de l'échange (une carte écrite avec d'autres taux reste juste).
 */
export function tradeValue(
  information: TradePriceInformation,
  values: Map<string, number>,
): number | undefined {
  const total = Number(information.totalCurrencyCost);
  if (!Number.isFinite(total) || total <= 0) return undefined;
  const prices = [...(information.finalPrices ?? []), ...(information.buyerChange ?? [])];
  for (const price of prices) {
    const value = price.data?.uuid ? values.get(price.data.uuid) : undefined;
    if (value && price.exchangeRate > 0) return clean((total * value) / price.exchangeRate);
  }
  return undefined;
}
