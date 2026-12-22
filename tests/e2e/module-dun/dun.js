// Déclare la monnaie `dun`, comme le Handbook, sans son contenu.
/* global Hooks, CONFIG, cosmereRPG, foundry */
Hooks.once('init', () => {
  const { denominations } = CONFIG.COSMERE.currencies.spheres;
  cosmereRPG.api.registerCurrency({
    source: 'cosmere-item-piles-banc-dun',
    id: 'dun',
    label: 'Dun',
    denominations: foundry.utils.deepClone(denominations),
  });
});
