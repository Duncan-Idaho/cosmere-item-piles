// La mise en place d'un monde pour les scénarios : modules actifs, joueurs, monnaie, données propres
// au banc, et les gestes communs.
import assert from 'node:assert/strict';
import type { Browser, Page } from 'playwright-core';
import { connect, DUN_MODULE, ready, type Session } from './foundry.ts';
import { install, PREFIX, type ActorSpec, type Coin } from './in-game.ts';

/* eslint-disable @typescript-eslint/no-explicit-any -- globales de Foundry dans la page. */

export const GM = process.env.BENCH_GM || 'Gamemaster';
export const PLAYER = process.env.BENCH_PLAYER || 'Joueur';
export const PLAYER2 = `${PREFIX} joueur 2`;
const MODULES = ['socketlib', 'lib-wrapper', 'item-piles', 'cosmere-item-piles'];
/** La monnaie des sphères dun, que le Handbook déclare en vrai : en Stormlight seulement. */
const modulesOf = (currency: string) => [
  ...MODULES,
  ...(currency === 'spheres' ? [DUN_MODULE] : []),
];

export interface World {
  id: string;
  currency: string;
  gm: Session;
  player: Session;
  player2: Session;
  coins: Coin[];
  /** Les sphères dun, dans un monde qui en a. */
  dun: Coin[];
}

const tools = (page: Page) => page.evaluate(install, { prefix: PREFIX });

/** Prépare le monde côté MJ puis connecte les deux joueurs. */
export async function openWorld(browser: Browser, id: string, currency: string): Promise<World> {
  const gm = await connect(browser, GM);
  const reload = async () => {
    await gm.page.reload();
    await ready(gm.page);
  };
  const changed = await gm.page.evaluate(async (modules) => {
    const { game } = window as any;
    const configuration = game.settings.get('core', 'moduleConfiguration');
    if (modules.every((id) => configuration[id])) return false;
    await game.settings.set('core', 'moduleConfiguration', {
      ...configuration,
      ...Object.fromEntries(modules.map((id) => [id, true])),
    });
    return true;
  }, modulesOf(currency));
  if (changed) await reload();

  // Des réglages connus : monnaie du monde, option désactivée, monnaies d'Item Piles recalculées.
  await gm.page.evaluate(
    async ({ currency, players }) => {
      const { game, User } = window as any;
      for (const name of players) {
        if (!game.users.getName(name)) await User.create({ name, role: 1 });
      }
      await game.settings.set('cosmere-item-piles', 'currency', currency);
      await game.settings.set('cosmere-item-piles', 'limitedChange', false);
      await game.settings.set('item-piles', 'currencies', []);
    },
    { currency, players: [PLAYER, PLAYER2] },
  );
  await reload();
  await gm.page.waitForFunction('game.itempiles?.API.CURRENCIES.length > 0');
  await tools(gm.page);
  await gm.page.evaluate(async () => {
    const { game, banc } = window as any;
    await banc.clean();
    await banc.stage();
    if (game.paused) game.togglePause(false, { broadcast: true });
  });

  const player = await connect(browser, PLAYER);
  const player2 = await connect(browser, PLAYER2);
  for (const session of [player, player2]) await tools(session.page);
  const all = await gm.page.evaluate(() => (window as any).banc.coinList() as Promise<Coin[]>);
  const coins = all.filter(({ state }) => state !== 'dun');
  const dun = all.filter(({ state }) => state === 'dun');
  return { id, currency, gm, player, player2, coins, dun };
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

/** La plus petite pièce valant au moins `value`, et la plus petite valant moins. */
export function coinAtLeast(world: World, value: number): Coin {
  const found = [...world.coins].reverse().find((coin) => coin.value >= value);
  assert.ok(found, `aucune pièce de ${value}`);
  return found;
}

/** Attend qu'une condition lue dans le jeu devienne vraie (les échanges passent par le MJ). */
export async function eventually(check: () => Promise<void>, timeout = 10_000): Promise<void> {
  const deadline = Date.now() + timeout;
  for (;;) {
    try {
      return await check();
    } catch (error) {
      if (Date.now() > deadline) throw error;
      await new Promise((done) => setTimeout(done, 200));
    }
  }
}

export const clearTokens = (world: World) =>
  world.gm.page.evaluate(() => (window as any).banc.clearTokens() as Promise<void>);

/** Pose le jeton d'un acteur sur la scène, à côté des précédents. */
export const place = (world: World, actorId: string, column: number) =>
  world.gm.page.evaluate(
    ([id, column]) => (window as any).banc.place(id, column) as Promise<string>,
    [actorId, column] as const,
  );

/** Double-clic sur un jeton, à la souris : la carte est centrée sur lui. */
export async function doubleClickToken(page: Page, tokenId: string): Promise<void> {
  // Foundry ouvre la configuration du joueur à qui arrive sans personnage : elle masque la carte.
  await page.evaluate(() => (window as any).banc.closeAll());
  await page.waitForFunction((id) => {
    const { canvas } = window as any;
    return canvas.ready && !!canvas.tokens.get(id)?.visible;
  }, tokenId);
  const point = await page.evaluate(async (id) => {
    const { canvas } = window as any;
    const token = canvas.tokens.get(id);
    await canvas.animatePan({ ...token.center, scale: 1, duration: 0 });
    return canvas.clientCoordinatesFromCanvas(token.center) as { x: number; y: number };
  }, tokenId);
  // Le temps que le canevas, fraîchement centré, réponde à la souris.
  await page.waitForTimeout(800);
  await page.mouse.move(point.x, point.y);
  await page.mouse.dblclick(point.x, point.y);
}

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

export async function closeAll(world: World): Promise<void> {
  for (const session of [world.gm, world.player, world.player2]) {
    await session.page.evaluate(() => (window as any).banc.closeAll());
  }
}
