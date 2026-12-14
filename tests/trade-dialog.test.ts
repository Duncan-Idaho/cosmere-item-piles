// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CurrencyContext } from '../src/currency-context';
import {
  displayTradeDialog,
  refreshTradeDialogs,
  type CurrencyEntry,
  type TradeApi,
  type TradeDialogProps,
} from '../src/trade';
import { tradeDialog } from './fixtures/itempiles-dom';
import { stubApi, world, type Wallets } from './fixtures/trade';

const spheres = world('spheres');
const merchant = {};
const player = {};
const item = {};
const LABELS: Record<string, string> = {
  'ITEM-PILES.Applications.TradeMerchantItem.Change': 'Rendu',
  'COSMERE_ITEM_PILES.Trade.Loss': 'Perte : {amount}',
};
const localize = (key: string) => LABELS[key] ?? key;

const store = (read: () => number) => ({
  subscribe(run: (value: number) => void) {
    run(read());
    return () => {};
  },
});

interface Options {
  total?: number;
  group?: object;
  quantity?: number;
  wallets?: Wallets;
  infinite?: boolean;
  context?: CurrencyContext;
}

/** La fenêtre d'un achat, ouverte dans la page, avec le module passé dessus. */
function open({
  total = 0.75,
  quantity = 1,
  group,
  wallets = new Map([[player, new Map([[spheres.uuidOf(200), 1]])]]),
  infinite = true,
  context = spheres.context,
}: Options = {}) {
  document.body.innerHTML = tradeDialog({ total: 'total d’Item Piles' });
  const root = document.getElementById('trade-dialog')!;
  const unit = total / quantity;
  const api: TradeApi = {
    ...stubApi(spheres.currencies, wallets, merchant, infinite),
    getPricesForItem: vi.fn((_item, options) => [
      { primary: true, totalCost: options.quantity === 1 ? unit : total, ...group },
    ]),
  };
  const state = { quantity };
  const props: TradeDialogProps = {
    item: {
      item,
      quantityToBuy: store(() => state.quantity),
      selectedPriceGroup: store(() => -1),
    },
    seller: merchant,
    buyer: player,
  };
  displayTradeDialog(root, props, api, () => context, localize);
  return { root, api, props, state };
}

const shown = (root: Element) => root.querySelector<HTMLElement>('.cosmere-item-piles-payment')!;
const original = (root: Element) =>
  root.querySelector<HTMLElement>('.item-piles-bottom-divider[style*="grid-template-columns"]')!;
/** Les textes d'une colonne du module : 2 la colonne « payé », 3 la colonne « reçu ». */
const column = (root: Element, i: number) =>
  [...shown(root).children[i]!.children].map((line) =>
    line.textContent.trim().replace(/\u00a0/g, ' '),
  );

afterEach(() => {
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

describe('fenêtre de confirmation', () => {
  it('remplace les listes par les sphères réellement échangées, avec leur valeur', () => {
    const { root } = open();
    expect(original(root).style.display).toBe('none');
    const [big] = spheres.currencies;
    expect(column(root, 2)).toEqual([`1 ${big!.name} (200 mk)`]);
    const received = column(root, 3);
    expect(received).toHaveLength(3); // la monnaie d'Item Piles a disparu.
    expect(received[0]).toBe('Objet reçu'); // l'objet, tel qu'Item Piles l'affiche.
    expect(received[1]).toBe('Rendu:');
    expect(received[2]).toContain('(50 mk)');
    expect(shown(root).querySelector('[role="alert"]')).toBeNull();
  });

  it('écrit le prix unitaire et le total en valeur', () => {
    const { root } = open({
      quantity: 2,
      total: 1.5,
      wallets: new Map([[player, new Map([[spheres.uuidOf(200), 2]])]]),
    });
    expect(root.querySelector('.price-container small')!.textContent).toBe('150 mk');
    expect(root.querySelector('div[style*="text-align: right"] > small')!.textContent).toBe(
      '300 mk',
    );
  });

  it('pas de ligne « Rendu » quand le compte est juste', () => {
    const { root } = open({ wallets: new Map([[player, new Map([[spheres.uuidOf(50), 3]])]]) });
    expect(column(root, 3)).toEqual(['Objet reçu']);
  });

  it('réserve limitée : annonce la perte exacte', () => {
    const { root } = open({
      infinite: false,
      context: { ...spheres.context, limitedChange: true },
    });
    const alert = shown(root).querySelector('[role="alert"]')!;
    expect(alert.textContent.replace(/\u00a0/g, ' ')).toBe('Perte : 50 mk');
  });

  it.each<[string, Options]>([
    ['gratuit', { group: { free: true } }],
    ['en autre monnaie', { group: { primary: false } }],
    ['mêlé d’une monnaie secondaire', { group: { prices: [{ secondary: true, cost: 1 }] } }],
    ['en monnaie inconnue du module', { context: { ...spheres.context, currencyId: undefined } }],
    ['que le joueur ne peut pas payer', { wallets: new Map() }],
  ])('prix %s : la fenêtre reste celle d’Item Piles', (_, options) => {
    const { root } = open(options);
    expect(shown(root)).toBeNull();
    expect(original(root).style.display).toBe('grid');
  });

  it('se refait quand Item Piles réécrit ses listes, sans boucler', async () => {
    const { root, api, state } = open();
    state.quantity = 2;
    original(root).children[2]!.append(document.createElement('div'));
    await vi.waitFor(() =>
      expect(api.getPricesForItem).toHaveBeenCalledWith(
        item,
        expect.objectContaining({ quantity: 2 }),
      ),
    );
    const calls = vi.mocked(api.getPricesForItem).mock.calls.length;
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(vi.mocked(api.getPricesForItem).mock.calls.length).toBe(calls);
    expect(root.querySelectorAll('.cosmere-item-piles-payment')).toHaveLength(1);
  });

  it('un second rendu ne double pas les listes', () => {
    const { root, api, props } = open();
    displayTradeDialog(root, props, api, () => spheres.context, localize);
    expect(root.querySelectorAll('.cosmere-item-piles-payment')).toHaveLength(1);
  });

  it('rend la main à Item Piles sur une erreur, avec un avertissement', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    document.body.innerHTML = tradeDialog();
    const root = document.getElementById('trade-dialog')!;
    const api = stubApi(spheres.currencies, new Map(), merchant, true);
    api.getPricesForItem = () => {
      throw new Error('Item Piles a changé');
    };
    const props = { item: { item }, seller: merchant, buyer: player };
    displayTradeDialog(root, props, api, () => spheres.context, localize);
    expect(warn).toHaveBeenCalled();
    expect(shown(root)).toBeNull();
    expect(original(root).style.display).toBe('grid');
  });

  // 190 mk payés avec 200 : 10 mk rendus, une valeur que plusieurs sphères partagent. Un tirage
  // inverse les couleurs à valeur égale, les plus fortes restant devant.
  const redraw = () =>
    [...spheres.currencies]
      .reverse()
      .sort((a, b) => b.exchangeRate - a.exchangeRate) as unknown as CurrencyEntry[];
  const tenIn = (list: { exchangeRate?: number; name?: string }[]) =>
    `1 ${list.find((c) => c.exchangeRate === 10 / 200)!.name} (10 mk)`;
  const redrawn = () => ({ infiniteCurrencies: true, overrideCurrencies: redraw() });

  it('suit l’ordre des drapeaux du marchand, pas la liste qu’Item Piles garde en mémoire', () => {
    const { api, props } = open({ total: 0.95 });
    api.getActorFlagData = redrawn;
    document.body.innerHTML = tradeDialog();
    const fresh = document.getElementById('trade-dialog')!;
    displayTradeDialog(fresh, props, api, () => spheres.context, localize);
    expect(tenIn(redraw())).not.toBe(tenIn(spheres.currencies));
    expect(column(fresh, 3)[2]).toBe(tenIn(redraw()));
  });

  it('un tirage arrivé après l’ouverture : la fenêtre se refait', () => {
    const { root, api } = open({ total: 0.95 });
    expect(column(root, 3)[2]).toBe(tenIn(spheres.currencies));
    // Item Piles ne réécrit alors rien dans la fenêtre.
    api.getActorFlagData = redrawn;
    refreshTradeDialogs();
    expect(column(root, 3)[2]).toBe(tenIn(redraw()));
    expect(root.querySelectorAll('.cosmere-item-piles-payment')).toHaveLength(1);
  });

  it('une fenêtre fermée n’est plus recalculée', () => {
    const { root, api } = open();
    root.remove();
    vi.mocked(api.getPricesForItem).mockClear();
    refreshTradeDialogs();
    expect(api.getPricesForItem).not.toHaveBeenCalled();
  });
});
