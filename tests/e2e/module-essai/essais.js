// Module d'essai du banc : attente de repos (copie du kit) et remise à zéro de ce que le kit ne connaît pas.
/* global Hooks, canvas, game, localStorage */
import { suivreHooks } from './repos.mjs';

// Avant tout `Hooks.on` de ce module.
suivreHooks();

// Le module essayé garde ses réglages une seconde, mesurée par `Date.now()` : on avance l'horloge de la page au lieu
// d'attendre.
const now = Date.now.bind(Date);
let ahead = 0;
Date.now = () => now() + ahead;
const passerCache = () => {
  ahead += 1100;
};

// La vue à l'ouverture de la scène (position et zoom), rendue après chaque essai.
let vue = null;
Hooks.on('canvasReady', () => {
  const { x, y } = canvas.stage.pivot;
  vue = { x, y, scale: canvas.stage.scale.x };
});

async function remiseAZero() {
  passerCache();
  if (canvas.ready) {
    canvas.tokens.releaseAll();
    if (vue) canvas.pan(vue);
  }
  // Le dernier receveur choisi dans la fenêtre de don d'Item Piles.
  localStorage.removeItem('item-piles-give-item');
  if (!game.user.isGM) return;
  // La scène du banc est créée sans vision des jetons (global-setup.ts).
  if (game.scenes.active?.tokenVision) await game.scenes.active.update({ tokenVision: false });
  for (const user of game.users) if (user.character) await user.update({ character: null });
}

Hooks.once('init', () => {
  game.modules.get('cosmere-item-piles-essais').api = { passerCache, remiseAZero };
});
