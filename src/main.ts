import { addIndexFields, loadIndex, registerCurrencySetting } from './currency-context';
import { completeItemPilesIntegration, registerItemPilesIntegration } from './item-piles';

Hooks.once('init', addIndexFields);
Hooks.once('setup', () => {
  registerCurrencySetting();
  void loadIndex();
});

// `item-piles-ready` : hook d'Item Piles, inconnu des types de Foundry.
(Hooks.once as (hook: string, callback: () => void) => void).call(Hooks, 'item-piles-ready', () => {
  registerItemPilesIntegration();
  void completeItemPilesIntegration();
});
