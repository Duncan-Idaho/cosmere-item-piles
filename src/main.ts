import { MODULE_ID } from './constants';

// Ossature : l'intégration Cosmere est passée à Item Piles au hook `item-piles-ready` (premier jalon).
Hooks.once('init', () => {
  console.log(`${MODULE_ID} | init`);
});
