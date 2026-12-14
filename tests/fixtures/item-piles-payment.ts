// Reprise des calculs d'Item Piles 3.3.4 (`src/helpers/pile-utilities.js`) qui décident des pièces
// données et rendues dans un échange avec un marchand : `getDecimalDifferenceBetweenExchangeRates`,
// la première branche de `getPriceArray` (monnaie principale au plus petit taux) et `getPaymentData`
// (monnaies principales seulement). Sert à vérifier ce que la configuration du module produit.
import type { ListedCurrency } from '../../src/currencies';

interface Coin extends ListedCurrency {
  data: { uuid: string };
}

const roundTo = (value: number, decimals: number) =>
  Math.round(value * 10 ** decimals) / 10 ** decimals;

export function decimalsOf(currencies: ListedCurrency[]): number {
  const defaults = 5;
  const all = currencies.map((c) => c.exchangeRate);
  if (all.length === 1 || new Set(all).size === all.length) return defaults;
  const smallest = Math.min(...all);
  if (smallest >= 1) return 0;
  return (smallest / Math.max(...all)).toString().split('.')[1]!.length;
}

/**
 * `getPriceArray` : première branche (monnaie principale au plus petit taux) ou seconde (la partie
 * entière dans la principale, la fraction répartie dans l'ordre de la liste).
 */
export function priceArray(total: number, list: Coin[]) {
  const primary = list.find((c) => c.primary)!;
  if (primary.exchangeRate === Math.min(...list.map((c) => c.exchangeRate))) {
    let cost = total;
    return list.map((currency) => {
      const count = Math.floor(cost / currency.exchangeRate);
      cost -= count * currency.exchangeRate;
      return { ...currency, cost: count };
    });
  }
  const decimals = decimalsOf(list);
  let fraction = roundTo(total % 1, decimals);
  const whole = Math.round(total - fraction);
  const prices: (Coin & { cost: number })[] = [];
  if (whole) prices.push({ ...primary, cost: whole });
  for (const currency of list) {
    if (currency === primary && whole) continue;
    const count = Math.floor(roundTo(fraction / currency.exchangeRate, decimals));
    fraction = roundTo(fraction - count * currency.exchangeRate, decimals);
    prices.push({ ...currency, cost: count });
  }
  return prices.sort((a, b) => b.exchangeRate - a.exchangeRate);
}

export interface Payment {
  /** Pièces données par l'acheteur, par UUID. */
  given: Map<string, number>;
  /** Pièces rendues à l'acheteur, par UUID. */
  change: Map<string, number>;
}

/**
 * `getPaymentData` : l'acheteur paie `total` (en monnaie principale) avec ce qu'il possède
 * (`Infinity` pour un marchand à réserve infinie) ; la liste est celle du marchand.
 */
export function payment(
  total: number,
  list: Coin[],
  holdings: Map<string, number> | 'infinite',
): Payment {
  const decimals = decimalsOf(list);
  const has = (uuid: string) => (holdings === 'infinite' ? Infinity : (holdings.get(uuid) ?? 0));
  const prices = priceArray(total, list);
  let left = total;
  const inverse = prices.at(-1)!.primary && prices.at(-1)!.exchangeRate === 1;

  let final: (Coin & { cost: number; owned: number; quantity: number })[] = [];
  for (let i = prices.length - 1, j = 0; i >= 0; i--, j++) {
    const price = prices[inverse ? j : i]!;
    const entry = { ...price, owned: has(price.data.uuid), quantity: 0 };
    if (left <= 0 || !price.cost) {
      final.push(entry);
      continue;
    }
    entry.quantity = Math.min(entry.owned, price.cost);
    if (price.primary && roundTo(entry.owned * price.exchangeRate, decimals) > left) {
      entry.quantity = Math.ceil(left);
    }
    final.push(entry);
    left = roundTo(left - entry.quantity * price.exchangeRate, decimals);
  }

  for (let guard = 0; left > 0; guard++) {
    if (guard > 100) throw new Error("l'acheteur ne peut pas payer");
    for (const entry of final) {
      const available = entry.owned - entry.quantity;
      if (!available) continue;
      const count = Math.ceil(Math.min(available, left / entry.exchangeRate));
      entry.quantity += count;
      left = roundTo(left - count * entry.exchangeRate, decimals);
      if (left <= 0) break;
    }
    if (left > 0) final = final.sort((a, b) => b.exchangeRate - a.exchangeRate);
  }
  final = final.sort((a, b) => b.exchangeRate - a.exchangeRate);

  const change = new Map<string, number>();
  let owed = Math.abs(left);
  for (const currency of list) {
    if (!owed) break;
    const count = Math.floor(roundTo(owed / currency.exchangeRate, decimals));
    owed = roundTo(owed - count * currency.exchangeRate, decimals);
    if (!count) continue;
    const paid = final.find((entry) => entry.data.uuid === currency.data.uuid);
    if (!paid) continue;
    if (paid.quantity - count >= 0) paid.quantity -= count;
    else {
      change.set(currency.data.uuid, count - paid.quantity);
      paid.quantity = 0;
    }
  }

  const given = new Map(
    final.filter((entry) => entry.quantity).map((entry) => [entry.data.uuid, entry.quantity]),
  );
  return { given, change };
}
