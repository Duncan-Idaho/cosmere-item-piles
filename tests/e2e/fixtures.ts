// Fixtures du banc, sur celles du kit : le MJ et deux joueurs, connectés une fois par worker, avec le canevas ; le monde
// est remis à zéro après chaque essai.
import { expect } from '@playwright/test';
import { install, PREFIX, type Coin } from './in-game';
import { creerFixtures, type SessionBanc } from './kit/fixtures.mjs';
import { fermerFenetres } from './kit/foundry.mjs';
import { CURRENCY, MODULE_ID, PLAYER, PLAYER2, TEST_MODULE } from './universe';
import type { World } from './world';

/* eslint-disable @typescript-eslint/no-explicit-any -- globales de Foundry dans la page. */

/** Pose les outils du banc dans la page, et suit ce que le kit ne compte pas comme une erreur. */
async function open(session: SessionBanc): Promise<SessionBanc> {
  const { page, erreurs } = session;
  page.on('crash', () => erreurs.push('page plantée'));
  page.on('console', (message) => {
    const text = message.text();
    if (message.type() !== 'error' && text.startsWith(MODULE_ID)) erreurs.push(text);
  });
  await page.waitForFunction('game.itempiles?.API.CURRENCIES.length > 0');
  await page.evaluate(install, { prefix: PREFIX });
  // Foundry ouvre la configuration du joueur à qui arrive sans personnage : elle masque la carte.
  await fermerFenetres(page);
  return session;
}

export const test = creerFixtures({
  joueur: PLAYER,
  canvas: true,
  moduleEssai: TEST_MODULE,
  toutSupprimer: ['combats', 'messages'],
}).extend<{ consoleCheck: void }, { world: World }>({
  world: [
    async ({ mj, joueur, ouvrirSession }, use) => {
      const gm = await open(mj);
      const player = await open(joueur);
      const player2 = await open(await ouvrirSession(PLAYER2));
      await gm.page.evaluate(() => {
        const { game } = window as any;
        if (game.paused) game.togglePause(false, { broadcast: true });
      });
      for (const { page } of [gm, player, player2]) await page.waitForFunction('!game.paused');
      const all = await gm.page.evaluate(() => (window as any).banc.coinList() as Promise<Coin[]>);
      await use({
        currency: CURRENCY,
        gm,
        player,
        player2,
        coins: all.filter(({ state }) => state !== 'dun'),
        dun: all.filter(({ state }) => state === 'dun'),
      });
    },
    { scope: 'worker' },
  ],

  // Aucune erreur dans la console d'aucune session pendant l'essai.
  consoleCheck: [
    async ({ world }, use) => {
      const sessions = [world.gm, world.player, world.player2];
      const before = sessions.map(({ erreurs }) => erreurs.length);
      await use();
      const errors = sessions.flatMap(({ utilisateur, erreurs }, index) =>
        erreurs.slice(before[index]).map((error) => `${utilisateur} : ${error}`),
      );
      expect(errors, 'erreurs dans la console').toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };
