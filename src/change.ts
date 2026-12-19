// Le changeur de sphères : fonction pure, sans Foundry ni Item Piles.
//
// Le joueur choisit un objectif pour toute sa bourse : recharger ses dun, avoir le plus de sphères de
// la gemme de base, ou porter le moins de sphères possible. Le compte est toujours exact, commission
// mise à part : elle n'est retenue que sur les dun, quel que soit l'objectif. Les sphères du joueur
// servent aussi à rendre : ce que le marchand ne peut pas changer, le joueur le garde. Le résultat ne
// dit que ce qui change vraiment de mains.
import {
  fewestCoins,
  MAX_UNITS,
  pickCoins,
  stockOf,
  unitsOwned,
  type Holdings,
  type PaymentCoin,
} from './payment';

type Quantities = ReadonlyMap<string, number>;

/** `recharge` : les dun seules ; `gems` : le plus de gemme de base ; `compact` : le moins de sphères. */
export const GOALS = ['recharge', 'gems', 'compact'] as const;
export type Goal = (typeof GOALS)[number];

export interface ChangeInput {
  goal: Goal;
  /** Les sphères du joueur, sans les dun s'il ne veut pas les recharger. */
  purse: Quantities;
  charged: PaymentCoin[];
  dun: PaymentCoin[];
  /** L'identifiant de la même sphère, chargée. */
  chargedKey(dunKey: string): string | undefined;
  /** Le facteur de la gemme d'une sphère (1 : la gemme de base), s'il est connu. */
  gemRate(key: string): number | undefined;
  /** Les sphères du marchand. */
  reserve: Holdings;
  /** La commission du marchand sur les dun, en pour cent (entier de 0 à 100). */
  fee?: number;
}

export interface Change {
  /** Ce qui change vraiment de mains : une même sphère n'est jamais donnée et reçue. */
  given: Map<string, number>;
  received: Map<string, number>;
  /** Valeurs en plus petites pièces : `given` = `received` + `fee`. */
  units: { given: number; received: number; fee: number };
  /** Faux si le stock du marchand empêche de faire mieux. */
  complete: boolean;
}

const addAll = (to: Map<string, number>, from: Quantities) => {
  for (const [key, n] of from) if (n) to.set(key, (to.get(key) ?? 0) + n);
  return to;
};
const total = (coins: Quantities) => [...coins.values()].reduce((sum, n) => sum + n, 0);

/** Des pièces utilisables pour rendre : celles du joueur (`own`) avant celles du marchand. */
interface Tier {
  coins: PaymentCoin[];
  own: Quantities;
  stock: Holdings;
}
const NOTHING: Quantities = new Map();

const poolOf = ({ own, stock }: Tier): Holdings =>
  stock === 'infinite' ? stock : addAll(new Map(stock), own);

/** Des nombres de pièces par valeur, pris d'abord dans ce que le joueur a déjà. */
function pickOwnFirst(byValue: Map<number, number>, { coins, own, stock }: Tier) {
  const kept = pickCoins(byValue, coins, own);
  const left = new Map(byValue);
  for (const { key, units } of coins) {
    const n = kept.get(key);
    if (n) left.set(units, left.get(units)! - n);
  }
  return addAll(kept, pickCoins(left, coins, stock));
}

/**
 * `due` au compte exact : le plus possible dans le premier groupe de pièces, puis dans le suivant, et
 * le moins de pièces dans chacun. Renvoie aussi la part du premier groupe.
 */
function fillTiers(due: number, tiers: Tier[]): { coins: Map<string, number>; first: number } {
  const reach = tiers.map((tier) => fewestCoins(stockOf(tier.coins, poolOf(tier)), due, true));
  // Les montants que les groupes suivants, ensemble, savent compléter.
  const after = tiers.map((_, i) => {
    const stock = new Map<number, number>();
    for (const tier of tiers.slice(i + 1)) {
      for (const [units, n] of stockOf(tier.coins, poolOf(tier))) {
        stock.set(units, (stock.get(units) ?? 0) + n);
      }
    }
    return fewestCoins(stock, due).best;
  });
  const coins = new Map<string, number>();
  let left = due;
  let first = 0;
  tiers.forEach((tier, i) => {
    let amount = left;
    while (reach[i]!.best[amount] === Infinity || after[i]![left - amount] === Infinity) amount--;
    addAll(coins, pickOwnFirst(reach[i]!.rebuild(amount), tier));
    if (i === 0) first = amount;
    left -= amount;
  });
  return { coins, first };
}

/** Les sphères par gemme, de la moins chère à la plus chère ; les inconnues à la fin. */
function gemTiers(input: ChangeInput, own: Quantities): Tier[] {
  const { charged, gemRate, reserve } = input;
  const rateOf = ({ key }: PaymentCoin) => gemRate(key) ?? Infinity;
  const rates = [...new Set([1, ...charged.map(rateOf)])].sort((a, b) => a - b);
  return rates.map((rate) => ({
    coins: charged.filter((coin) => rateOf(coin) === rate),
    own,
    stock: reserve,
  }));
}

/** Les mêmes sphères que les dun données, puis les autres du marchand. */
function sameTiers(input: ChangeInput, dunGiven: Quantities): Tier[] {
  const { charged, chargedKey, reserve } = input;
  const same = new Map<string, number>();
  for (const [dunKey, n] of dunGiven) {
    const key = chargedKey(dunKey);
    if (!key) continue;
    same.set(key, reserve === 'infinite' ? n : Math.min(n, reserve.get(key) ?? 0));
  }
  const rest =
    reserve === 'infinite'
      ? reserve
      : new Map([...reserve].map(([key, n]) => [key, n - (same.get(key) ?? 0)]));
  return [
    { coins: charged, own: NOTHING, stock: same },
    { coins: charged, own: NOTHING, stock: rest },
  ];
}

/** Le plus grand échange possible vers un objectif ; `undefined` s'il ne changerait rien d'utile. */
export function changeSpheres(input: ChangeInput): Change | undefined {
  const { goal, purse, charged, dun, reserve, fee = 0 } = input;
  const part = (coins: PaymentCoin[]) =>
    new Map(coins.flatMap(({ key }) => (purse.get(key) ? [[key, purse.get(key)!] as const] : [])));
  const own = goal === 'recharge' ? new Map<string, number>() : part(charged);
  const ownDun = part(dun);
  const chargedUnits = unitsOwned(charged, own);
  const dunUnits = unitsOwned(dun, ownDun);
  const net = (units: number) => Math.floor((units * (100 - fee)) / 100);
  const limit = chargedUnits + net(dunUnits);
  if (limit <= 0 || chargedUnits + dunUnits > MAX_UNITS) return undefined;

  const all: Tier = { coins: charged, own, stock: reserve };
  const anything = fewestCoins(stockOf(charged, poolOf(all)), limit, true);
  const dunReach = fewestCoins(stockOf(dun, ownDun), dunUnits, true);

  // Le plus de dun possible, tant que le marchand peut faire le compte.
  const possible = (units: number) =>
    dunReach.best[units]! < Infinity &&
    (units === 0 ? chargedUnits > 0 : net(units) > 0) &&
    anything.best[chargedUnits + net(units)]! < Infinity;
  let dunTaken = dunUnits;
  while (dunTaken >= 0 && !possible(dunTaken)) dunTaken--;
  if (dunTaken < 0) return undefined;
  if (dunTaken < dunUnits) {
    // À contrepartie égale, l'arrondi de la commission ne prend pas une dun de trop.
    for (let less = dunTaken - 1; less > 0 && net(less) === net(dunTaken); less--) {
      if (possible(less)) dunTaken = less;
    }
  }
  const dunGiven = pickCoins(dunReach.rebuild(dunTaken), dun, ownDun);
  const due = chargedUnits + net(dunTaken);

  let received: Map<string, number>;
  let complete = dunTaken === dunUnits;
  if (goal === 'compact') {
    received = pickOwnFirst(anything.rebuild(due), all);
    if (!dunTaken && total(received) >= total(own)) return undefined;
    const ideal = fewestCoins(stockOf(charged, 'infinite'), due).best[due]!;
    complete &&= total(received) === ideal;
  } else if (goal === 'recharge') {
    const filled = fillTiers(due, sameTiers(input, dunGiven));
    received = filled.coins;
    complete &&= fee > 0 || filled.first === due;
  } else {
    const tiers = gemTiers(input, own);
    const filled = fillTiers(due, tiers);
    received = filled.coins;
    const richer = tiers.some(
      ({ coins }) => unitsOwned(coins, received) !== unitsOwned(coins, own),
    );
    if (!dunTaken && !richer && total(received) >= total(own)) return undefined;
    complete &&= filled.first === due;
  }

  const given = addAll(new Map(own), dunGiven);
  for (const [key, n] of [...received]) {
    const both = Math.min(n, given.get(key) ?? 0);
    if (!both) continue;
    for (const coins of [given, received]) {
      if (coins.get(key) === both) coins.delete(key);
      else coins.set(key, coins.get(key)! - both);
    }
  }
  if (!received.size) return undefined;
  const receivedUnits = unitsOwned(charged, received);
  const taken = dunTaken - net(dunTaken);
  return {
    given,
    received,
    units: { given: receivedUnits + taken, received: receivedUnits, fee: taken },
    complete,
  };
}
