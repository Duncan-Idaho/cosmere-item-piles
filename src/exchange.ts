// L'échange de sphères dun contre des chargées chez un marchand : le bouton de sa fenêtre, la fenêtre
// d'échange, et l'échange lui-même, fait par le MJ (un joueur ne peut pas modifier le marchand). Le
// joueur propose, le MJ refait le calcul avec l'état du moment et n'applique que ce qui a été annoncé.
import { MODULE_ID } from './constants';
import { chargedByDun, coinValues, dunCurrency, formatValue, valueFormat } from './currencies';
import type { CurrencyContext } from './currency-context';
import { cleanFee, FEE_FLAG, merchantFee } from './merchants';
import { exchangeDun, type Exchange } from './payment';
import {
  amountWarning,
  coinLabel,
  coinLine,
  holdingsOf,
  readMerchantCoins,
  type CurrencyEntry,
  type TradeApi,
} from './trade';

interface LooseItem {
  id: string;
}

/** Un acteur de Foundry, réduit à ce dont l'échange a besoin. */
export interface ExchangeActor {
  uuid: string;
  name: string;
  isOwner?: boolean;
  testUserPermission?(user: object, level: string): boolean;
  updateEmbeddedDocuments(type: 'Item', data: object[]): Promise<unknown>;
  createEmbeddedDocuments(type: 'Item', data: object[]): Promise<unknown>;
  setFlag(scope: string, key: string, value: unknown): Promise<unknown>;
}

type Quantities = ReadonlyMap<string, number>;

const entriesByUuid = (api: TradeApi, actor: object) =>
  new Map(api.getActorCurrencies(actor, { getAll: true }).map((e) => [e.data?.uuid ?? '', e]));

/** Un marchand fermé n'échange pas (les horaires automatiques sont ceux d'un calendrier). */
function isClosed(api: TradeApi, merchant: object): boolean {
  return api.getActorFlagData(merchant).openTimes?.status === 'closed';
}

/** Les sphères dun d'un personnage, de la plus forte à la plus faible. */
export function dunOwned(
  api: TradeApi,
  context: CurrencyContext,
  actor: object,
): { uuid: string; quantity: number }[] {
  const states = chargedByDun(context.index);
  const values = coinValues(context.registry, context.index);
  return [...entriesByUuid(api, actor)]
    .filter(([uuid, entry]) => states.has(uuid) && Number(entry.quantity) > 0)
    .map(([uuid, entry]) => ({ uuid, quantity: Number(entry.quantity) }))
    .sort((a, b) => (values.get(b.uuid) ?? 0) - (values.get(a.uuid) ?? 0));
}

/** Le marchand peut-il échanger des dun : monnaie au registre, et sphères du module dans sa liste ? */
export function canExchange(api: TradeApi, context: CurrencyContext, merchant: object): boolean {
  return (
    !!dunCurrency(context.currencyId, context.registry) &&
    api.isItemPileMerchant(merchant) &&
    !!readMerchantCoins(api, context, merchant)?.dun.length
  );
}

/** L'échange de `given` chez un marchand ; `undefined` s'il est impossible. */
export function computeExchange(
  api: TradeApi,
  context: CurrencyContext,
  merchant: object,
  buyer: object,
  given: Quantities,
): (Exchange & { smallest: number }) | undefined {
  const coins = readMerchantCoins(api, context, merchant);
  if (!coins?.dun.length) return undefined;
  const states = chargedByDun(context.index);
  const owned = holdingsOf(api, buyer);
  for (const [uuid, n] of given) {
    if (!states.has(uuid) || !Number.isInteger(n) || n <= 0) return undefined;
    if (owned !== 'infinite' && n > (owned.get(uuid) ?? 0)) return undefined;
  }
  const exchange = exchangeDun({
    given,
    charged: coins.charged,
    dun: coins.dun,
    chargedKey: (uuid) => states.get(uuid),
    reserve: holdingsOf(api, merchant),
    fee: merchantFee(merchant),
  });
  return exchange && { ...exchange, smallest: coins.smallest };
}

// ---------------------------------------------------------------------------------------------
// Chez le MJ.

export interface ExchangeRequest {
  merchant: string;
  buyer: string;
  given: [string, number][];
  /** Ce que la fenêtre a annoncé : l'échange est refusé s'il n'est plus possible tel quel. */
  received: [string, number][];
}

/** `undefined` : fait. Sinon la clé de traduction du refus. */
export type ExchangeResult = string | undefined;

const CHANGED = 'COSMERE_ITEM_PILES.Exchange.Changed';

const same = (a: Quantities, b: Quantities) =>
  a.size === b.size && [...a].every(([uuid, n]) => b.get(uuid) === n);

/** Ajoute ou retire des sphères à un inventaire, en complétant les piles qu'il a déjà. */
async function moveCoins(api: TradeApi, actor: ExchangeActor, changes: Quantities): Promise<void> {
  const entries = entriesByUuid(api, actor);
  const updates: object[] = [];
  const creations: object[] = [];
  for (const [uuid, n] of changes) {
    const entry = entries.get(uuid);
    const item = entry?.item as LooseItem | false | undefined;
    if (item) {
      // Une pile vidée reste à zéro, comme celles qu'Item Piles vide.
      updates.push({ _id: item.id, 'system.quantity': Number(entry!.quantity) + n });
    } else if (n > 0) {
      const data = structuredClone(entry?.data?.item) as Record<string, unknown> | undefined;
      if (!data) throw new Error(`données de la sphère ${uuid} introuvables`);
      delete data._id;
      creations.push({ ...data, system: { ...(data.system as object), quantity: n } });
    }
  }
  if (updates.length) await actor.updateEmbeddedDocuments('Item', updates);
  if (creations.length) await actor.createEmbeddedDocuments('Item', creations);
}

/** Vérifie puis fait l'échange demandé par un utilisateur, et en écrit la carte de chat. */
export async function performExchange(
  api: TradeApi,
  context: CurrencyContext,
  merchant: ExchangeActor,
  buyer: ExchangeActor,
  request: ExchangeRequest,
  user: object,
  announce: (exchange: Exchange, given: Quantities) => Promise<unknown>,
): Promise<ExchangeResult> {
  if (!buyer.testUserPermission?.(user, 'OWNER')) return 'COSMERE_ITEM_PILES.Exchange.Refused';
  if (!canExchange(api, context, merchant) || isClosed(api, merchant)) return CHANGED;
  const given = new Map(request.given);
  const exchange = computeExchange(api, context, merchant, buyer, given);
  if (!exchange || !same(exchange.received, new Map(request.received))) return CHANGED;

  const minus = (coins: Quantities) => [...coins].map(([uuid, n]) => [uuid, -n] as const);
  const infinite = holdingsOf(api, merchant) === 'infinite';
  // Les dun vont au marchand même à réserve infinie, comme les pièces d'un achat dans Item Piles.
  const toMerchant = new Map([...given, ...(infinite ? [] : minus(exchange.received))]);
  await moveCoins(api, merchant, toMerchant);
  await moveCoins(api, buyer, new Map([...minus(given), ...exchange.received]));
  await announce(exchange, given);
  return undefined;
}

// ---------------------------------------------------------------------------------------------
// Affichage.

type Localize = (key: string) => string;

/** Les lignes « 2 <nom> (10 mk) » de sphères, de la plus forte à la plus faible. */
function coinLines(
  context: CurrencyContext,
  entries: Map<string, CurrencyEntry>,
  coins: Quantities,
): HTMLElement[] {
  const values = coinValues(context.registry, context.index);
  const states = chargedByDun(context.index);
  const format = valueFormat(context.currencyId, context.registry, context.index, context.localize);
  return [...coins]
    .sort(([a], [b]) => (values.get(b) ?? 0) - (values.get(a) ?? 0))
    .map(([uuid, n]) => {
      const entry = entries.get(uuid);
      const text = coinLabel(entry?.name ?? '', n, values.get(uuid), format);
      return coinLine(text, entry?.img ?? '', true, states.has(uuid));
    });
}

function element(tag: string, className = '', text = ''): HTMLElement {
  const created = document.createElement(tag);
  if (className) created.className = className;
  if (text) created.textContent = text;
  return created;
}

/** Le montant de la commission d'un échange, en texte ; vide s'il n'y en a pas. */
function feeText(
  context: CurrencyContext,
  exchange: Exchange,
  smallest: number,
  localize: Localize,
): string {
  if (!exchange.units.fee) return '';
  const format = valueFormat(context.currencyId, context.registry, context.index, context.localize);
  const key = 'COSMERE_ITEM_PILES.Exchange.FeeAmount';
  return amountWarning(key, exchange.units.fee * smallest, format ?? { unit: '' }, localize);
}

/** Le contenu de la carte de chat d'un échange : sphères dun données, chargées reçues, commission. */
export function exchangeCard(
  api: TradeApi,
  context: CurrencyContext,
  merchant: ExchangeActor,
  buyer: ExchangeActor,
  exchange: Exchange,
  given: Quantities,
  localize: Localize,
): string {
  const entries = entriesByUuid(api, merchant);
  const card = element('div', 'item-piles-chat-card cosmere-item-piles-exchange-card');
  const title = element('div', 'item-piles-chat-card-title');
  const message = localize('COSMERE_ITEM_PILES.Exchange.Chat')
    .replace('{name}', () => buyer.name)
    .replace('{merchant}', () => merchant.name);
  title.append(element('p', '', message));
  card.append(title);
  const list = (key: string, coins: Quantities) =>
    card.append(element('strong', '', localize(key)), ...coinLines(context, entries, coins));
  list('COSMERE_ITEM_PILES.Exchange.Given', given);
  list('COSMERE_ITEM_PILES.Exchange.Received', exchange.received);
  const smallest = readMerchantCoins(api, context, merchant)?.smallest ?? 1;
  const fee = feeText(context, exchange, smallest, localize);
  if (fee) card.append(element('p', '', fee));
  return card.outerHTML;
}

/** Ce que la fenêtre d'échange demande de faire. */
export type Proposal = Pick<ExchangeRequest, 'given' | 'received'>;

/**
 * Remplit la fenêtre d'échange : une quantité par pile de dun, et en dessous ce que le marchand rend.
 * Renvoie de quoi lire la proposition affichée. Toutes les dun sont proposées si le marchand peut les
 * échanger, aucune sinon.
 */
export function fillExchange(
  root: HTMLElement,
  confirm: HTMLButtonElement | undefined,
  api: TradeApi,
  readContext: () => CurrencyContext,
  merchant: object,
  buyer: object,
  localize: Localize,
): () => Proposal | undefined {
  const context = readContext();
  const entries = entriesByUuid(api, merchant);
  const owned = dunOwned(api, context, buyer);
  const all = new Map(owned.map(({ uuid, quantity }) => [uuid, quantity]));
  const start = computeExchange(api, context, merchant, buyer, all) ? all : new Map();
  const fee = merchantFee(merchant);

  root.replaceChildren();
  if (!owned.length) {
    root.append(element('p', '', localize('COSMERE_ITEM_PILES.Exchange.None')));
    if (confirm) confirm.disabled = true;
    return () => undefined;
  }
  root.append(
    element('p', 'hint', localize('COSMERE_ITEM_PILES.Exchange.Hint')),
    element('strong', '', localize('COSMERE_ITEM_PILES.Exchange.Given')),
  );
  const inputs = owned.map(({ uuid, quantity }) => {
    const row = element('label', 'cosmere-item-piles-exchange-row');
    const input = document.createElement('input');
    input.type = 'number';
    input.min = '0';
    input.max = String(quantity);
    input.step = '1';
    input.value = String(start.get(uuid) ?? 0);
    input.dataset.uuid = uuid;
    row.append(...coinLines(context, entries, new Map([[uuid, quantity]])), input);
    root.append(row);
    return input;
  });
  const result = element('div', 'cosmere-item-piles-exchange-result');
  root.append(result);

  let proposal: Proposal | undefined;
  const update = () => {
    const now = readContext();
    const given = new Map(
      inputs.map((i) => [i.dataset.uuid!, Number(i.value)] as const).filter(([, n]) => n !== 0),
    );
    const exchange = given.size ? computeExchange(api, now, merchant, buyer, given) : undefined;
    proposal = exchange && { given: [...given], received: [...exchange.received] };
    if (confirm) confirm.disabled = !exchange;
    result.replaceChildren(element('strong', '', localize('COSMERE_ITEM_PILES.Exchange.Received')));
    if (exchange) {
      result.append(...coinLines(now, entriesByUuid(api, merchant), exchange.received));
      const text = feeText(now, exchange, exchange.smallest, localize);
      if (text) result.append(element('p', '', `${text} (${fee} %)`));
    } else if (given.size) {
      const text = localize('COSMERE_ITEM_PILES.Exchange.Impossible');
      const alert = element('p', 'notification warning', text);
      alert.setAttribute('role', 'alert');
      result.append(alert);
    }
  };
  for (const input of inputs) input.addEventListener('input', update);
  update();
  return () => proposal;
}

// ---------------------------------------------------------------------------------------------
// La fenêtre du marchand.

const BAR = 'cosmere-item-piles-dun-bar';

export interface MerchantBar {
  fee: number;
  /** Le réglage de la commission, pour le MJ. */
  onFee?: () => void;
  /** L'échange, pour qui a un personnage dans la fenêtre. */
  onExchange?: () => void;
  /** Ce que ses dun valent : Item Piles montre les deux états d'une sphère sous la même image. */
  owned?: string;
}

/** Ajoute ou refait, en haut de la fenêtre du marchand, le bouton d'échange et la commission. */
export function renderBar(
  root: HTMLElement,
  bar: MerchantBar | undefined,
  localize: Localize,
): void {
  root.querySelector(`.${BAR}`)?.remove();
  if (!bar?.onFee && !bar?.onExchange) return;
  const shown = element('div', BAR);
  const add = (name: string, icon: string, text: string, action: () => void) => {
    const button = element('button', name) as HTMLButtonElement;
    button.type = 'button';
    button.append(element('i', icon), ` ${text}`);
    button.addEventListener('click', action);
    shown.append(button);
  };
  if (bar.onExchange) {
    const label = localize('COSMERE_ITEM_PILES.Exchange.Button');
    const text = bar.owned ? `${label} (${bar.owned})` : label;
    add('cosmere-item-piles-exchange-button', 'fas fa-right-left', text, bar.onExchange);
  }
  if (bar.onFee) {
    const text = `${localize('COSMERE_ITEM_PILES.Fee.Label')} ${bar.fee} %`;
    add('cosmere-item-piles-fee-button', 'fas fa-percent', text, bar.onFee);
  }
  root.querySelector('.merchant-top-bar')?.append(shown);
}

// Foundry, vu d'ici.
interface LooseDialog {
  element: HTMLElement;
}
interface LooseUser {
  id: string;
  isGM?: boolean;
}
const foundryGame = () =>
  game as unknown as {
    user: LooseUser;
    users: {
      get(id: string): LooseUser | undefined;
      filter(test: (user: LooseUser) => unknown): LooseUser[];
    };
    settings: { get(namespace: string, key: string): unknown };
  };
const waitDialog = (config: object): Promise<unknown> =>
  (
    foundry as unknown as {
      applications: { api: { DialogV2: { wait(config: object): Promise<unknown> } } };
    }
  ).applications.api.DialogV2.wait(config);
const notify = (message: string) =>
  (ui as unknown as { notifications: { warn(text: string): void } }).notifications.warn(message);

interface Socket {
  register(name: string, handler: (request: ExchangeRequest) => unknown): void;
  executeAsGM(name: string, ...args: unknown[]): Promise<unknown>;
}
let socket: Socket | undefined;

/** Une carte de chat, montrée à qui Item Piles montre les siennes (`outputToChat`). */
async function postCard(content: string, buyer: ExchangeActor, userId: string): Promise<void> {
  const { settings, users } = foundryGame();
  const mode = Number(settings.get('item-piles', 'outputToChat')) || 0;
  if (!mode) return;
  const gms = users.filter((user) => user.isGM).map((user) => user.id);
  const whisper = mode === 1 ? [] : [...new Set([...gms, ...(mode === 2 ? [userId] : [])])];
  const { ChatMessage } = globalThis as unknown as {
    ChatMessage: { create(data: object): Promise<unknown> };
  };
  await ChatMessage.create({ content, speaker: { alias: buyer.name }, whisper });
}

/** À `socketlib.ready` (Item Piles exige socketlib) : le MJ fait les échanges que les joueurs demandent. */
export function registerExchangeSocket(
  getApi: () => TradeApi | undefined,
  readContext: () => CurrencyContext,
  localize: Localize,
): void {
  const { socketlib } = globalThis as unknown as {
    socketlib?: { registerModule(id: string): Socket | undefined };
  };
  socket = socketlib?.registerModule(MODULE_ID);

  const run = async (request: ExchangeRequest, userId: string): Promise<ExchangeResult> => {
    const api = getApi();
    const user = foundryGame().users.get(userId);
    const [merchant, buyer] = (await Promise.all(
      [request.merchant, request.buyer].map((uuid) => fromUuid(uuid)),
    )) as unknown as (ExchangeActor | null)[];
    if (!api || !user || !merchant || !buyer) return CHANGED;
    const context = readContext();
    return performExchange(api, context, merchant, buyer, request, user, (exchange, given) => {
      const card = exchangeCard(api, context, merchant, buyer, exchange, given, localize);
      return postCard(card, buyer, userId);
    });
  };
  // Un échange à la fois : le suivant se calcule sur les inventaires que le précédent a laissés.
  let queue: Promise<unknown> = Promise.resolve();
  socket?.register('exchange', function (this: unknown, request: ExchangeRequest) {
    const { userId } = (this as { socketdata: { userId: string } }).socketdata;
    const result = queue.then(() => run(request, userId));
    queue = result.catch(() => undefined);
    return result;
  });
}

async function openExchange(
  api: TradeApi,
  readContext: () => CurrencyContext,
  merchant: ExchangeActor,
  buyer: ExchangeActor,
  localize: Localize,
): Promise<void> {
  let read: () => Proposal | undefined = () => undefined;
  const answer = await waitDialog({
    window: { title: 'COSMERE_ITEM_PILES.Exchange.Title', icon: 'fas fa-right-left' },
    classes: ['cosmere-item-piles-exchange'],
    position: { width: 420 },
    content: '<div class="cosmere-item-piles-exchange-content"></div>',
    buttons: [
      {
        action: 'exchange',
        label: 'COSMERE_ITEM_PILES.Exchange.Confirm',
        icon: 'fas fa-check',
        default: true,
        callback: () => read(),
      },
      { action: 'cancel', label: 'Cancel', icon: 'fas fa-times' },
    ],
    render: (_event: Event, dialog: LooseDialog) => {
      const root = dialog.element.querySelector<HTMLElement>(
        '.cosmere-item-piles-exchange-content',
      );
      const confirm = dialog.element.querySelector<HTMLButtonElement>('[data-action="exchange"]');
      if (!root) return;
      read = fillExchange(root, confirm ?? undefined, api, readContext, merchant, buyer, localize);
    },
  });
  // Sans proposition, la fenêtre rend l'action du bouton, ou `null` si on la ferme.
  if (!answer || typeof answer !== 'object') return;
  const request = { merchant: merchant.uuid, buyer: buyer.uuid, ...(answer as Proposal) };
  try {
    if (!socket) throw new Error('socketlib absent');
    const refused = (await socket.executeAsGM('exchange', request)) as ExchangeResult | null;
    if (refused) notify(localize(refused));
  } catch (error) {
    console.warn(`${MODULE_ID} | échange impossible`, error);
    notify(localize('COSMERE_ITEM_PILES.Exchange.Failed'));
  }
}

async function openFee(merchant: ExchangeActor, localize: Localize): Promise<void> {
  const answer = await waitDialog({
    window: { title: 'COSMERE_ITEM_PILES.Fee.Title', icon: 'fas fa-percent' },
    position: { width: 420 },
    content: '<div class="cosmere-item-piles-fee-content"></div>',
    buttons: [
      {
        action: 'save',
        label: 'COSMERE_ITEM_PILES.Fee.Save',
        icon: 'fas fa-check',
        default: true,
        callback: (_event: Event, button: HTMLButtonElement) => ({
          fee: button.form?.querySelector<HTMLInputElement>('input[name="fee"]')?.value,
        }),
      },
    ],
    render: (_event: Event, dialog: LooseDialog) => {
      const root = dialog.element.querySelector<HTMLElement>('.cosmere-item-piles-fee-content');
      if (!root) return;
      const input = document.createElement('input');
      Object.assign(input, { type: 'number', name: 'fee', min: '0', max: '100', step: '1' });
      input.value = String(merchantFee(merchant));
      const row = element('label', 'cosmere-item-piles-exchange-row');
      row.append(element('span', '', localize('COSMERE_ITEM_PILES.Fee.Field')), input);
      root.replaceChildren(row, element('p', 'hint', localize('COSMERE_ITEM_PILES.Fee.Hint')));
    },
  });
  const fee = (answer as { fee?: string } | null)?.fee;
  if (fee) await merchant.setFlag(MODULE_ID, FEE_FLAG, cleanFee(fee));
}

interface MerchantWindow {
  id: string;
  merchant?: ExchangeActor & { actor?: ExchangeActor };
  recipient?: (ExchangeActor & { actor?: ExchangeActor }) | false;
}

/** La valeur des dun d'un personnage, en texte ; vide s'il n'en a pas. */
function dunText(api: TradeApi, context: CurrencyContext, actor: object): string {
  const values = coinValues(context.registry, context.index);
  const total = dunOwned(api, context, actor).reduce(
    (sum, { uuid, quantity }) => sum + quantity * (values.get(uuid) ?? 0),
    0,
  );
  const format = valueFormat(context.currencyId, context.registry, context.index, context.localize);
  return total && format ? formatValue(total, format) : '';
}

/** À chaque rendu ou changement d'un marchand : sa barre, si le monde a des sphères dun. */
export function displayMerchantBar(
  app: MerchantWindow,
  api: TradeApi,
  readContext: () => CurrencyContext,
  localize: Localize,
): void {
  const root = document.getElementById(app.id);
  const merchant = app.merchant?.actor ?? app.merchant;
  if (!root || !merchant) return;
  if (!canExchange(api, readContext(), merchant)) return renderBar(root, undefined, localize);
  const buyer = app.recipient ? (app.recipient.actor ?? app.recipient) : undefined;
  const bar: MerchantBar = { fee: merchantFee(merchant) };
  if (foundryGame().user.isGM) bar.onFee = () => void openFee(merchant, localize);
  if (buyer?.isOwner && !isClosed(api, merchant)) {
    bar.owned = dunText(api, readContext(), buyer);
    bar.onExchange = () => void openExchange(api, readContext, merchant, buyer, localize);
  }
  renderBar(root, bar, localize);
}

/** Le nom d'une sphère dun dans la fenêtre d'un tas, où Item Piles écrit celui de la chargée. */
export function displayPileItem(
  row: HTMLElement,
  item: object,
  api: TradeApi,
  context: CurrencyContext,
): void {
  const { id, parent } = item as { id?: string; parent?: object };
  if (!parent || !dunCurrency(context.currencyId, context.registry)) return;
  const states = chargedByDun(context.index);
  const entry = api
    .getActorCurrencies(parent, { getAll: true })
    .find((e) => states.has(e.data?.uuid ?? '') && (e.item as LooseItem | undefined)?.id === id);
  if (!entry) return;
  const name = row.querySelector('.item-piles-name-container > p');
  if (name && entry.name && name.textContent !== entry.name) name.textContent = entry.name;
  row.querySelector('.item-piles-img')?.classList.add('cosmere-item-piles-dun');
}
