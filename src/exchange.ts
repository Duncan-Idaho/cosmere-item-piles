// Le changeur de sphères d'un marchand : le bouton de sa fenêtre, la fenêtre de change, et l'échange
// lui-même, fait par le MJ (un joueur ne peut pas modifier le marchand). Une seule fenêtre pour
// recharger des dun, avoir plus de diamants ou moins de sphères : le joueur choisit un objectif pour
// toute sa bourse, le MJ refait le calcul (`change.ts`) avec l'état du moment et n'applique que ce qui
// a été annoncé.
import { changeSpheres, GOALS, type Change, type Goal } from './change';
import { MODULE_ID } from './constants';
import {
  CHARGED,
  chargedByDun,
  coinValues,
  dunCurrency,
  formatValue,
  gemRates,
  valueFormat,
} from './currencies';
import type { CurrencyContext } from './currency-context';
import { cleanFee, FEE_FLAG, merchantFee } from './merchants';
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

/** Les sphères d'un personnage que le marchand connaît, de la plus forte à la plus faible. */
function spheresOwned(
  api: TradeApi,
  context: CurrencyContext,
  merchant: object,
  actor: object,
): { uuid: string; quantity: number; dun: boolean }[] {
  const coins = readMerchantCoins(api, context, merchant);
  const owned = holdingsOf(api, actor);
  if (!coins || owned === 'infinite') return [];
  const list = (from: typeof coins.charged, dun: boolean) =>
    from.map(({ key, units }) => ({ uuid: key, quantity: owned.get(key) ?? 0, dun, units }));
  return [...list(coins.dun, true), ...list(coins.charged, false)]
    .filter(({ quantity }) => quantity > 0)
    .sort((a, b) => +b.dun - +a.dun || b.units - a.units);
}

/** Le marchand change-t-il des sphères : un monde qui en a, et une liste que le module connaît ? */
export function canExchange(api: TradeApi, context: CurrencyContext, merchant: object): boolean {
  return (
    context.currencyId === CHARGED &&
    api.isItemPileMerchant(merchant) &&
    !!readMerchantCoins(api, context, merchant)?.charged.length
  );
}

/** Le plus grand échange possible vers un objectif ; `undefined` s'il ne changerait rien. */
export function computeExchange(
  api: TradeApi,
  context: CurrencyContext,
  merchant: object,
  buyer: object,
  goal: Goal,
  withDun = true,
): (Change & { smallest: number }) | undefined {
  const coins = readMerchantCoins(api, context, merchant);
  if (!coins || !GOALS.includes(goal)) return undefined;
  const states = chargedByDun(context.index);
  const rates = gemRates(context.registry, context.index);
  // Sans image reconnue, « le plus de diamants » ne veut rien dire.
  if (goal === 'gems' && ![...rates.values()].includes(1)) return undefined;
  const purse = spheresOwned(api, context, merchant, buyer).filter(({ dun }) => withDun || !dun);
  const change = changeSpheres({
    goal,
    purse: new Map(purse.map(({ uuid, quantity }) => [uuid, quantity])),
    charged: coins.charged,
    dun: coins.dun,
    chargedKey: (uuid) => states.get(uuid),
    gemRate: (uuid) => rates.get(uuid),
    reserve: holdingsOf(api, merchant),
    fee: merchantFee(merchant),
  });
  return change && { ...change, smallest: coins.smallest };
}

// ---------------------------------------------------------------------------------------------
// Chez le MJ.

export interface ExchangeRequest {
  merchant: string;
  buyer: string;
  goal: Goal;
  /** Les dun sont du change ; faux si le joueur refuse la commission. */
  withDun: boolean;
  /** Ce que la fenêtre a annoncé : l'échange est refusé s'il n'est plus possible tel quel. */
  given: [string, number][];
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
  announce: (exchange: Change) => Promise<unknown>,
): Promise<ExchangeResult> {
  if (!buyer.testUserPermission?.(user, 'OWNER')) return 'COSMERE_ITEM_PILES.Exchange.Refused';
  if (!canExchange(api, context, merchant) || isClosed(api, merchant)) return CHANGED;
  const { goal, withDun } = request;
  const exchange = computeExchange(api, context, merchant, buyer, goal, withDun);
  if (!exchange) return CHANGED;
  const { given, received } = exchange;
  if (!same(given, new Map(request.given))) return CHANGED;
  if (!same(received, new Map(request.received))) return CHANGED;

  const minus = (coins: Quantities) => [...coins].map(([uuid, n]) => [uuid, -n] as const);
  const infinite = holdingsOf(api, merchant) === 'infinite';
  // Les sphères données vont au marchand même à réserve infinie, comme les pièces d'un achat dans Item Piles.
  const toMerchant = new Map([...given, ...(infinite ? [] : minus(received))]);
  await moveCoins(api, merchant, toMerchant);
  await moveCoins(api, buyer, new Map([...minus(given), ...received]));
  await announce(exchange);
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
  exchange: Change,
  smallest: number,
  localize: Localize,
): string {
  if (!exchange.units.fee) return '';
  const format = valueFormat(context.currencyId, context.registry, context.index, context.localize);
  const key = 'COSMERE_ITEM_PILES.Exchange.FeeAmount';
  return amountWarning(key, exchange.units.fee * smallest, format ?? { unit: '' }, localize);
}

/** Le contenu de la carte de chat d'un échange : sphères données, reçues, commission. */
export function exchangeCard(
  api: TradeApi,
  context: CurrencyContext,
  merchant: ExchangeActor,
  buyer: ExchangeActor,
  exchange: Change,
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
  list('COSMERE_ITEM_PILES.Exchange.Given', exchange.given);
  list('COSMERE_ITEM_PILES.Exchange.Received', exchange.received);
  const smallest = readMerchantCoins(api, context, merchant)?.smallest ?? 1;
  const fee = feeText(context, exchange, smallest, localize);
  if (fee) card.append(element('p', '', fee));
  return card.outerHTML;
}

/** Ce que la fenêtre de change demande de faire. */
export type Proposal = Omit<ExchangeRequest, 'merchant' | 'buyer'>;

/**
 * Remplit la fenêtre de change : ce que le joueur possède, un objectif par ligne avec le nombre de
 * sphères qu'il laisse, et ce qui changera de mains. Renvoie de quoi lire la proposition affichée. Un
 * objectif qui ne changerait rien est indisponible ; le premier possible est choisi.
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
  const say = (key: string, values: Record<string, string | number> = {}) =>
    Object.entries(values).reduce(
      (text, [name, value]) => text.replace(`{${name}}`, () => String(value)),
      localize(`COSMERE_ITEM_PILES.Exchange.${key}`),
    );
  const owned = spheresOwned(api, context, merchant, buyer);
  const dun = owned.filter((sphere) => sphere.dun);
  const count = (list: typeof owned) => list.reduce((sum, { quantity }) => sum + quantity, 0);
  const spheres = count(owned);

  root.replaceChildren();
  if (!spheres) {
    root.append(element('p', '', say('None')));
    if (confirm) confirm.disabled = true;
    return () => undefined;
  }
  const format = valueFormat(context.currencyId, context.registry, context.index, context.localize);
  const values = coinValues(context.registry, context.index);
  const valueOf = (list: typeof owned) =>
    list.reduce((sum, { uuid, quantity }) => sum + quantity * (values.get(uuid) ?? 0), 0);
  const amount = (value: number) =>
    formatValue(value, format ?? { unit: '' }).replace(/ /g, '\u00a0');
  const summary = { amount: amount(valueOf(owned)), count: spheres, dun: count(dun) };
  root.append(element('p', '', say(dun.length ? 'PurseDun' : 'Purse', summary)));

  const hasDun = !!dunCurrency(context.currencyId, context.registry);
  const choices = GOALS.filter((goal) => goal !== 'recharge' || hasDun).map((goal) => {
    const row = element('label', 'cosmere-item-piles-exchange-row');
    const input = document.createElement('input');
    input.type = 'radio';
    input.name = 'goal';
    input.value = goal;
    const left = element('span');
    row.append(input, element('span', '', say(`Goals.${goal}`)), left);
    root.append(row);
    return { goal, row, input, left };
  });

  const fee = merchantFee(merchant);
  const withDun = document.createElement('input');
  withDun.type = 'checkbox';
  withDun.name = 'dun';
  withDun.checked = true;
  const feeLabel = element('span');
  if (fee && dun.length) {
    const row = element('label', 'cosmere-item-piles-exchange-row');
    row.append(withDun, feeLabel);
    root.append(row);
  }
  const result = element('div', 'cosmere-item-piles-exchange-result');
  root.append(result);

  let proposal: Proposal | undefined;
  const update = () => {
    const now = readContext();
    const change = (goal: Goal) =>
      computeExchange(api, now, merchant, buyer, goal, withDun.checked);
    const changes = new Map(choices.map(({ goal }) => [goal, change(goal)]));
    const sum = (coins: Quantities) => [...coins.values()].reduce((all, n) => all + n, 0);
    for (const { goal, row, input, left } of choices) {
      const possible = changes.get(goal);
      input.disabled = !possible;
      if (!possible) input.checked = false;
      row.classList.toggle('disabled', !possible);
      const after = possible ? spheres - sum(possible.given) + sum(possible.received) : 0;
      left.textContent = possible ? say(after === 1 ? 'CountOne' : 'Count', { count: after }) : '';
    }
    const chosen =
      choices.find(({ input }) => input.checked) ?? choices.find(({ input }) => !input.disabled);
    if (chosen) chosen.input.checked = true;
    const exchange = chosen && changes.get(chosen.goal);
    proposal = exchange && {
      goal: chosen.goal,
      withDun: withDun.checked,
      given: [...exchange.given],
      received: [...exchange.received],
    };
    // Ce que coûte ce choix ; dun refusées, ce que coûterait de toutes les recharger.
    const smallest = readMerchantCoins(api, now, merchant)?.smallest ?? 1;
    const all = Math.ceil((Math.round(valueOf(dun) / smallest) * fee) / 100);
    const cost = exchange && withDun.checked ? exchange.units.fee : all;
    feeLabel.textContent = say('WithDun', { amount: amount(cost * smallest) });
    if (confirm) confirm.disabled = !exchange;
    result.replaceChildren();
    const alert = (key: string) => {
      const shown = element('p', 'notification warning', say(key));
      shown.setAttribute('role', 'alert');
      result.append(shown);
    };
    if (!exchange) return alert('Impossible');
    if (!exchange.complete) alert('Partial');
    const entries = entriesByUuid(api, merchant);
    const column = (key: string, coins: Quantities) => {
      const shown = element('div');
      shown.append(element('strong', '', say(key)), ...coinLines(now, entries, coins));
      return shown;
    };
    const columns = element('div', 'cosmere-item-piles-exchange-columns');
    columns.append(column('Given', exchange.given), column('Received', exchange.received));
    result.append(columns);
    const text = feeText(now, exchange, exchange.smallest, localize);
    if (text) result.append(element('p', '', `${text} (${fee} %)`));
  };
  for (const { input } of choices) input.addEventListener('change', update);
  withDun.addEventListener('change', update);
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
    const dun = localize('COSMERE_ITEM_PILES.Exchange.Owned');
    const text = bar.owned ? `${label} ${dun.replace('{amount}', bar.owned)}` : label;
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
    return performExchange(api, context, merchant, buyer, request, user, (exchange) => {
      const card = exchangeCard(api, context, merchant, buyer, exchange, localize);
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
    position: { width: 520 },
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
function dunText(api: TradeApi, context: CurrencyContext, merchant: object, actor: object): string {
  const values = coinValues(context.registry, context.index);
  const total = spheresOwned(api, context, merchant, actor)
    .filter(({ dun }) => dun)
    .reduce((sum, { uuid, quantity }) => sum + quantity * (values.get(uuid) ?? 0), 0);
  const format = valueFormat(context.currencyId, context.registry, context.index, context.localize);
  return total && format ? formatValue(total, format) : '';
}

/** À chaque rendu ou changement d'un marchand : sa barre, si le monde a des sphères. */
export function displayMerchantBar(
  app: MerchantWindow,
  api: TradeApi,
  readContext: () => CurrencyContext,
  localize: Localize,
): void {
  const root = document.getElementById(app.id);
  const merchant = app.merchant?.actor ?? app.merchant;
  if (!root || !merchant) return;
  const context = readContext();
  if (!canExchange(api, context, merchant)) return renderBar(root, undefined, localize);
  const buyer = app.recipient ? (app.recipient.actor ?? app.recipient) : undefined;
  const bar: MerchantBar = { fee: merchantFee(merchant) };
  const hasDun = !!dunCurrency(context.currencyId, context.registry);
  if (hasDun && foundryGame().user.isGM) bar.onFee = () => void openFee(merchant, localize);
  if (buyer?.isOwner && !isClosed(api, merchant)) {
    bar.owned = dunText(api, context, merchant, buyer);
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
