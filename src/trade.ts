// Les échanges avec un marchand : les sphères données et rendues sont décidées par `payment.ts`, et
// non par Item Piles. Le même calcul sert à la fenêtre de confirmation (hook de rendu
// `renderTradeMerchantItemDialog`, dont le module remplace les listes « payé / reçu / monnaie ») et
// à l'échange lui-même (hook `item-piles-preCalculateTradeItems`, chez le MJ, qui réécrit le paiement
// qu'Item Piles applique ensuite). Ce qui est annoncé est donc ce qui se passe. Quand le calcul ne
// s'applique pas (prix en autres monnaies, monnaie inconnue), Item Piles garde la main. Avec l'option
// de réserve limitée, le marchand ne rend à l'acheteur que ses propres sphères, et la fenêtre annonce
// ce qui est perdu.
import {
  chargedByDun,
  clean,
  coinValues,
  formatValue,
  primaryBaseValue,
  smallestCoinValue,
  valueFormat,
  type ValueFormat,
} from './currencies';
import type { CurrencyContext } from './currency-context';
import { merchantFee } from './merchants';
import { spherePayment, type Holdings, type Payment, type PaymentCoin } from './payment';

/** Une monnaie telle qu'Item Piles la décrit pour un acteur ou dans un paiement. */
export interface CurrencyEntry {
  name?: string;
  img?: string;
  quantity?: number;
  exchangeRate?: number;
  primary?: boolean;
  secondary?: boolean;
  isCurrency?: boolean;
  data?: { uuid?: string; item?: unknown };
  [key: string]: unknown;
}

interface PriceGroup {
  free?: boolean;
  primary?: boolean;
  totalCost?: number;
  prices?: { secondary?: boolean; cost?: number }[];
}

export interface TradeApi {
  getActorCurrencies(target: object, options: { getAll: boolean }): CurrencyEntry[];
  isItemPileMerchant(target: object): boolean;
  getActorFlagData(target: object): {
    infiniteCurrencies?: boolean;
    overrideCurrencies?: CurrencyEntry[] | false;
    openTimes?: { status?: string };
  };
  getPricesForItem(
    item: unknown,
    options: { seller: object; buyer: object; quantity: number },
  ): PriceGroup[];
}

const uuidOf = (entry: CurrencyEntry) => entry.data?.uuid;
const primaries = (entries: CurrencyEntry[]) => entries.filter((entry) => !entry.secondary);

/**
 * Les monnaies d'un marchand dans son ordre de préférence, lu dans ses drapeaux :
 * `getActorCurrencies` garde en mémoire l'ordre d'avant un tirage (50 ms, prolongées à chaque lecture).
 */
function merchantCoins(api: TradeApi, merchant: object): CurrencyEntry[] {
  const entries = primaries(api.getActorCurrencies(merchant, { getAll: true }));
  const order = api.getActorFlagData(merchant).overrideCurrencies;
  if (!order) return entries;
  const byUuid = new Map(entries.map((entry) => [uuidOf(entry), entry]));
  return order.map((coin) => byUuid.get(uuidOf(coin)) ?? coin);
}

/** Ce que possède un acteur, ou une réserve infinie pour un marchand qui en a une. */
export function holdingsOf(api: TradeApi, actor: object): Holdings {
  if (api.isItemPileMerchant(actor) && api.getActorFlagData(actor).infiniteCurrencies) {
    return 'infinite';
  }
  const holdings = new Map<string, number>();
  for (const entry of primaries(api.getActorCurrencies(actor, { getAll: true }))) {
    const uuid = uuidOf(entry);
    if (uuid) holdings.set(uuid, (holdings.get(uuid) ?? 0) + (Number(entry.quantity) || 0));
  }
  return holdings;
}

/** Les pièces d'un marchand selon leur état, dans l'ordre de sa liste. */
export interface MerchantCoins {
  charged: PaymentCoin[];
  dun: PaymentCoin[];
  /** La plus petite pièce, en valeur de base : l'unité des `PaymentCoin`. */
  smallest: number;
}

/** `undefined` si le module ne connaît pas toutes les pièces du marchand (liste du MJ). */
export function readMerchantCoins(
  api: TradeApi,
  context: CurrencyContext,
  merchant: object,
): MerchantCoins | undefined {
  const smallest = smallestCoinValue(context.currencyId, context.registry, context.index);
  if (!smallest) return undefined;
  const values = coinValues(context.registry, context.index);
  const states = chargedByDun(context.index);
  const coins: MerchantCoins = { charged: [], dun: [], smallest };
  for (const entry of merchantCoins(api, merchant)) {
    const uuid = uuidOf(entry);
    const value = uuid ? values.get(uuid) : undefined;
    if (!uuid || !value) return undefined;
    coins[states.has(uuid) ? 'dun' : 'charged'].push({
      key: uuid,
      units: Math.round(value / smallest),
    });
  }
  return coins;
}

/**
 * Le paiement d'un coût total d'Item Piles (en monnaie principale) entre l'acheteur (qui paie) et le
 * vendeur, dans l'ordre de la liste de monnaies du marchand. `undefined` si le module ne sait pas.
 */
export function tradePayment(
  api: TradeApi,
  context: CurrencyContext,
  seller: object,
  buyer: object,
  totalCost: number,
): Payment | undefined {
  const selling = api.isItemPileMerchant(seller);
  const merchant = selling ? seller : buyer;
  const coins = readMerchantCoins(api, context, merchant);
  if (!coins) return undefined;
  const primary = primaryBaseValue(context.currencyId, context.registry, context.index);
  return spherePayment({
    price: Math.round((totalCost * primary) / coins.smallest),
    charged: coins.charged,
    dun: coins.dun,
    payer: holdingsOf(api, buyer),
    receiver: holdingsOf(api, seller),
    // Seule la monnaie rendue par le marchand se limite à sa réserve, pas celle que rend un joueur.
    limitChange: selling && !!context.limitedChange,
    dunFirst: selling,
    fee: merchantFee(merchant),
  });
}

/** Les informations de paiement qu'Item Piles calcule puis applique (`getPaymentData`). */
export interface ItemPrices {
  totalCurrencyCost?: number;
  primary?: boolean;
  canBuy?: boolean;
  finalPrices?: CurrencyEntry[];
  sellerReceive?: CurrencyEntry[];
  buyerChange?: CurrencyEntry[];
  sellerChangeGiven?: CurrencyEntry[];
  /**
   * Ajouté par le module, pour la carte de chat : la valeur payée en sphères dun, monnaie déduite. Il
   * suit `priceInformation`, qu'Item Piles garde dans son message.
   */
  cosmereDun?: number;
}

/** Une alerte de la fenêtre qui annonce un montant : monnaie perdue, commission. */
export function amountWarning(
  key: string,
  value: number,
  format: ValueFormat,
  localize: (key: string) => string,
): string {
  const amount = formatValue(value, format).replace(/ /g, '\u00a0');
  return localize(key).replace('{amount}', amount);
}

/**
 * Réécrit le paiement calculé par Item Piles avec celui du module, avant qu'il ne l'applique. Les
 * entrées viennent des monnaies de chaque acteur (objets d'inventaire à retirer ou à compléter). La
 * monnaie que le vendeur n'a pas est donnée quand même, comme le fait Item Piles, sauf avec
 * l'option de réserve limitée, où le paiement du module ne contient que ce qu'il possède.
 * « short » : les sphères de l'acheteur ne suffisent pas, commission retenue ; l'échange est à refuser.
 */
export function rewriteTradePrices(
  api: TradeApi,
  context: CurrencyContext,
  seller: object,
  buyer: object,
  prices: ItemPrices,
): boolean | 'short' {
  const total = Number(prices.totalCurrencyCost);
  if (!prices.canBuy || !prices.primary || !(total > 0)) return false;
  if ((prices.finalPrices ?? []).some((entry) => !entry.isCurrency && entry.quantity)) return false;
  const payment = tradePayment(api, context, seller, buyer, total);
  if (!payment) return false;
  if (payment.short) return 'short';

  const byUuid = (entries: CurrencyEntry[]) =>
    new Map(primaries(entries).map((entry) => [uuidOf(entry), entry]));
  const fromBuyer = byUuid([
    ...api.getActorCurrencies(buyer, { getAll: true }),
    ...(prices.finalPrices ?? []).filter((entry) => entry.isCurrency),
  ]);
  const fromSeller = byUuid(api.getActorCurrencies(seller, { getAll: true }));

  const entries = (coins: Map<string, number>, source: Map<string | undefined, CurrencyEntry>) =>
    [...coins].flatMap(([uuid, quantity]) => {
      const entry = source.get(uuid) ?? fromBuyer.get(uuid) ?? fromSeller.get(uuid);
      return entry ? [{ ...entry, isCurrency: true, quantity, ownedQuantity: entry.quantity }] : [];
    });

  const given = entries(payment.given, fromBuyer);
  const change = entries(payment.change, fromSeller);
  if (given.length !== payment.given.size || change.length !== payment.change.size) return false;

  const states = chargedByDun(context.index);
  const values = coinValues(context.registry, context.index);
  const dunIn = (coins: Map<string, number>) =>
    [...coins].reduce((sum, [uuid, n]) => sum + (states.has(uuid) ? n * values.get(uuid)! : 0), 0);
  const dun = clean(dunIn(payment.given) - dunIn(payment.change));
  if (dun > 0) prices.cosmereDun = dun;

  // Item Piles cherche la monnaie principale parmi `finalPrices` quand il ajoute un achat à la carte
  // de chat du précédent, et échoue sans elle : elle y est toujours, au besoin en zéro exemplaire.
  const primary = [...fromBuyer.values()].find((entry) => entry.primary);
  const listed = !primary || given.some((entry) => uuidOf(entry) === uuidOf(primary));
  prices.finalPrices = listed ? given : [...given, { ...primary, isCurrency: true, quantity: 0 }];
  prices.sellerReceive = given.map((entry) => ({ ...entry }));
  prices.buyerChange = change;
  prices.sellerChangeGiven = change.map((entry) => ({
    ...entry,
    quantity: Math.min(entry.quantity, Number(fromSeller.get(uuidOf(entry))?.quantity) || 0),
  }));
  return true;
}

// ---------------------------------------------------------------------------------------------
// Fenêtre de confirmation d'Item Piles (TradeMerchantItemDialog, Svelte) : le module masque ses
// listes « payé / reçu / monnaie » et affiche les siennes, recalculées chaque fois qu'Item Piles
// réécrit les siennes (quantité, choix du prix).

interface Readable<T> {
  subscribe(run: (value: T) => void): () => void;
}

/** Les propriétés de la fenêtre de confirmation d'Item Piles (`options.svelte.props`). */
export interface TradeDialogProps {
  item?: {
    item?: unknown;
    quantityToBuy?: Readable<number>;
    selectedPriceGroup?: Readable<number>;
  };
  seller?: object;
  buyer?: object;
}

const read = <T>(store: Readable<T> | undefined, fallback: T): T => {
  let value = fallback;
  store?.subscribe((current) => (value = current))();
  return value;
};

/**
 * Le libellé d'une ligne de sphères dans la fenêtre : « 1 <nom> (200 mk) », la valeur entre
 * parenthèses étant celle de toutes les sphères de la ligne.
 */
export function coinLabel(
  name: string,
  quantity: number,
  value: number | undefined,
  format: ValueFormat | undefined,
): string {
  const label = `${quantity} ${name}`;
  // Espaces insécables : la valeur ne se coupe pas en fin de ligne.
  const shown =
    value && format ? formatValue(quantity * value, format).replace(/ /g, '\u00a0') : '';
  return shown ? `${label} (${shown})` : label;
}

/** Classe des images de sphères dun : en gris, pour les distinguer des chargées. */
const DUN_CLASS = 'cosmere-item-piles-dun';

export function coinLine(
  text: string,
  source: string,
  imageFirst: boolean,
  dun = false,
): HTMLElement {
  const line = document.createElement('div');
  line.style.display = 'flex';
  line.style.alignItems = 'center';
  const container = document.createElement('div');
  container.className = 'item-piles-img-container';
  container.style[imageFirst ? 'marginRight' : 'marginLeft'] = '0.25rem';
  const img = document.createElement('img');
  img.className = 'item-piles-img';
  if (dun) img.classList.add(DUN_CLASS);
  img.src = source;
  container.append(img);
  const label = document.createElement('span');
  label.textContent = text;
  line.append(...(imageFirst ? [container, label] : [label, container]));
  return line;
}

const SHOWN = 'cosmere-item-piles-payment';

/** Remplace les listes de la fenêtre par le paiement du module ; rend la main sinon. */
function renderPayment(
  root: HTMLElement,
  props: TradeDialogProps,
  api: TradeApi,
  context: CurrencyContext,
  localize: (key: string) => string,
): void {
  const original = [...root.querySelectorAll<HTMLElement>('.item-piles-bottom-divider')].find(
    (element) => element.style.display === 'grid' || element.style.gridTemplateColumns,
  );
  // Le bouton que le module avait bloqué redevient celui d'Item Piles.
  const confirm = root.querySelector<HTMLButtonElement>('footer button');
  if (confirm?.dataset.cosmereShort) {
    delete confirm.dataset.cosmereShort;
    confirm.disabled = false;
  }
  if (!original || original.classList.contains(SHOWN)) return;
  root.querySelector(`.${SHOWN}`)?.remove();
  original.style.removeProperty('display');
  original.style.display = 'grid';

  const { item, seller, buyer } = props;
  if (!item?.item || !seller || !buyer) return;
  const quantity = read(item.quantityToBuy, 1);
  const groups = api.getPricesForItem(item.item, { seller, buyer, quantity });
  const group = groups[Math.max(0, read(item.selectedPriceGroup, 0))];
  if (!group?.primary || group.free || group.prices?.some((p) => p.secondary && p.cost)) return;
  const payment = tradePayment(api, context, seller, buyer, Number(group.totalCost));
  if (!payment) return;

  const selling = api.isItemPileMerchant(seller);
  const merchant = selling ? seller : buyer;
  const entries = new Map(merchantCoins(api, merchant).map((entry) => [uuidOf(entry), entry]));
  const [payLabel, receiveLabel, payColumn, receiveColumn] = [
    ...original.children,
  ] as HTMLElement[];
  if (!payLabel || !receiveLabel || !payColumn || !receiveColumn) return;

  const format = valueFormat(context.currencyId, context.registry, context.index, context.localize);
  const values = coinValues(context.registry, context.index);
  const states = chargedByDun(context.index);
  const line = (uuid: string, n: number, imageFirst: boolean) => {
    const entry = entries.get(uuid);
    if (!entry) return undefined;
    const text = coinLabel(entry.name ?? '', n, values.get(uuid), format);
    return coinLine(text, entry.img ?? '', imageFirst, states.has(uuid));
  };

  const shown = original.cloneNode(false) as HTMLElement;
  shown.classList.add(SHOWN);
  const pay = payColumn.cloneNode(false) as HTMLElement;
  const largestFirst = (coins: Map<string, number>) =>
    [...coins].sort(([a], [b]) => (values.get(b) ?? 0) - (values.get(a) ?? 0));
  for (const [uuid, n] of largestFirst(payment.given)) {
    const element = line(uuid, n, true);
    if (element) pay.append(element);
  }
  const receive = receiveColumn.cloneNode(false) as HTMLElement;
  // Les objets reçus, tels qu'Item Piles les affiche, sans sa monnaie.
  for (const child of receiveColumn.children) {
    if (child.classList.contains('item-piles-small-text')) break;
    receive.append(child.cloneNode(true));
  }
  if (payment.change.size) {
    const title = document.createElement('span');
    title.className = 'item-piles-small-text item-piles-text-right';
    title.style.marginRight = '0.25rem';
    title.style.marginTop = '0.5rem';
    title.textContent = `${localize('ITEM-PILES.Applications.TradeMerchantItem.Change')}:`;
    receive.append(title);
    for (const [uuid, n] of largestFirst(payment.change)) {
      const element = line(uuid, n, false);
      if (element) receive.append(element);
    }
  }
  shown.append(payLabel.cloneNode(true), receiveLabel.cloneNode(true), pay, receive);
  const warn = (text: string) => {
    const warning = document.createElement('p');
    warning.className = 'notification warning';
    warning.setAttribute('role', 'alert');
    warning.style.gridColumn = '1 / -1';
    warning.style.margin = '0.5rem 0 0';
    warning.textContent = text;
    shown.append(warning);
  };
  const smallest = smallestCoinValue(context.currencyId, context.registry, context.index)!;
  const amount = (key: string, units: number) =>
    amountWarning(key, units * smallest, format ?? { unit: '' }, localize);
  if (payment.lost) warn(amount('COSMERE_ITEM_PILES.Trade.Loss', payment.lost));
  // La commission d'un marchand qui paie en dun est pour lui, pas pour le joueur.
  if (payment.fee && selling) warn(amount('COSMERE_ITEM_PILES.Trade.Fee', payment.fee));
  if (payment.short) {
    warn(localize('COSMERE_ITEM_PILES.Trade.Short'));
    if (confirm && !confirm.disabled) {
      confirm.disabled = true;
      confirm.dataset.cosmereShort = 'true';
    }
  }
  original.style.display = 'none';
  original.after(shown);

  // Prix affichés en haut de la fenêtre : la valeur, par unité et pour la quantité.
  const primary = primaryBaseValue(context.currencyId, context.registry, context.index);
  if (!format) return;
  const unit = api.getPricesForItem(item.item, { seller, buyer, quantity: 1 })[
    Math.max(0, read(item.selectedPriceGroup, 0))
  ];
  const label = root.querySelector('.price-container small');
  if (label && unit?.primary && !label.closest('.multiple-prices')) {
    const text = formatValue(Number(unit.totalCost) * primary, format);
    if (label.textContent !== text) label.textContent = text;
  }
  const totalLabel = root.querySelector<HTMLElement>('div[style*="text-align: right"] > small');
  if (totalLabel && quantity > 1) {
    const text = formatValue(Number(group.totalCost) * primary, format);
    if (totalLabel.textContent !== text) totalLabel.textContent = text;
  }
}

const watched = new WeakSet<Element>();
const open = new Map<HTMLElement, () => void>();

/**
 * À chaque mise à jour d'un acteur ou d'un jeton : un nouveau tirage du marchand ne fait réécrire
 * aucune liste à Item Piles, les fenêtres ouvertes se recalculent donc ici.
 */
export function refreshTradeDialogs(): void {
  for (const [root, update] of open) {
    if (root.isConnected) update();
    else open.delete(root);
  }
}

/** À chaque rendu de la fenêtre de confirmation : le paiement du module, tenu à jour. */
export function displayTradeDialog(
  root: HTMLElement,
  props: TradeDialogProps,
  api: TradeApi,
  readContext: () => CurrencyContext,
  localize: (key: string) => string,
): void {
  const content = root.querySelector('.window-content') ?? root;
  const update = () => {
    try {
      renderPayment(root, props, api, readContext(), localize);
    } catch (error) {
      console.warn('cosmere-item-piles | fenêtre de confirmation laissée à Item Piles', error);
    }
  };
  update();
  open.set(root, update);
  if (watched.has(content)) return;
  watched.add(content);
  // Item Piles réécrit ses listes (quantité, prix choisi) : on refait les nôtres.
  new MutationObserver((records) => {
    const ours = records.every(
      (record) =>
        (record.target as Element).closest?.(`.${SHOWN}`) ||
        [...record.addedNodes].every((node) => (node as Element).classList?.contains(SHOWN)),
    );
    if (!ours) update();
  }).observe(content, { childList: true, subtree: true, characterData: true });
}
