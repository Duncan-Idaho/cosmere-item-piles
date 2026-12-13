// Intégration du système Cosmere RPG 3.x à Item Piles, par son API publique
// (`game.itempiles.API.addSystemIntegration`, `src/API/api.js` au tag 3.3.4).
import { MODULE_ID } from './constants';

/** À augmenter à chaque changement de la configuration : Item Piles réapplique alors ses défauts. */
export const INTEGRATION_VERSION = '1.0.0';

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

export function buildIntegration(dataModels: DataModels = {}) {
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
    ITEM_SIMILARITIES: ['name', 'type'],
    UNSTACKABLE_ITEM_TYPES: ['weapon', 'armor'],
    CURRENCIES: [],
  };
}

interface ItemPilesGame {
  itempiles: { API: { addSystemIntegration(data: object): unknown } };
}

export function registerItemPilesIntegration(): void {
  const { API } = (game as unknown as ItemPilesGame).itempiles;
  API.addSystemIntegration(buildIntegration(CONFIG.Item.dataModels as DataModels));
}
