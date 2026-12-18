// Intégration du système Cosmere RPG 3.x à Item Piles, par son API publique
// (`game.itempiles.API.addSystemIntegration`, `src/API/api.js` au tag 3.3.4).
import { MODULE_ID } from './constants';
import {
  buildCurrencies,
  makeCostTransformer,
  primaryBaseValue,
  smallestCoinValue,
} from './currencies';
import {
  itemSimilarities,
  loadIndex,
  readCurrencyContext,
  syncCurrencies,
  type CurrencyContext,
} from './currency-context';
import { registerSheetOverrides, type ItemPilesSheetApi } from './sheets';

/** À augmenter à chaque changement de la configuration : Item Piles réapplique alors ses défauts. */
export const INTEGRATION_VERSION = '1.3.0';

const NO_CURRENCY: CurrencyContext = { registry: {}, index: [], currencyId: undefined };

// Repli si la détection des types échoue : les types du système 3.1.2 (`ItemType`), physiques ou non.
const FALLBACK_PHYSICAL_TYPES = ['weapon', 'armor', 'equipment', 'loot'];
const FALLBACK_OTHER_TYPES = [
  'ancestry',
  'culture',
  'path',
  'talent',
  'trait',
  'action',
  'injury',
  'connection',
  'goal',
  'power',
  'effects_container',
  'talent_tree',
];

type DataModels = Record<string, unknown>;

/** Le mixin physique du système ne laisse pas de marque : on reconnaît les champs qu'il ajoute. */
function isPhysical(model: unknown): boolean {
  try {
    const fields = (model as { schema?: { fields?: object } }).schema?.fields;
    return !!fields && 'quantity' in fields && 'price' in fields;
  } catch {
    return false;
  }
}

/** Les types d'objets qu'Item Piles doit ignorer : tous ceux qui ne sont pas physiques. */
function excludedTypes(dataModels: DataModels): string[] {
  const types = Object.keys(dataModels);
  const physical = types.filter((type) => isPhysical(dataModels[type]));
  if (physical.length) return types.filter((type) => !physical.includes(type));

  console.warn(
    `${MODULE_ID} | aucun type d'objet physique détecté, repli sur : ${FALLBACK_PHYSICAL_TYPES.join(', ')}`,
  );
  return [...new Set([...FALLBACK_OTHER_TYPES, ...types])].filter(
    (type) => !FALLBACK_PHYSICAL_TYPES.includes(type),
  );
}

/**
 * La configuration d'Item Piles. `getCurrencies` est relu à chaque prix calculé, pour suivre un
 * changement du réglage de la monnaie sans recharger.
 */
export function buildIntegration(
  dataModels: DataModels = {},
  getCurrencies: () => CurrencyContext = () => NO_CURRENCY,
) {
  const { registry, index, currencyId, localize } = getCurrencies();
  return {
    VERSION: INTEGRATION_VERSION,
    ACTOR_CLASS_TYPE: 'adversary',
    ITEM_CLASS_LOOT_TYPE: 'loot',
    ITEM_CLASS_WEAPON_TYPE: 'weapon',
    ITEM_CLASS_EQUIPMENT_TYPE: 'equipment',
    ITEM_QUANTITY_ATTRIBUTE: 'system.quantity',
    ITEM_PRICE_ATTRIBUTE: 'system.price.value',
    // Liste d'exclusion : un objet dont le type y figure n'entre pas dans les tas.
    ITEM_FILTERS: [{ path: 'type', filters: excludedTypes(dataModels).join(',') }],
    ITEM_SIMILARITIES: itemSimilarities(registry),
    UNSTACKABLE_ITEM_TYPES: ['weapon', 'armor'],
    // Prix en monnaie principale d'Item Piles, calculé depuis `price.value` et ses dénominations.
    ITEM_COST_TRANSFORMER: makeCostTransformer(
      () => getCurrencies().registry,
      () => {
        const context = getCurrencies();
        return primaryBaseValue(context.currencyId, context.registry, context.index);
      },
      () => {
        const context = getCurrencies();
        return smallestCoinValue(context.currencyId, context.registry, context.index);
      },
    ),
    CURRENCIES: buildCurrencies(currencyId, registry, index, localize),
    SECONDARY_CURRENCIES: [],
    // Appelé par Item Piles une fois prêt : ouvre son interface à la place des feuilles AppV2 de tas.
    SHEET_OVERRIDES: overrideSheets,
  };
}

interface ItemPilesGame {
  itempiles: { API: ItemPilesSheetApi & { addSystemIntegration(data: object): unknown } };
}

function overrideSheets(): void {
  registerSheetOverrides(
    (globalThis as unknown as { libWrapper: Parameters<typeof registerSheetOverrides>[0] })
      .libWrapper,
    CONFIG.Actor.sheetClasses as unknown as Parameters<typeof registerSheetOverrides>[1],
    () => (game as unknown as ItemPilesGame).itempiles.API,
  );
}

// Item Piles exige l'enregistrement pendant `item-piles-ready` : il se fait avec l'index tel qu'il
// est, et se refait une fois le compendium indexé s'il n'avait encore donné aucune monnaie.
let registeredWithoutCurrencies = false;

export function registerItemPilesIntegration(): void {
  const { API } = (game as unknown as ItemPilesGame).itempiles;
  const integration = buildIntegration(CONFIG.Item.dataModels as DataModels, readCurrencyContext);
  registeredWithoutCurrencies = !integration.CURRENCIES.length;
  API.addSystemIntegration(integration);
}

export async function completeItemPilesIntegration(): Promise<void> {
  await loadIndex();
  if (registeredWithoutCurrencies) registerItemPilesIntegration();
  await syncCurrencies();
}
