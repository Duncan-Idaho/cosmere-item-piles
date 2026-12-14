// @vitest-environment happy-dom
// Les gabarits d'Item Piles que le module réécrit, rendus depuis ses composants et ses gabarits, puis
// passés au module : il doit y trouver ce qu'il cherche.
import { readFileSync } from 'node:fs';
import Handlebars from 'handlebars';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { displayChatMessage, displayMerchantItem } from '../../src/price-display';
import { displayTradeDialog } from '../../src/trade';
import { sources } from './fetch';
import { setup } from './setup';

vi.mock('item-piles/systems.js', () => ({ SYSTEMS: { DATA: {} } }));
vi.mock('item-piles/socket.js', () => ({ default: {} }));
vi.mock('item-piles/settings.js', () => ({}));
vi.mock('item-piles/hotkeys.js', () => ({ hotkeyActionState: {} }));
vi.mock('item-piles/applications/editors/index.js', () => ({ default: {} }));
vi.mock('item-piles/API/api.js', () => ({ default: {} }));
vi.mock('item-piles/API/private-api.js', () => ({ default: {} }));
vi.mock('item-piles/helpers/compendium-utilities.js', () => ({
  getItemFromCache: (uuid: string) => cache.get(uuid) ?? false,
}));
const cache = new Map<string, object>();

/* eslint-disable @typescript-eslint/no-explicit-any -- code d'Item Piles, sans types. */
let item_piles: Awaited<ReturnType<typeof setup>>;
let Dialog: any;
let PriceSelector: any;
let writable: any;

beforeAll(async () => {
  item_piles = await setup(cache);
  const dialogs = 'item-piles/applications';
  ({ default: Dialog } = await import(
    /* @vite-ignore */ `${dialogs}/dialogs/trade-merchant-item-dialog/trade-merchant-item-dialog-shell.svelte`
  ));
  ({ default: PriceSelector } = await import(
    /* @vite-ignore */ `${dialogs}/components/PriceSelector.svelte`
  ));
  ({ writable } = await import('svelte/store'));
});
afterEach(() => {
  document.body.innerHTML = '';
});
afterAll(() => vi.unstubAllGlobals());

/** Un marchand qui vend un objet à 150 mk à un joueur qui n'a qu'une sphère de 200. */
function purchase() {
  const world = item_piles.world();
  const goods = world.goods(150);
  const seller = world.merchant([goods], { infiniteCurrencies: true });
  const buyer = world.player([world.coins(world.uuidOf(200), 1)]);
  const prices = () => item_piles.api().getPricesForItem(goods, { seller, buyer, quantity: 1 });
  return { world, goods, seller, buyer, prices };
}

const itemStore = (goods: object, prices: unknown) => ({
  item: goods,
  name: writable('Objet ordinaire'),
  img: writable('x.webp'),
  infiniteQuantity: writable(false),
  rarityColor: writable(''),
  itemFlagData: writable({}),
  quantityToBuy: writable(1),
  quantity: writable(1),
  quantityForPrice: writable(1),
  prices: writable(prices),
  selectedPriceGroup: writable(0),
  store: { pileData: writable(false), recipientPileData: writable(false), recipient: true },
});

describe('fenêtre de confirmation d’Item Piles', () => {
  it('le module y trouve les listes et le prix, et écrit le paiement', () => {
    const { world, goods, seller, buyer, prices } = purchase();
    const item = itemStore(goods, prices());
    new Dialog({
      target: document.body,
      props: { item, seller, buyer, settings: {}, elementRoot: undefined },
      context: new Map([['#external', { application: {} }]]),
    });
    const root = document.body;
    const [original] = [...root.querySelectorAll<HTMLElement>('.item-piles-bottom-divider')].filter(
      (element) => element.style.gridTemplateColumns,
    );
    expect(original?.children).toHaveLength(4);

    displayTradeDialog(
      root,
      { item, seller, buyer },
      item_piles.api(),
      () => world.context,
      String,
    );

    const shown = root.querySelector('.cosmere-item-piles-payment')!;
    expect(original!.style.display).toBe('none');
    const lines = (i: number) =>
      [...shown.children[i]!.children].map((e) => e.textContent!.trim().replace(/\u00a0/g, ' '));
    expect(lines(2)).toEqual([expect.stringMatching(/^1 .*\(200 mk\)$/)]);
    // L'objet reçu, puis « Rendu » et la sphère de 50 : la monnaie d'Item Piles a disparu.
    expect(lines(3)).toEqual([
      'Objet ordinaire',
      'ITEM-PILES.Applications.TradeMerchantItem.Change:',
      expect.stringContaining('(50 mk)'),
    ]);
    expect(root.querySelector('.price-container small')!.textContent).toBe('150 mk');
  });
});

describe('ligne de marchand d’Item Piles', () => {
  it('le module remplace le prix que rend PriceSelector', () => {
    const { world, goods, seller, buyer, prices } = purchase();
    document.body.innerHTML =
      '<div id="item-pile-merchant-marchand-x"><div class="row"></div></div>';
    const row = document.querySelector<HTMLElement>('.row')!;
    new PriceSelector({
      target: row,
      props: { item: itemStore(goods, prices()), standalone: false },
    });
    const label = () => row.querySelector('.price-container small')!.textContent;
    expect(label()).toContain('×');
    displayMerchantItem(row, goods, item_piles.api(), () => world.context, [
      { id: 'item-pile-merchant-marchand-x', merchant: seller, recipient: buyer },
    ]);
    expect(label()).toBe('150 mk');
  });
});

describe('carte de chat d’un achat', () => {
  it('le module trouve un libellé de prix par objet et y écrit la valeur', () => {
    const { world, goods, seller, buyer } = purchase();
    const information = item_piles.payment(seller, buyer, goods);
    const template = Handlebars.compile(
      readFileSync(`${sources}/templates/chat/merchant-traded.html`, 'utf8'),
    );
    document.body.innerHTML = template(
      { priceInformation: [information], actor: {}, merchant: {} },
      { allowProtoPropertiesByDefault: true },
    );
    const message = { flags: { 'item-piles': { data: { priceInformation: [information] } } } };
    displayChatMessage(message, document.body, () => world.context);
    expect(
      [...document.querySelectorAll('.item-piles-chat-price')].map((e) => e.textContent),
    ).toEqual(['150 mk']);
  });
});
