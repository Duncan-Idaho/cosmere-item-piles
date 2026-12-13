import { registerItemPilesIntegration } from './item-piles';

// `item-piles-ready` : hook d'Item Piles, inconnu des types de Foundry.
(Hooks.once as (hook: string, callback: () => void) => void).call(
  Hooks,
  'item-piles-ready',
  registerItemPilesIntegration,
);
