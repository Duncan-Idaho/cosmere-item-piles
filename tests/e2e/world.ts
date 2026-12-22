// Le monde joué, et les gestes communs aux essais.
import assert from 'node:assert/strict';
import { expect, type Page } from '@playwright/test';
import { PREFIX, type ActorSpec, type Coin } from './in-game';
import { attendreRepos, type SessionBanc } from './kit/foundry.mjs';
import { TEST_MODULE } from './universe';

/* eslint-disable @typescript-eslint/no-explicit-any -- globales de Foundry dans la page. */

export interface World {
  currency: string;
  gm: SessionBanc;
  player: SessionBanc;
  player2: SessionBanc;
  coins: Coin[];
  /** Les sphères dun, dans un monde qui en a. */
  dun: Coin[];
}

const pages = (world: World) => [world.gm.page, world.player.page, world.player2.page];

/**
 * Attend que toutes les monnaies soient utilisables : le module les complète après l'ouverture du monde.
 * Pas de `waitForFunction` ici : une fonction asynchrone y rend une promesse, prise aussitôt pour vraie.
 */
export const currenciesReady = (page: Page) =>
  expect
    .poll(
      () =>
        page.evaluate(async () => {
          const { game, fromUuid } = window as any;
          const currencies: any[] = game.itempiles?.API.CURRENCIES ?? [];
          const incomplete: string[] = currencies.length ? [] : ['aucune monnaie'];
          for (const { name, data } of currencies) {
            // Une sphère dun n'a pas de document : ses données sont écrites dans la monnaie.
            if (!data.item?.name && !(await fromUuid(data.uuid))) incomplete.push(name);
          }
          return incomplete;
        }),
      { message: 'monnaies complètes', timeout: 30_000 },
    )
    .toEqual([]);

/** Attend que chaque monnaie porte les données de son objet, dun comprises ; rend leur nombre de dun. */
export async function currenciesCarryData(page: Page): Promise<number> {
  const read = () =>
    page.evaluate(() => {
      const currencies: any[] = (window as any).game.itempiles.API.CURRENCIES;
      const bare = currencies.filter(({ data }) => !data.item?.name).map(({ name }) => name);
      return {
        bare: currencies.length ? bare : ['aucune monnaie'],
        dun: currencies.filter(({ data }) => data.item?.system?.price?.currency === 'dun').length,
      };
    });
  await expect
    .poll(async () => (await read()).bare, { message: 'monnaies avec données', timeout: 30_000 })
    .toEqual([]);
  return (await read()).dun;
}

/** Attend le repos de chaque page, puis à nouveau : ce que l'une déclenche chez l'autre est arrivé. */
export async function settle(world: World): Promise<void> {
  for (const page of [...pages(world), ...pages(world)]) {
    expect(await attendreRepos(page), 'page au repos').toBe(true);
  }
}

/** Attend qu'une condition lue dans le jeu devienne vraie (les échanges passent par le MJ). */
export const eventually = (check: () => Promise<void>) =>
  expect(check).toPass({ timeout: 10_000, intervals: [100, 200] });

/** Attend qu'un réglage du module soit arrivé partout, et que le module relise les siens. */
export async function settingApplied(world: World, key: string, value: unknown): Promise<void> {
  for (const page of pages(world)) {
    await page.waitForFunction(
      ([key, value]) =>
        (window as any).game.settings.get('cosmere-item-piles', key as string) === value,
      [key, value] as const,
    );
    await page.evaluate(
      (id) => (window as any).game.modules.get(id).api.passerCache(),
      TEST_MODULE,
    );
  }
}

/** Donne son personnage à un joueur ; la remise à zéro le lui retire. */
export const setCharacter = (world: World, user: string, actorId: string) =>
  world.gm.page.evaluate(
    ([user, actor]) =>
      (window as any).game.users.getName(user).update({ character: actor }) as Promise<unknown>,
    [user, actorId] as const,
  );

/** Double-clic sur un jeton, à la souris : la carte est centrée sur lui. `opened` : ce que le geste ouvre. */
export async function doubleClickToken(page: Page, tokenId: string, opened: string): Promise<void> {
  await page.waitForFunction((id) => {
    const { canvas } = window as any;
    return canvas.ready && !!canvas.tokens.get(id)?.visible;
  }, tokenId);
  // Le canevas, fraîchement centré, ne répond pas tout de suite à la souris : viser jusqu'à ce qu'il voie le jeton.
  await expect(async () => {
    const point = await page.evaluate(async (id) => {
      const { canvas } = window as any;
      await canvas.animatePan({ ...canvas.tokens.get(id).center, scale: 1, duration: 0 });
      return canvas.clientCoordinatesFromCanvas(canvas.tokens.get(id).center) as {
        x: number;
        y: number;
      };
    }, tokenId);
    await page.mouse.move(point.x - 150, point.y - 150);
    await page.mouse.move(point.x, point.y);
    await page.waitForFunction((id) => (window as any).canvas.tokens.hover?.id === id, tokenId, {
      timeout: 1_000,
    });
    await page.mouse.dblclick(point.x, point.y);
  }).toPass({ timeout: 15_000 });
  await page.locator(opened).waitFor();
}

export const create = (world: World, spec: ActorSpec) =>
  world.gm.page.evaluate((s) => (window as any).banc.create(s) as Promise<string>, spec);

export const wallet = (world: World, actorId: string) =>
  world.gm.page.evaluate(
    (id) =>
      (window as any).banc.wallet(id) as Promise<{
        total: number;
        counts: Record<string, number>;
      }>,
    actorId,
  );

export const quantityOf = (world: World, actorId: string, name: string) =>
  world.gm.page.evaluate(
    ([id, name]) =>
      (window as any).game.actors
        .get(id)
        .items.filter((item: any) => item.name === name)
        .reduce((sum: number, item: any) => sum + item.system.quantity, 0) as number,
    [actorId, `${PREFIX} ${name}`],
  );

/** La plus petite pièce valant au moins `value`. */
export function coinAtLeast(world: World, value: number): Coin {
  const found = [...world.coins].reverse().find((coin) => coin.value >= value);
  assert.ok(found, `aucune pièce de ${value}`);
  return found;
}

/** Pose le jeton d'un acteur sur la scène, à côté des précédents. */
export const place = (world: World, actorId: string, column: number) =>
  world.gm.page.evaluate(
    ([id, column]) => (window as any).banc.place(id, column) as Promise<string>,
    [actorId, column] as const,
  );

/** Ouvre un acteur depuis le répertoire, d'un clic. */
export async function openFromDirectory(page: Page, actorId: string): Promise<void> {
  // Déplier le répertoire : un second clic sur son onglet replierait la barre.
  await page.evaluate(() => {
    const { ui } = window as any;
    ui.sidebar.changeTab('actors', 'primary');
    ui.sidebar.expand();
  });
  await page.click(`#actors [data-entry-id="${actorId}"] .entry-name`);
}
