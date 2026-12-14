// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { displayChatMessage, displayMerchantItem } from '../src/price-display';
import { chatCard, merchantWindow } from './fixtures/itempiles-dom';
import { world } from './fixtures/trade';

const { context, currencies } = world('spheres');
const read = () => context;
const merchant = { uuid: 'Actor.marchand' };
const player = { uuid: 'Actor.joueur' };
const shop = { id: 'item-pile-merchant-m1-abc', merchant: { actor: merchant }, recipient: player };

/** Une ligne de marchand rendue, avec le module passé dessus. */
function row(seller: object = merchant, html = merchantWindow(), groups?: object[]) {
  document.body.innerHTML = html;
  const element = document.querySelector<HTMLElement>('.item-piles-item-row')!;
  const api = {
    getPricesForItem: vi.fn(() => groups ?? [{ primary: true, baseCost: 0.75 }]),
  };
  const item = { parent: seller as { uuid: string } };
  displayMerchantItem(element, item, api, read, [shop]);
  return { element, api, item, label: () => element.querySelector('small')!.textContent };
}

afterEach(() => {
  document.body.innerHTML = '';
});

describe('lignes de la fenêtre du marchand', () => {
  it('écrit la valeur à la place du prix, pour l’achat', () => {
    const { api, item, label } = row();
    expect(label()).toBe('150 mk');
    expect(api.getPricesForItem).toHaveBeenCalledWith(item, { seller: merchant, buyer: player });
  });

  it('pour la vente (objet du joueur), l’acheteur est le marchand', () => {
    const { api, item } = row(player);
    expect(api.getPricesForItem).toHaveBeenCalledWith(item, { seller: player, buyer: merchant });
  });

  it('remet la valeur quand Item Piles réécrit son prix', async () => {
    const { element, label } = row();
    element.querySelector('small')!.textContent = 'prix d’Item Piles';
    await vi.waitFor(() => expect(label()).toBe('150 mk'));
  });

  it.each([
    ['à prix multiples', merchantWindow('x', true), undefined],
    ['gratuit', merchantWindow('x'), [{ primary: true, free: true, baseCost: 1 }]],
  ])('laisse le texte d’un objet %s', (_, html, groups) => {
    expect(row(merchant, html, groups).label()).toBe('x');
  });

  it('laisse le texte si Item Piles refuse de donner le prix', () => {
    document.body.innerHTML = merchantWindow('x');
    const element = document.querySelector<HTMLElement>('.item-piles-item-row')!;
    const api = {
      getPricesForItem: () => {
        throw new Error('refus');
      },
    };
    displayMerchantItem(element, { parent: merchant }, api, read, [shop]);
    expect(element.querySelector('small')!.textContent).toBe('x');
  });

  it('hors d’une fenêtre de marchand, ne fait rien', () => {
    const html = merchantWindow('x').replace('item-pile-merchant-', 'autre-');
    expect(row(merchant, html).label()).toBe('x');
  });
});

describe('cartes de chat des échanges', () => {
  const [big] = currencies;
  const flags = {
    'item-piles': {
      data: {
        priceInformation: [
          { totalCurrencyCost: 0.75, finalPrices: [big], buyerReceive: [{}, { contained: true }] },
          { totalCurrencyCost: 0.062, finalPrices: [big], buyerReceive: [{}] },
        ],
      },
    },
  };
  const card = (message: object, html: string) => {
    document.body.innerHTML = html;
    displayChatMessage(message, document.body, read);
    return [...document.querySelectorAll('.item-piles-chat-price')].map((e) => e.textContent);
  };

  it('écrit la valeur de chaque objet acheté', () => {
    expect(card({ flags }, chatCard(2, 1))).toEqual(['150 mk', '12 mk 2 cp']);
  });

  it('laisse la carte si elle n’a pas la structure attendue', () => {
    expect(card({ flags }, chatCard(3))).toEqual(Array(3).fill('Prix d’Item Piles'));
  });

  it('ignore les autres messages', () => {
    expect(card({}, chatCard(1))).toEqual(['Prix d’Item Piles']);
    expect(card({ flags: { 'item-piles': { data: {} } } }, chatCard(1))).toEqual([
      'Prix d’Item Piles',
    ]);
  });
});
