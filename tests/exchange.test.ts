// @vitest-environment happy-dom
// Le changeur de sphères : calcul chez le MJ, fenêtre, carte de chat, barre du marchand ; et ce que la
// fenêtre d'achat et la carte d'achat disent des dun.
import { afterEach, describe, expect, it, vi } from 'vitest';
import fr from '../lang/fr.json';
import type { Goal } from '../src/change';
import {
  canExchange,
  displayMerchantBar,
  displayPileItem,
  exchangeCard,
  fillExchange,
  performExchange,
  renderBar,
  type ExchangeActor,
  type ExchangeRequest,
} from '../src/exchange';
import { addDunToMerged, chatPriceTexts } from '../src/price-display';
import {
  displayTradeDialog,
  rewriteTradePrices,
  type CurrencyEntry,
  type TradeApi,
} from '../src/trade';
import { tradeDialog } from './fixtures/itempiles-dom';
import { dunWorld } from './fixtures/trade';

const { context, currencies, uuidOf } = dunWorld();
const read = () => context;
const localize = (key: string) =>
  key
    .split('.')
    .reduce<unknown>(
      (at, part) => (at as Record<string, unknown> | undefined)?.[part],
      fr,
    ) as string;
const text = (element: Element | string) =>
  (typeof element === 'string' ? element : element.textContent).replace(/\u00a0/g, ' ');

interface Purse {
  [uuid: string]: number;
}

/** Un marchand et un joueur, avec leurs sphères, et ce que le MJ leur écrit. */
function table({ stock = {} as Purse, purse = {} as Purse, infinite = false, fee = 0 } = {}) {
  const actor = (uuid: string, coins: Purse, flags = {}) => {
    const items = new Map(Object.entries(coins));
    const update = (list: object[]) => {
      for (const change of list as { _id: string; 'system.quantity': number }[]) {
        items.set(change._id.replace('item-', ''), change['system.quantity']);
      }
    };
    return {
      uuid,
      name: uuid,
      flags,
      isOwner: true,
      items,
      testUserPermission: vi.fn(() => true),
      updateEmbeddedDocuments: vi.fn(async (_type: string, list: object[]) => update(list)),
      createEmbeddedDocuments: vi.fn<(type: string, list: object[]) => Promise<void>>(
        async () => {},
      ),
      setFlag: vi.fn(async () => {}),
    } satisfies ExchangeActor & Record<string, unknown>;
  };
  const merchant = actor('marchand', stock, { 'cosmere-item-piles': { dunFee: fee } });
  const player = actor('joueur', purse);
  const flags: { infiniteCurrencies: boolean; openTimes?: { status: string } } = {
    infiniteCurrencies: infinite,
  };
  const api: TradeApi = {
    isItemPileMerchant: (a) => a === merchant,
    getActorFlagData: () => flags,
    getPricesForItem: () => [],
    getActorCurrencies: (a) => {
      const { items } = a as typeof merchant;
      return currencies.map((c): CurrencyEntry => {
        const quantity = items.get(c.data.uuid);
        const item = quantity !== undefined && { id: `item-${c.data.uuid}` };
        return { ...c, quantity: quantity ?? 0, item };
      });
    },
  };
  return { api, merchant, player, flags };
}

const request = (
  given: Purse,
  received: Purse,
  { goal = 'recharge' as Goal, withDun = true } = {},
): ExchangeRequest => ({
  merchant: 'marchand',
  buyer: 'joueur',
  goal,
  withDun,
  given: Object.entries(given),
  received: Object.entries(received),
});

describe('échange fait par le MJ', () => {
  const dun = uuidOf(10, 'dun');
  const same = uuidOf(10);

  it('déplace les sphères des deux côtés, en complétant ou en créant les piles', async () => {
    const { api, merchant, player } = table({ stock: { [same]: 5 }, purse: { [dun]: 2 } });
    const announce = vi.fn(async () => {});
    const result = await performExchange(
      api,
      context,
      merchant,
      player,
      request({ [dun]: 2 }, { [same]: 2 }),
      {},
      announce,
    );
    expect(result).toBeUndefined();
    expect(merchant.items.get(same)).toBe(3);
    expect(player.items.get(dun)).toBe(0);
    const created = (actor: typeof player) => actor.createEmbeddedDocuments.mock.calls[0]![1];
    expect(created(player)).toEqual([
      expect.objectContaining({
        system: expect.objectContaining({
          quantity: 2,
          price: expect.objectContaining({ currency: 'spheres' }),
        }),
      }),
    ]);
    expect(created(merchant)).toEqual([
      expect.objectContaining({
        system: expect.objectContaining({
          quantity: 2,
          price: expect.objectContaining({ currency: 'dun' }),
        }),
      }),
    ]);
    expect(created(player)[0]).not.toHaveProperty('_id');
    expect(announce).toHaveBeenCalledOnce();
  });

  it('un marchand à réserve infinie reçoit les dun sans rien perdre', async () => {
    const { api, merchant, player } = table({
      stock: { [same]: 1 },
      purse: { [dun]: 3 },
      infinite: true,
    });
    const asked = request({ [dun]: 3 }, { [same]: 3 });
    await performExchange(api, context, merchant, player, asked, {}, async () => {});
    expect(merchant.items.get(same)).toBe(1);
    expect(merchant.createEmbeddedDocuments).toHaveBeenCalled();
  });

  it.each<[string, Parameters<typeof table>[0], Purse, Purse]>([
    ['plus de dun que le joueur n’en a', { purse: { [dun]: 1 } }, { [dun]: 2 }, { [same]: 2 }],
    ['des chargées à la place de dun', { purse: { [same]: 1 } }, { [same]: 1 }, { [same]: 1 }],
    ['une quantité négative', { purse: { [dun]: 1 } }, { [dun]: -1 }, { [same]: -1 }],
    ['une autre contrepartie', { purse: { [dun]: 1 } }, { [dun]: 1 }, { [uuidOf(200)]: 1 }],
    [
      'une commission apparue depuis',
      { purse: { [dun]: 1 }, fee: 10 },
      { [dun]: 1 },
      { [same]: 1 },
    ],
    ['un stock vidé depuis', { purse: { [dun]: 1 }, infinite: false }, { [dun]: 1 }, { [same]: 1 }],
  ])('refuse %s, sans rien déplacer', async (_, options, given, received) => {
    const { api, merchant, player } = table({ infinite: true, ...options });
    const asked = request(given, received);
    const result = await performExchange(api, context, merchant, player, asked, {}, async () => {});
    expect(result).toBe('COSMERE_ITEM_PILES.Exchange.Changed');
    for (const actor of [merchant, player]) {
      expect(actor.updateEmbeddedDocuments).not.toHaveBeenCalled();
      expect(actor.createEmbeddedDocuments).not.toHaveBeenCalled();
    }
  });

  it('change de gemme, et refuse si le stock, la bourse ou la commission ont changé', async () => {
    // 100 mk : un broam de saphir ; 4 mk : le broam de diamant.
    const [big, dunBig, diamond] = [uuidOf(100), uuidOf(100, 'dun'), uuidOf(4)];
    const asked = request({ [big]: 1 }, { [diamond]: 25 }, { goal: 'gems' });
    const ask = (options: Parameters<typeof table>[0], demand = asked) => {
      const { api, merchant, player } = table(options);
      const done = performExchange(api, context, merchant, player, demand, {}, async () => {});
      return done.then((result) => ({ result, merchant, player }));
    };
    const { result, merchant, player } = await ask({
      stock: { [diamond]: 30 },
      purse: { [big]: 1, [diamond]: 1 },
    });
    expect(result).toBeUndefined();
    expect(player.items).toEqual(new Map(Object.entries({ [big]: 0, [diamond]: 26 })));
    expect(merchant.items.get(diamond)).toBe(5);
    expect(merchant.createEmbeddedDocuments).toHaveBeenCalledOnce();

    const free = request({ [dunBig]: 1 }, { [diamond]: 25 }, { goal: 'gems' });
    for (const [options, demand] of [
      [{ stock: { [diamond]: 24 }, purse: { [big]: 1 } }, asked],
      [{ stock: { [diamond]: 30 }, purse: {} }, asked],
      [{ stock: { [diamond]: 30 }, purse: { [dunBig]: 1 }, fee: 4 }, free],
      [
        { stock: { [diamond]: 30 }, purse: { [big]: 1 } },
        { ...asked, goal: 'autre' as Goal },
      ],
    ] as const) {
      const refused = await ask(options, demand);
      expect(refused.result).toBe('COSMERE_ITEM_PILES.Exchange.Changed');
      for (const actor of [refused.merchant, refused.player]) {
        expect(actor.updateEmbeddedDocuments).not.toHaveBeenCalled();
        expect(actor.createEmbeddedDocuments).not.toHaveBeenCalled();
      }
    }
  });

  it('refuse un utilisateur qui ne possède pas le personnage, et un marchand fermé', async () => {
    const { api, merchant, player, flags } = table({ purse: { [dun]: 1 }, infinite: true });
    const asked = request({ [dun]: 1 }, { [same]: 1 });
    const ask = () => performExchange(api, context, merchant, player, asked, {}, async () => {});
    player.testUserPermission.mockReturnValueOnce(false);
    expect(await ask()).toBe('COSMERE_ITEM_PILES.Exchange.Refused');
    flags.openTimes = { status: 'closed' };
    expect(await ask()).toBe('COSMERE_ITEM_PILES.Exchange.Changed');
  });
});

describe('fenêtre de change', () => {
  function open(options: Parameters<typeof table>[0], shopContext = context) {
    const { api, merchant, player } = table(options);
    const all = api.getActorCurrencies;
    const known = new Set(shopContext.index.map(({ uuid, _id }) => uuid ?? _id));
    api.getActorCurrencies = (...args) =>
      all(...args).filter(({ data }) => {
        const uuid = data!.uuid!;
        return known.has(uuid) || known.has(uuid.slice(uuid.lastIndexOf('.') + 1));
      });
    const root = document.createElement('div');
    const confirm = document.createElement('button');
    const proposal = fillExchange(
      root,
      confirm,
      api,
      () => shopContext,
      merchant,
      player,
      localize,
    );
    const input = (value: string) =>
      root.querySelector<HTMLInputElement>(`input[value="${value}"], input[name="${value}"]`);
    const click = (value: string) => {
      const target = input(value)!;
      target.checked = target.type === 'radio' || !target.checked;
      target.dispatchEvent(new Event('change'));
    };
    return { root, confirm, proposal, input, click, shown: () => text(root) };
  }

  it('avec des dun, s’ouvre sur leur recharge, et dit ce qui revient', () => {
    const { root, confirm, proposal, input, shown } = open({
      infinite: true,
      purse: { [uuidOf(10, 'dun')]: 2, [uuidOf(10)]: 1 },
    });
    expect(shown()).toContain('Vos sphères : 3 (30 mk), dont 2 dun');
    expect(proposal()).toEqual({
      goal: 'recharge',
      withDun: true,
      given: [[uuidOf(10, 'dun'), 2]],
      received: [[uuidOf(10), 2]],
    });
    expect(confirm.disabled).toBe(false);
    expect(input('dun')).toBeNull();
    const columns = root.querySelector('.cosmere-item-piles-exchange-columns')!.children;
    expect(text(columns[0]!)).toContain('dun');
    expect(columns[0]!.querySelector('img')!.classList).toContain('cosmere-item-piles-dun');
    expect(text(columns[1]!)).not.toContain('dun');
  });

  it('sans dun, s’ouvre sur le plus de diamants ; chaque choix dit combien de sphères il laisse', () => {
    const { root, proposal, input, click } = open({
      infinite: true,
      purse: { [uuidOf(100)]: 2 },
    });
    expect(input('recharge')!.disabled).toBe(true);
    expect(input('gems')!.checked).toBe(true);
    expect(proposal()!.received).toEqual([[uuidOf(4), 50]]);
    const rows = [...root.querySelectorAll('label')].map((row) => text(row));
    expect(rows).toEqual([
      'Recharger seulement',
      'Le plus de diamants50 sphères',
      'Le moins de sphères1 sphère',
    ]);
    click('compact');
    expect(proposal()).toMatchObject({ goal: 'compact', received: [[uuidOf(200), 1]] });
  });

  it('un choix qui ne changerait rien est indisponible, et sans choix rien ne se confirme', () => {
    const { confirm, proposal, input, shown } = open({
      infinite: true,
      purse: { [uuidOf(4)]: 1 },
    });
    for (const goal of ['recharge', 'gems', 'compact']) expect(input(goal)!.disabled).toBe(true);
    expect(shown()).toContain('Rien à échanger');
    expect(proposal()).toBeUndefined();
    expect(confirm.disabled).toBe(true);
  });

  it('sans monnaie dun dans le monde, le change marche, sans recharge', () => {
    const { registry, ...rest } = context;
    const known = Object.fromEntries(Object.entries(registry).filter(([id]) => id !== 'dun'));
    const index = rest.index.filter((entry) => entry.system?.price?.currency !== 'dun');
    const { proposal, input } = open(
      { infinite: true, purse: { [uuidOf(100)]: 1 } },
      { ...rest, index, registry: known },
    );
    expect(input('recharge')).toBeNull();
    expect(proposal()!.received).toEqual([[uuidOf(4), 25]]);
  });

  it('stock court : le plus grand échange possible, et le dit', () => {
    const { root, confirm, proposal } = open({
      stock: { [uuidOf(10)]: 1 },
      purse: { [uuidOf(10, 'dun')]: 3 },
    });
    expect(root.querySelector('[role="alert"]')!.textContent).toContain('plus grand échange');
    expect(proposal()).toMatchObject({
      given: [[uuidOf(10, 'dun'), 1]],
      received: [[uuidOf(10), 1]],
    });
    expect(confirm.disabled).toBe(false);
  });

  it('commission : annoncée dans chaque choix, et refusable', () => {
    const { proposal, input, click, shown } = open({
      infinite: true,
      fee: 10,
      purse: { [uuidOf(100, 'dun')]: 1, [uuidOf(100)]: 1 },
    });
    expect(input('dun')!.checked).toBe(true);
    for (const goal of ['recharge', 'gems', 'compact']) {
      click(goal);
      expect(shown()).toContain('Recharger mes dun (commission : 10 mk)');
      expect(shown()).toContain('Commission du marchand sur les dun : 10 mk (10 %)');
    }
    click('gems');
    click('dun');
    expect(proposal()).toEqual({
      goal: 'gems',
      withDun: false,
      given: [[uuidOf(100), 1]],
      received: [[uuidOf(4), 25]],
    });
    expect(shown()).not.toContain('Commission du marchand');
    expect(shown()).toContain('commission : 10 mk');
    expect(input('recharge')!.disabled).toBe(true);
  });

  it('sans sphère, le dit', () => {
    const { root, confirm } = open({ infinite: true });
    expect(root.textContent).toBe("Vous n'avez pas de sphères à changer.");
    expect(confirm.disabled).toBe(true);
  });

  it('la carte de chat distingue les états et échappe les noms', () => {
    const { api, merchant, player } = table({ infinite: true });
    player.name = '<b>$&</b>';
    const given = new Map([[uuidOf(50, 'dun'), 1]]);
    const received = new Map([[uuidOf(20), 2]]);
    const units = { given: 250, received: 200, fee: 50 };
    const exchange = { given, received, units, complete: true };
    document.body.innerHTML = exchangeCard(api, context, merchant, player, exchange, localize);
    expect(document.querySelector('b')).toBeNull();
    expect(text(document.body)).toContain('<b>$&</b> échange des sphères avec marchand');
    expect(text(document.body)).toContain('(dun) (50 mk)');
    expect(text(document.body)).toContain('Commission du marchand sur les dun : 10 mk');
  });
});

describe('barre du marchand', () => {
  afterEach(() => {
    document.body.innerHTML = '';
    vi.unstubAllGlobals();
  });
  const show = (isGM: boolean, options = {}, shopContext = context) => {
    const { api, merchant, player, flags } = table({ infinite: true, fee: 5 });
    Object.assign(flags, options);
    vi.stubGlobal('game', { user: { id: 'u', isGM } });
    document.body.innerHTML = '<div id="m"><div class="merchant-top-bar"></div></div>';
    const app = { id: 'm', merchant, recipient: player };
    displayMerchantBar(app, api, () => shopContext, localize);
    displayMerchantBar(app, api, () => shopContext, localize);
    return [...document.querySelectorAll('button')].map((b) => b.textContent.trim());
  };

  it('l’échange pour le joueur, la commission aussi pour le MJ, une seule fois', () => {
    expect(show(false)).toEqual(['Changer des sphères']);
    expect(show(true)).toEqual(['Changer des sphères', 'Commission dun : 5 %']);
  });

  it('le bouton dit ce que valent les dun du personnage', () => {
    const { api, merchant, player } = table({ infinite: true, purse: { [uuidOf(10, 'dun')]: 3 } });
    vi.stubGlobal('game', { user: { id: 'u' } });
    document.body.innerHTML = '<div id="m"><div class="merchant-top-bar"></div></div>';
    displayMerchantBar({ id: 'm', merchant, recipient: player }, api, read, localize);
    expect(text(document.body).trim()).toBe('Changer des sphères (dun : 30 mk)');
  });

  it('pas d’échange chez un marchand fermé', () => {
    expect(show(false, { openTimes: { status: 'closed' } })).toEqual([]);
  });

  it('sans monnaie dun : le change, sans commission ; rien en Mistborn', () => {
    const { registry, ...rest } = context;
    const known = Object.fromEntries(Object.entries(registry).filter(([id]) => id !== 'dun'));
    expect(show(true, {}, { ...rest, registry: known })).toEqual(['Changer des sphères']);
    const { api, merchant } = table();
    expect(canExchange(api, { ...context, currencyId: 'boxings' }, merchant)).toBe(false);
    expect(show(true, {}, { ...context, currencyId: 'boxings' })).toEqual([]);
  });

  it('les boutons appellent leur action', () => {
    document.body.innerHTML = '<div id="m"><div class="merchant-top-bar"></div></div>';
    const bar = { fee: 0, onFee: vi.fn(), onExchange: vi.fn() };
    renderBar(document.getElementById('m')!, bar, localize);
    document.querySelectorAll('button').forEach((button) => button.click());
    expect(bar.onFee).toHaveBeenCalledOnce();
    expect(bar.onExchange).toHaveBeenCalledOnce();
  });
});

describe('fenêtre d’achat et cartes', () => {
  const open = (total: number, options: Parameters<typeof table>[0]) => {
    const { api, merchant, player } = table({ infinite: true, ...options });
    api.getPricesForItem = () => [{ primary: true, totalCost: total / 200 }];
    document.body.innerHTML = tradeDialog();
    const root = document.getElementById('trade-dialog')!;
    const props = { item: { item: {} }, seller: merchant, buyer: player };
    const show = () => displayTradeDialog(root, props, api, read, localize);
    show();
    const shown = root.querySelector('.cosmere-item-piles-payment')!;
    return { root, api, merchant, player, shown, show, button: root.querySelector('button')! };
  };

  it('distingue les dun données des chargées rendues', () => {
    const { shown } = open(40, { purse: { [uuidOf(50, 'dun')]: 1 } });
    expect(text(shown.children[2]!)).toContain('(dun) (50 mk)');
    expect(shown.children[2]!.querySelector('.cosmere-item-piles-dun')).not.toBeNull();
    expect(text(shown.children[3]!)).not.toContain('dun');
    expect(shown.querySelector('[role="alert"]')).toBeNull();
  });

  it('commission : annonce ce qu’elle coûte', () => {
    const { shown } = open(90, { fee: 10, purse: { [uuidOf(50, 'dun')]: 2 } });
    expect(text(shown.querySelector('[role="alert"]')!)).toContain('vous coûte 10 mk de plus');
  });

  it('commission : bloque l’achat qu’elle rend trop cher, et le débloque ensuite', () => {
    const { merchant, button, show, root } = open(50, {
      fee: 10,
      purse: { [uuidOf(50, 'dun')]: 1 },
    });
    expect(button.disabled).toBe(true);
    expect(root.querySelector('[role="alert"]')!.textContent).toContain('pas de quoi payer');
    merchant.flags = {};
    show();
    expect(button.disabled).toBe(false);
  });

  it('commission : le MJ refuse le même achat', () => {
    const { api, merchant, player } = open(50, { fee: 10, purse: { [uuidOf(50, 'dun')]: 1 } });
    const prices = { totalCurrencyCost: 0.25, primary: true, canBuy: true, finalPrices: [] };
    expect(rewriteTradePrices(api, context, merchant, player, prices)).toBe('short');
  });

  it('la carte d’un achat dit la part payée en dun, achats répétés compris', () => {
    const { api, merchant, player } = open(40, { purse: { [uuidOf(50, 'dun')]: 1 } });
    const prices = { totalCurrencyCost: 0.2, primary: true, canBuy: true, finalPrices: [] };
    rewriteTradePrices(api, context, merchant, player, prices);
    const card = { ...prices, buyerReceive: [{}] };
    const said = { ...context, localize: (key: string) => localize(key) ?? key };
    expect(chatPriceTexts(said, [card]).map((t) => text(t!))).toEqual([
      '40 mk (payé avec 50 mk de sphères dun)',
    ]);

    const merged = { ...card, totalCurrencyCost: 0.4 };
    addDunToMerged([card], [merged], 10);
    expect(text(chatPriceTexts(said, [merged])[0]!)).toBe('80 mk (payé avec 60 mk de sphères dun)');
    const paidCharged = { ...card, totalCurrencyCost: 0.4 };
    addDunToMerged([card], [paidCharged], 0);
    expect(text(chatPriceTexts(said, [paidCharged])[0]!)).toContain('50 mk de sphères dun');
  });

  it('la ligne d’un tas dit qu’une pile est dun', () => {
    const { api, player } = table({ purse: { [uuidOf(10, 'dun')]: 1, [uuidOf(10)]: 1 } });
    const row = (uuid: string) => {
      document.body.innerHTML =
        '<img class="item-piles-img"><div class="item-piles-name-container"><p>Nom</p></div>';
      displayPileItem(document.body, { id: `item-${uuid}`, parent: player }, api, context);
      return document.querySelector('p')!.textContent;
    };
    expect(row(uuidOf(10, 'dun'))).toMatch(/\(dun\)$/);
    expect(row(uuidOf(10))).toBe('Nom');
  });
});
