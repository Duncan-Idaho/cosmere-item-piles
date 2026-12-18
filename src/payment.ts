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
  /** Les pièces de la monnaie rendue, si ce ne sont pas celles du paiement. */
  changeCoins?: PaymentCoin[];
}

export interface Payment {
  /** Pièces données par le payeur. */
  given: Map<string, number>;
  /** Pièces rendues au payeur. */
  change: Map<string, number>;
  /** Ce que le payeur perd, faute de monnaie à lui rendre, en plus petites pièces (absent : rien). */
  lost?: number;
  /** Ce que la commission du marchand retient sur les sphères dun données (absent : rien). */
  fee?: number;
  /** Les pièces du payeur suffisent à leur valeur, mais pas une fois la commission retenue. */
  short?: boolean;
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
  changeCoins = coins,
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
      ? changeFromReserve(changeCoins, receiver, limit - price)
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
      (reserve ? reserve.count(returned) : total(makeChange(returned, changeCoins, receiver)));
    if (!choice || lost < choice.lost || (lost === choice.lost && cost < choice.cost)) {
      choice = { amount, returned, lost, cost };
    }
  }
  if (!choice) return undefined;
  const { amount, returned, lost } = choice;
  return {
    given: pickCoins(rebuild(amount), coins, payer),
    change: reserve ? reserve.pick(returned) : makeChange(returned, changeCoins, receiver),
    ...(lost > 0 && { lost }),
  };
}

// ---------------------------------------------------------------------------------------------
// Les deux états d'une sphère. Sans commission, le payeur se défait d'abord de ses dun, et la monnaie
// lui revient en chargées. Avec une commission, une dun vaut moins chez ce marchand : le payeur donne
// d'abord ses chargées, et ne complète en dun que ce qui manque. La commission est retenue sur ce
// complément, et sa monnaie est rendue en dun : un petit achat n'est pas un échange gratuit.

export interface SpherePaymentInput {
  price: number;
  charged: PaymentCoin[];
  /** Les mêmes pièces déchargées ; vide quand le monde n'a pas cette monnaie. */
  dun: PaymentCoin[];
  payer: Holdings;
  receiver: Holdings;
  limitChange?: boolean;
  /** Le payeur donne ses dun d'abord (un joueur ; un marchand paie d'abord en chargées). */
  dunFirst?: boolean;
  /** La commission du marchand sur les dun, en pour cent (entier de 0 à 100). */
  fee?: number;
}

/** La valeur totale des pièces possédées, en plus petites pièces. */
export function unitsOwned(coins: PaymentCoin[], holdings: Holdings): number {
  return coins.reduce((sum, coin) => sum + count(holdings, coin.key) * coin.units, 0);
}

/** Toutes les pièces possédées, ajoutées à un paiement. */
function plusAll(given: Map<string, number>, coins: PaymentCoin[], holdings: Holdings) {
  const all = new Map(given);
  for (const coin of coins) add(all, coin.key, count(holdings, coin.key));
  return all;
}

/** Le paiement qui fait perdre le moins ; à égalité, le premier proposé. */
function leastLost(options: (() => Payment | undefined)[]): Payment | undefined {
  let best: Payment | undefined;
  for (const option of options) {
    const payment = option();
    if (payment && (!best || (payment.lost ?? 0) < (best.lost ?? 0))) best = payment;
    if (best && !best.lost) return best;
  }
  return best;
}

/** Chargées et dun mêlées, de la plus forte à la plus faible, les chargées d'abord à valeur égale. */
const bothStates = (charged: PaymentCoin[], dun: PaymentCoin[]) =>
  [...charged, ...dun].sort((a, b) => b.units - a.units);

/**
 * Les sphères échangées pour `price`, selon leur état ; `undefined` si le payeur ne peut pas payer.
 * Une même pièce n'est jamais donnée et rendue à la fois : Item Piles, qui applique le paiement pile
 * par pile, n'en garderait que le dernier mouvement.
 */
export function spherePayment(input: SpherePaymentInput): Payment | undefined {
  const payment = choosePayment(input);
  for (const [key, returned] of payment?.change ?? []) {
    const both = Math.min(returned, payment!.given.get(key) ?? 0);
    if (!both) continue;
    for (const coins of [payment!.given, payment!.change]) {
      const left = coins.get(key)! - both;
      if (left) coins.set(key, left);
      else coins.delete(key);
    }
  }
  return payment;
}

function choosePayment(input: SpherePaymentInput): Payment | undefined {
  const { price, charged, dun, payer, receiver, limitChange, dunFirst = true, fee = 0 } = input;
  const base = { payer, receiver, limitChange };
  const dunOwned = payer === 'infinite' ? 0 : unitsOwned(dun, payer);
  const changes = limitChange ? [charged, bothStates(charged, dun)] : [charged];
  const pay = (amount: number, coins: PaymentCoin[]) =>
    changes.map(
      (changeCoins) => () => realisticPayment({ ...base, price: amount, coins, changeCoins }),
    );
  if (!dun.length || !Number.isInteger(price) || price <= 0) {
    return realisticPayment({ ...base, price, coins: charged });
  }
  if (!dunOwned) return leastLost(pay(price, charged));

  if (fee > 0 || !dunFirst) {
    const chargedOwned = unitsOwned(charged, payer);
    if (chargedOwned >= price) return leastLost(pay(price, charged));
    const missing = price - chargedOwned;
    // Le montant en dun dont la valeur, commission retenue, couvre ce qui manque.
    const due = fee < 100 ? Math.ceil((missing * 100) / (100 - fee)) : Infinity;
    if (dunOwned < due) {
      return dunOwned < missing ? undefined : { given: new Map(), change: new Map(), short: true };
    }
    const rest = realisticPayment({ ...base, price: due, coins: dun });
    if (!rest) return undefined;
    return {
      ...rest,
      given: plusAll(rest.given, charged, payer),
      ...(due > missing && { fee: due - missing }),
    };
  }

  const withAllDun = () => {
    const rest = leastLost(pay(price - dunOwned, charged));
    return rest && { ...rest, given: plusAll(rest.given, dun, payer) };
  };
  return leastLost([
    ...(dunOwned >= price ? pay(price, dun) : [withAllDun]),
    ...pay(price, bothStates(charged, dun)),
  ]);
}

export interface ExchangeInput {
  /** Les dun données, par identifiant. */
  given: ReadonlyMap<string, number>;
  charged: PaymentCoin[];
  dun: PaymentCoin[];
  /** L'identifiant de la même sphère, chargée. */
  chargedKey(dunKey: string): string | undefined;
  /** Les sphères chargées du marchand. */
  reserve: Holdings;
  fee?: number;
}

export interface Exchange {
  received: Map<string, number>;
  /** Valeur donnée, rendue et retenue, en plus petites pièces. */
  units: { given: number; received: number; fee: number };
}

/**
 * Des dun contre des chargées de même valeur, moins la commission (arrondie en faveur du marchand).
 * Sans commission, chaque sphère est rendue en la même si le marchand l'a. `undefined` si son stock ne
 * fait pas le compte exact : personne ne perd rien sans l'avoir voulu.
 */
export function exchangeDun(input: ExchangeInput): Exchange | undefined {
  const { given, charged, dun, chargedKey, reserve, fee = 0 } = input;
  const unitsGiven = unitsOwned(dun, given);
  const due = Math.floor((unitsGiven * (100 - fee)) / 100);
  if (!(due > 0) || due > MAX_UNITS) return undefined;

  /** `amount` en chargées d'une réserve, au compte exact. */
  const pick = (amount: number, stock: Holdings) => {
    if (stock === 'infinite') return makeChange(amount, charged, stock);
    const change = changeFromReserve(charged, stock, amount);
    return change.amount(amount) === amount ? change.pick(amount) : undefined;
  };
  const sameFirst = () => {
    const same = new Map<string, number>();
    const stock = reserve === 'infinite' ? reserve : new Map(reserve);
    for (const [key, n] of given) {
      const coin = charged.find((c) => c.key === chargedKey(key));
      if (!coin) continue;
      const kept = Math.min(n, count(stock, coin.key));
      add(same, coin.key, kept);
      if (stock !== 'infinite') stock.set(coin.key, count(stock, coin.key) - kept);
    }
    const rest = pick(due - unitsOwned(charged, same), stock);
    for (const [key, n] of rest ?? []) add(same, key, n);
    return rest && same;
  };
  // Rendre la même sphère peut bloquer un compte que le stock entier sait faire.
  const received = (fee ? undefined : sameFirst()) ?? pick(due, reserve);
  if (!received) return undefined;
  return { received, units: { given: unitsGiven, received: due, fee: unitsGiven - due } };
}
