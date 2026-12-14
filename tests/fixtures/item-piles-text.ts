// Doublure de la lecture et de l'écriture des montants en texte d'Item Piles : le comportement de
// `getPriceFromString` et `getStringFromCurrencies` (`src/helpers/pile-utilities.js` au tag 3.3.4),
// sans les dés ni `Roll` (les quantités sont des nombres).

export interface TextCurrency {
  abbreviation: string;
  exchangeRate: number;
  data: { uuid: string };
}

/** Ce qu'Item Piles lit dans un texte : la quantité de chaque monnaie reconnue. */
export function readAmount(
  text: string,
  list: TextCurrency[],
): { uuid: string; quantity: number }[] {
  const currencies = list.map((currency) => ({
    ...currency,
    quantity: 0,
    identifier: currency.abbreviation.toLowerCase().replace('{#}', '').trim(),
  }));
  const alternatives = currencies.map((currency) => `(${currency.identifier})`);
  alternatives.sort((a, b) => b.length - a.length);
  const splitBy = new RegExp('(.*?) *(' + alternatives.join('|') + ')', 'g');
  const parts = [
    ...text.split(',').join('').split(' ').join('').trim().toLowerCase().matchAll(splitBy),
  ];

  const result: { uuid: string; quantity: number }[] = [];
  for (const part of parts) {
    for (const currency of currencies) {
      if (part[2] !== currency.identifier || !currency.exchangeRate) continue;
      result.push({ uuid: currency.data.uuid, quantity: Number(part[1]) });
    }
  }
  return result;
}

/** Le texte qu'Item Piles écrit pour des quantités de monnaies. */
export function writeAmount(amounts: { abbreviation: string; cost: number }[]): string {
  return amounts
    .map(({ abbreviation, cost }) => abbreviation.replace('{#}', String(cost)))
    .join(' ');
}
