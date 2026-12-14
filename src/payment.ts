// Les sphères échangées pour un prix : fonction pure, sans Foundry ni Item Piles.
//
// Le payeur donne la combinaison de ses pièces qui fait le moins de pièces échangées (données et
// rendues), puis le moins de monnaie rendue : il paie le compte juste si c'est raisonnable, sinon
// avec une grosse pièce plutôt qu'en vidant ses petites. La monnaie est rendue en plus grosses pièces
// d'abord, en prenant à valeur égale la première pièce de la liste du marchand (mélangée à l'avance :
// couleurs au hasard, mais connues avant l'échange). Si celui qui rend la monnaie n'a pas les pièces,
// elles sont créées, comme le fait Item Piles, sauf avec une réserve limitée (`limitChange`) : il ne
// rend alors que ce qu'il a, et le payeur donne la combinaison qui lui fait perdre le moins.

/** Une pièce de la liste du marchand : identifiant et valeur en plus petites pièces (entier). */
export interface PaymentCoin {
  key: string;
  units: number;
}

/** Ce qu'une partie possède, par identifiant de pièce, ou une réserve infinie. */
export type Holdings = ReadonlyMap<string, number> | 'infinite';

export interface PaymentInput {
  /** Le prix, en plus petites pièces. */
  price: number;
  /** Les pièces, de la plus forte à la plus faible, dans l'ordre de la liste du marchand. */
  coins: PaymentCoin[];
  payer: Holdings;
  /** Celui qui reçoit le paiement et rend la monnaie. */
  receiver: Holdings;
  /** La monnaie rendue se limite à ce que possède `receiver` : rien n'est créé. */
  limitChange?: boolean;
}

export interface Payment {
  /** Pièces données par le payeur. */
  given: Map<string, number>;
  /** Pièces rendues au payeur. */
  change: Map<string, number>;
  /** Ce que le payeur perd, faute de monnaie à lui rendre, en plus petites pièces (absent : rien). */
  lost?: number;
}

/** Au-delà, le calcul serait trop lourd : on laisse Item Piles faire. */
const MAX_UNITS = 200_000;

const count = (holdings: Holdings, key: string) =>
  holdings === 'infinite' ? Infinity : (holdings.get(key) ?? 0);

function add(map: Map<string, number>, key: string, n: number) {
  if (n > 0) map.set(key, (map.get(key) ?? 0) + n);
}

/** Les valeurs distinctes des pièces, de la plus forte à la plus faible. */
function valuesOf(coins: PaymentCoin[]): number[] {
  return [...new Set(coins.map((coin) => coin.units))].sort((a, b) => b - a);
}

/**
 * Une somme payée en plus grosses pièces d'abord, avec ce que possède `holdings`, à valeur égale dans
 * l'ordre de la liste ; ce qui manque est créé, en plus grosses pièces d'abord.
 */
export function makeChange(amount: number, coins: PaymentCoin[], holdings: Holdings) {
  const result = new Map<string, number>();
  let left = amount;
  for (const coin of coins) {
    const n = Math.min(count(holdings, coin.key), Math.floor(left / coin.units));
    add(result, coin.key, n);
    left -= n * coin.units;
  }
  for (const units of valuesOf(coins)) {
    const n = Math.floor(left / units);
    add(result, coins.find((coin) => coin.units === units)!.key, n);
    left -= n * units;
  }
  return result;
}

const total = (map: Map<string, number>) => [...map.values()].reduce((sum, n) => sum + n, 0);

/**
 * Le moins de pièces pour payer exactement chaque montant jusqu'à `limit`, avec les pièces du payeur
 * (sac à dos borné, découpé en puissances de deux). Renvoie le nombre de pièces par montant et de quoi
 * retrouver combien de pièces de chaque valeur.
 */
function fewestCoins(stock: Map<number, number>, limit: number, preferLarger = false) {
  const items: { units: number; coins: number }[] = [];
  // `stock` va des plus grosses aux plus petites. À nombre égal, la dernière pièce traitée
  // l'emporte : en les prenant à l'envers, on préfère les plus grosses.
  for (const [units, available] of preferLarger ? [...stock].reverse() : stock) {
    let left = Math.min(available, Math.floor(limit / units));
    for (let chunk = 1; left > 0; chunk *= 2) {
      const take = Math.min(chunk, left);
      items.push({ units, coins: take });
      left -= take;
    }
  }
  const best = new Float64Array(limit + 1).fill(Infinity);
  best[0] = 0;
  const taken = new Uint8Array(items.length * (limit + 1));
  items.forEach((item, i) => {
    const cost = item.units * item.coins;
    for (let x = limit; x >= cost; x--) {
      const candidate = best[x - cost]! + item.coins;
      if (preferLarger ? candidate <= best[x]! && candidate < Infinity : candidate < best[x]!) {
        best[x] = candidate;
        taken[i * (limit + 1) + x] = 1;
      }
    }
  });
  const rebuild = (amount: number) => {
    const counts = new Map<number, number>();
    let x = amount;
    for (let i = items.length - 1; i >= 0; i--) {
      if (taken[i * (limit + 1) + x]) {
        const item = items[i]!;
        counts.set(item.units, (counts.get(item.units) ?? 0) + item.coins);
        x -= item.units * item.coins;
      }
    }
    return counts;
  };
  return { best, rebuild };
}

/** Le nombre de pièces possédées par valeur, de la plus forte à la plus faible. */
function stockOf(coins: PaymentCoin[], holdings: Holdings) {
  const stock = new Map<number, number>();
  for (const units of valuesOf(coins)) {
    const n = coins
      .filter((coin) => coin.units === units)
      .reduce((sum, coin) => sum + count(holdings, coin.key), 0);
    if (n > 0) stock.set(units, n);
  }
  return stock;
}

/** Les pièces données, par valeur, réparties entre les couleurs du payeur dans l'ordre de la liste. */
function pickCoins(byValue: Map<number, number>, coins: PaymentCoin[], payer: Holdings) {
  const given = new Map<string, number>();
  for (const [units, wanted] of byValue) {
    let left = wanted;
    for (const coin of coins.filter((c) => c.units === units)) {
      const n = Math.min(left, count(payer, coin.key));
      add(given, coin.key, n);
      left -= n;
    }
  }
  return given;
}

/**
 * La monnaie qu'une réserve peut rendre sans rien créer : pour chaque somme due, le plus grand montant
 * qu'elle sait composer sans la dépasser, en le moins de pièces.
 */
function changeFromReserve(coins: PaymentCoin[], reserve: Holdings, limit: number) {
  const { best, rebuild } = fewestCoins(stockOf(coins, reserve), limit, true);
  const reachable = new Int32Array(limit + 1);
  for (let x = 1; x <= limit; x++) reachable[x] = best[x] === Infinity ? reachable[x - 1]! : x;
  return {
    amount: (due: number) => reachable[due]!,
    count: (amount: number) => best[amount]!,
    pick: (amount: number) => pickCoins(rebuild(amount), coins, reserve),
  };
}

/** Les pièces échangées pour `price`, ou `undefined` si le payeur ne peut pas payer. */
export function realisticPayment({
  price,
  coins,
  payer,
  receiver,
  limitChange = false,
}: PaymentInput): Payment | undefined {
  if (!Number.isInteger(price) || price < 0 || !coins.length) return undefined;
  if (price === 0) return { given: new Map(), change: new Map() };

  // Réserve infinie : le compte juste, en plus grosses pièces.
  if (payer === 'infinite')
    return { given: makeChange(price, coins, 'infinite'), change: new Map() };

  const stock = stockOf(coins, payer);
  if (!stock.size) return undefined;

  // Un paiement sans pièce superflue dépasse le prix de moins que sa plus grosse pièce.
  const limit = price + Math.max(...stock.keys()) - 1;
  if (limit > MAX_UNITS) return undefined;
  const { best, rebuild } = fewestCoins(stock, limit);

  const reserve =
    limitChange && receiver !== 'infinite'
      ? changeFromReserve(coins, receiver, limit - price)
      : undefined;

  // La moindre perte, puis le moins de pièces échangées, puis le moins de monnaie rendue.
  let choice: { amount: number; returned: number; lost: number; cost: number } | undefined;
  for (let amount = price; amount <= limit; amount++) {
    if (best[amount] === Infinity) continue;
    const due = amount - price;
    const returned = reserve ? reserve.amount(due) : due;
    const lost = due - returned;
    const cost =
      best[amount]! +
      (reserve ? reserve.count(returned) : total(makeChange(returned, coins, receiver)));
    if (!choice || lost < choice.lost || (lost === choice.lost && cost < choice.cost)) {
      choice = { amount, returned, lost, cost };
    }
  }
  if (!choice) return undefined;
  const { amount, returned, lost } = choice;
  return {
    given: pickCoins(rebuild(amount), coins, payer),
    change: reserve ? reserve.pick(returned) : makeChange(returned, coins, receiver),
    ...(lost > 0 && { lost }),
  };
}
