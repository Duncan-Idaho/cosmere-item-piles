// La valeur des objets, écrite « 150 mk », « 12 mk 2 cp » là où Item Piles écrit son prix en pièces :
// lignes du marchand (hook `item-piles-renderMerchantItem`) et cartes de chat des échanges
// (`renderChatMessageHTML`). La fenêtre de confirmation garde les pièces réellement échangées.
import {
  clean,
  coinValues,
  formatValue,
  primaryBaseValue,
  tradeValue,
  valueFormat,
  type TradePriceInformation,
} from './currencies';
import type { CurrencyContext } from './currency-context';

interface PriceGroup {
  free?: boolean;
  primary?: boolean;
  baseCost?: number;
  basePrices?: { secondary?: boolean }[];
}

/** La valeur d'un groupe de prix d'Item Piles, s'il n'est fait que de la monnaie principale. */
export function priceGroupValue(groups: PriceGroup[], primaryBase: number): number | undefined {
  if (groups.length !== 1) return undefined;
  const [group] = groups;
  if (!group || group.free || !group.primary || !group.baseCost) return undefined;
  if (group.basePrices?.some((price) => price.secondary)) return undefined;
  return group.baseCost * primaryBase;
}

/** Le texte de la valeur, ou `undefined` si la monnaie n'a pas d'unité. */
export function valueText(context: CurrencyContext, value: number | undefined): string | undefined {
  if (value === undefined) return undefined;
  const format = valueFormat(context.currencyId, context.registry, context.index, context.localize);
  return format && formatValue(value, format);
}

/** Les libellés de prix d'une carte de chat d'échange, dans l'ordre du modèle d'Item Piles. */
export function chatPriceTexts(
  context: CurrencyContext,
  priceInformation: (TradePriceInformation & { buyerReceive?: { contained?: boolean }[] })[],
): (string | undefined)[] {
  const values = coinValues(context.registry, context.index);
  return priceInformation.flatMap((bought) => {
    const value = valueText(context, tradeValue(bought, values));
    const dun = bought.cosmereDun ? valueText(context, bought.cosmereDun) : undefined;
    const part = context.localize?.('COSMERE_ITEM_PILES.Chat.Dun') ?? '{amount} dun';
    const text = value && dun ? `${value} (${part.replace('{amount}', dun)})` : value;
    return (bought.buyerReceive ?? []).filter((item) => !item.contained).map(() => text);
  });
}

/**
 * Item Piles ajoute un nouvel achat du même objet à la carte du précédent, en n'additionnant que le
 * coût : la part payée en dun du dernier achat s'ajoute ici à celle de la carte.
 */
export function addDunToMerged(
  before: TradePriceInformation[],
  after: TradePriceInformation[],
  lastDun: number,
): void {
  if (!lastDun) return;
  before.forEach((old, i) => {
    const merged = after[i];
    if (!merged || !(Number(merged.totalCurrencyCost) > Number(old.totalCurrencyCost))) return;
    merged.cosmereDun = clean((old.cosmereDun ?? 0) + lastDun);
  });
}

interface DisplayApi {
  getPricesForItem(item: unknown, options: { seller: unknown; buyer: unknown }): PriceGroup[];
}

interface MerchantWindow {
  id: string;
  merchant?: { uuid?: string; actor?: { uuid?: string } };
  recipient?: { uuid?: string } | false;
}

const observed = new WeakSet<Element>();

/** Le texte de la valeur d'un objet dans la fenêtre d'un marchand. */
function merchantItemText(
  api: DisplayApi,
  context: CurrencyContext,
  app: MerchantWindow,
  item: { parent?: { uuid?: string } },
): string | undefined {
  const merchant = app.merchant?.actor ?? app.merchant;
  const seller = item.parent;
  if (!merchant || !seller) return undefined;
  const buyer = seller.uuid === merchant.uuid ? app.recipient || undefined : merchant;
  try {
    const groups = api.getPricesForItem(item, { seller, buyer });
    const base = primaryBaseValue(context.currencyId, context.registry, context.index);
    return valueText(context, priceGroupValue(groups, base));
  } catch {
    return undefined;
  }
}

/**
 * Remplace le prix d'une ligne du marchand par la valeur, et la remet chaque fois qu'Item Piles
 * réécrit le sien (quantité, modificateurs du marchand).
 */
export function displayMerchantItem(
  element: HTMLElement,
  item: { parent?: { uuid?: string } },
  api: DisplayApi,
  readContext: () => CurrencyContext,
  windows: Iterable<MerchantWindow>,
): void {
  const container = element.querySelector('.price-container');
  const root = element.closest('[id^="item-pile-merchant-"]');
  const app = root && [...windows].find((candidate) => candidate.id === root.id);
  if (!container || !app) return;

  const apply = () => {
    const label = container.querySelector('small');
    if (!label || container.querySelector('.multiple-prices')) return;
    const text = merchantItemText(api, readContext(), app, item);
    if (text && label.textContent !== text) label.textContent = text;
  };
  apply();
  if (observed.has(container)) return;
  observed.add(container);
  new MutationObserver(apply).observe(container, {
    childList: true,
    subtree: true,
    characterData: true,
  });
}

/** Remplace les prix d'une carte de chat d'échange d'Item Piles par la valeur échangée. */
export function displayChatMessage(
  message: { flags?: Record<string, unknown> },
  html: HTMLElement,
  readContext: () => CurrencyContext,
): void {
  const data = (message.flags?.['item-piles'] as { data?: { priceInformation?: unknown } })?.data;
  const information = data?.priceInformation;
  if (!Array.isArray(information)) return;
  const labels = html.querySelectorAll('.item-piles-chat-price');
  const texts = chatPriceTexts(readContext(), information);
  if (labels.length !== texts.length) return;
  labels.forEach((label, i) => {
    const text = texts[i];
    if (text) label.textContent = text;
  });
}
