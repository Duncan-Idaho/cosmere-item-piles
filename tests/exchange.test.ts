// @vitest-environment happy-dom
// L'échange de sphères dun : calcul chez le MJ, fenêtre, carte de chat, barre du marchand ; et ce que la
// fenêtre d'achat et la carte d'achat disent des dun.
import { afterEach, describe, expect, it, vi } from 'vitest';
import fr from '../lang/fr.json';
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

const request = (given: Purse, received: Purse): ExchangeRequest => ({
  merchant: 'marchand',
  buyer: 'joueur',
  given: Object.entries(given),
  received: Object.entries(received),
});

describe('échange fait par le MJ', () => {
  const dun = uuidOf(10, 'dun');
  const same = uuidOf(10);

  it('déplace les sphères des deux côtés, en complétant ou en créant les piles', async () => {
    const { api, merchant, player } = table({ stock: { [same]: 5 }, purse: { [dun]: 3 } });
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
    expect(player.items.get(dun)).toBe(1);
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

describe('fenêtre d’échange', () => {
  function open(options: Parameters<typeof table>[0]) {
    const { api, merchant, player } = table(options);
    const root = document.createElement('div');
    const confirm = document.createElement('button');
    const proposal = fillExchange(root, confirm, api, read, merchant, player, localize);
    const type = (value: string, i = 0) => {
      const input = root.querySelectorAll('input')[i]!;
      input.value = value;
      input.dispatchEvent(new Event('input'));
    };
    return { root, confirm, proposal, type };
  }

  it('propose toutes les dun, et dit ce qui revient', () => {
    const { root, confirm, proposal } = open({
      infinite: true,
      purse: { [uuidOf(10, 'dun')]: 2, [uuidOf(10)]: 1 },
    });
    expect(root.querySelectorAll('input')).toHaveLength(1);
    expect(proposal()).toEqual({
      given: [[uuidOf(10, 'dun'), 2]],
      received: [[uuidOf(10), 2]],
    });
    expect(confirm.disabled).toBe(false);
    expect(text(root)).toContain('(dun) (20 mk)');
    expect(root.querySelector('img')!.classList).toContain('cosmere-item-piles-dun');
    expect(text(root.querySelector('.cosmere-item-piles-exchange-result')!)).not.toContain('dun');
  });

  it('annonce la commission', () => {
    const { root } = open({ infinite: true, fee: 10, purse: { [uuidOf(50, 'dun')]: 2 } });
    expect(text(root)).toContain('Commission du marchand : 10 mk (10 %)');
  });

  it('au-delà du stock : rien de proposé, puis une alerte', () => {
    const { root, confirm, proposal, type } = open({
      stock: { [uuidOf(10)]: 1 },
      purse: { [uuidOf(10, 'dun')]: 3 },
    });
    expect(root.querySelector('input')!.value).toBe('0');
    expect(confirm.disabled).toBe(true);
    type('2');
    expect(root.querySelector('[role="alert"]')).not.toBeNull();
    expect(proposal()).toBeUndefined();
    type('1');
    expect(root.querySelector('[role="alert"]')).toBeNull();
    expect(confirm.disabled).toBe(false);
  });

  it('sans dun, le dit', () => {
    const { root, confirm } = open({ infinite: true, purse: { [uuidOf(10)]: 3 } });
    expect(root.textContent).toBe("Vous n'avez pas de sphères dun.");
    expect(confirm.disabled).toBe(true);
  });

  it('la carte de chat distingue les états et échappe les noms', () => {
    const { api, merchant, player } = table({ infinite: true });
    player.name = '<b>$&</b>';
    const given = new Map([[uuidOf(50, 'dun'), 1]]);
    const received = new Map([[uuidOf(20), 2]]);
    const exchange = { received, units: { given: 250, received: 200, fee: 50 } };
    document.body.innerHTML = exchangeCard(
      api,
      context,
      merchant,
      player,
      exchange,
      given,
      localize,
    );
    expect(document.querySelector('b')).toBeNull();
    expect(text(document.body)).toContain('<b>$&</b> échange des sphères avec marchand');
    expect(text(document.body)).toContain('(dun) (50 mk)');
    expect(text(document.body)).toContain('Commission du marchand : 10 mk');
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
    expect(show(false)).toEqual(['Échanger des sphères dun']);
    expect(show(true)).toEqual(['Échanger des sphères dun', 'Commission dun : 5 %']);
  });

  it('le bouton dit ce que valent les dun du personnage', () => {
    const { api, merchant, player } = table({ infinite: true, purse: { [uuidOf(10, 'dun')]: 3 } });
    vi.stubGlobal('game', { user: { id: 'u' } });
    document.body.innerHTML = '<div id="m"><div class="merchant-top-bar"></div></div>';
    displayMerchantBar({ id: 'm', merchant, recipient: player }, api, read, localize);
    expect(text(document.body).trim()).toBe('Échanger des sphères dun (30 mk)');
  });

  it('pas d’échange chez un marchand fermé', () => {
    expect(show(false, { openTimes: { status: 'closed' } })).toEqual([]);
  });

  it('rien sans monnaie dun', () => {
    const { registry, ...rest } = context;
    const known = Object.fromEntries(Object.entries(registry).filter(([id]) => id !== 'dun'));
    expect(show(true, {}, { ...rest, registry: known })).toEqual([]);
    const { api, merchant } = table();
    expect(canExchange(api, { ...rest, registry: known }, merchant)).toBe(false);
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
