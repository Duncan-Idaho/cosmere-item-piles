import { describe, expect, it } from 'vitest';
import { buildCurrencies } from '../src/currencies';
import type { CurrencyContext } from '../src/currency-context';
import { chatPriceTexts, priceGroupValue, valueText } from '../src/price-display';
import { index, registry } from './fixtures/currencies';

const context: CurrencyContext = {
  registry: registry(),
  index: index(),
  currencyId: 'spheres',
  localize: (key) => (key === 'COSMERE_ITEM_PILES.Units.chip' ? 'cp' : key),
};

describe('valeur affichée à la place du prix d’Item Piles', () => {
  it('prend le prix par unité, modificateurs compris, en monnaie principale', () => {
    expect(priceGroupValue([{ primary: true, baseCost: 62, basePrices: [] }], 0.2)).toBe(12.4);
    expect(valueText(context, 12.4)).toBe('12 mk 2 cp');
    expect(valueText(context, 150)).toBe('150 mk');
  });

  it('laisse le texte d’Item Piles pour un objet gratuit, à prix multiples ou en autres monnaies', () => {
    expect(priceGroupValue([{ free: true, primary: true }], 0.2)).toBeUndefined();
    expect(priceGroupValue([{ primary: true, baseCost: 5 }, { baseCost: 2 }], 0.2)).toBeUndefined();
    expect(
      priceGroupValue([{ primary: true, baseCost: 5, basePrices: [{ secondary: true }] }], 0.2),
    ).toBeUndefined();
    expect(valueText(context, undefined)).toBeUndefined();
  });

  it('donne un libellé par objet échangé de la carte de chat, dans l’ordre du modèle', () => {
    const [big] = buildCurrencies('spheres', registry(), index());
    const texts = chatPriceTexts(context, [
      { totalCurrencyCost: 3.75, finalPrices: [big!], buyerReceive: [{}, { contained: true }] },
      { totalCurrencyCost: 0.31, finalPrices: [big!], buyerReceive: [{}] },
    ]);
    expect(texts).toEqual(['150 mk', '12 mk 2 cp']);
  });
});
