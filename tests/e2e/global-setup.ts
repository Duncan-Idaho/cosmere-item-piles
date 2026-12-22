// Réserve un banc au service, avec le module construit et ceux du banc, et prépare le monde une fois ; la fonction
// rendue libère le banc, même en échec.
import type { Page } from '@playwright/test';
import { PREFIX } from './in-game';
import { attendrePret, attendreRepos } from './kit/foundry.mjs';
import { miseEnPlace } from './kit/mise-en-place.mjs';
import { fetchItemPilesModule, ITEM_PILES_VERSION } from './packages';
import {
  CURRENCY,
  DUN_MODULE,
  MISTBORN,
  MODULE_ID,
  PLAYER,
  PLAYER2,
  TEST_MODULE,
} from './universe';
import { currenciesCarryData, currenciesReady } from './world';

/* eslint-disable @typescript-eslint/no-explicit-any -- globales de Foundry dans la page. */

const benchModules = [TEST_MODULE, ...(MISTBORN ? [] : [DUN_MODULE])];
const modules = ['socketlib', 'lib-wrapper', 'item-piles', ...benchModules];

async function atRest(page: Page): Promise<void> {
  if (!(await attendreRepos(page))) throw new Error('page pas au repos pendant la préparation');
}

async function prepare(page: Page): Promise<void> {
  // Rien d'autre d'actif (un Handbook déclarerait sa propre monnaie dun), et la version visée d'Item Piles.
  const active = await page.evaluate(() =>
    [...(window as any).game.modules.values()]
      .filter((m: any) => m.active)
      .map((m: any) => ({ id: m.id as string, version: m.version as string })),
  );
  const others = active.filter(({ id }) => id !== MODULE_ID && !modules.includes(id));
  if (others.length) throw new Error(`modules actifs inattendus : ${others.map((m) => m.id)}`);
  const version = active.find(({ id }) => id === 'item-piles')?.version;
  if (version !== ITEM_PILES_VERSION) {
    throw new Error(`Item Piles ${version} actif, ${ITEM_PILES_VERSION} attendu`);
  }

  // Dans un monde neuf, Item Piles applique les défauts de l'intégration peu après l'ouverture, par-dessus les monnaies que
  // le module vient de compléter. Première ouverture : toutes les monnaies gardent leurs données, sans rechargement (#39).
  await page.waitForFunction("game.settings.get('item-piles', 'systemVersion') !== '0.0.0'");
  await atRest(page);
  const dun = await currenciesCarryData(page);
  if (!MISTBORN && !dun) throw new Error('aucune monnaie dun à la première ouverture');

  // Des réglages connus : monnaie du monde, option désactivée, monnaies d'Item Piles recalculées au rechargement.
  await page.evaluate(async (currency) => {
    const { game } = window as any;
    await game.settings.set('cosmere-item-piles', 'currency', currency);
    await game.settings.set('cosmere-item-piles', 'limitedChange', false);
    await game.settings.set('item-piles', 'currencies', []);
  }, CURRENCY);
  await page.reload();
  await attendrePret(page);
  await currenciesReady(page);
  // Leur enregistrement par le module est fini avant que cette session ne se ferme.
  await atRest(page);

  // Une scène vide, à soi : les essais y posent leurs jetons.
  await page.evaluate(async (name) => {
    const scene = await (window as any).Scene.create({
      name,
      width: 2000,
      height: 1200,
      padding: 0,
      grid: { size: 100 },
      tokenVision: false,
    });
    await scene.activate();
  }, `${PREFIX} scène`);
}

export default async function globalSetup() {
  // Avant la réservation : une place ne s'occupe pas à télécharger.
  const itemPiles = await fetchItemPilesModule();
  return miseEnPlace({
    module: MODULE_ID,
    liens: [
      'dist',
      itemPiles,
      'tests/e2e/module-essai',
      ...(MISTBORN ? [] : ['tests/e2e/module-dun']),
    ],
    modules,
    joueurs: [PLAYER, PLAYER2],
    preparer: prepare,
  })();
}
