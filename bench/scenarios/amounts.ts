// Les montants écrits en texte (API d'Item Piles, côté MJ) : Item Piles doit relire le texte qu'il
// écrit lui-même avec les monnaies du module, quel que soit le format de leurs abréviations.
import assert from 'node:assert/strict';
import { coinAtLeast, create, eventually, wallet, type World } from '../world.ts';
import type { Scenario } from './index.ts';

/* eslint-disable @typescript-eslint/no-explicit-any -- globales de Foundry dans la page. */

/** Le texte qu'Item Piles écrit pour `quantity` pièces d'une monnaie. */
const written = (world: World, value: number, quantity: number) =>
  world.gm.page.evaluate(
    ([abbreviation, cost]) =>
      (window as any).game.itempiles.API.getStringFromCurrencies([
        { cost, abbreviation },
      ]) as string,
    [coinAtLeast(world, value).abbreviation, quantity] as const,
  );

/** Appelle une méthode de l'API d'Item Piles avec des acteurs désignés par leur identifiant. */
const call = (world: World, method: string, actors: string[], text: string) =>
  world.gm.page.evaluate(
    async ([method, actors, text]) => {
      const { game } = window as any;
      await game.itempiles.API[method](...actors.map((id) => game.actors.get(id)), text);
    },
    [method, actors, text] as const,
  );

/** Deux pièces différentes, l'une valant plus que l'autre, pour la monnaie du monde. */
const two = (world: World) => {
  const [big, small] = world.currency === 'spheres' ? [50, 1] : [5, 1];
  return { big: coinAtLeast(world, big).value, small: coinAtLeast(world, small).value };
};

const total = async (world: World, actor: string) => (await wallet(world, actor)).total;

export const amountScenarios: Scenario[] = [
  {
    name: 'montants en texte : ajouter, retirer, transférer',
    knownIssue: '#26',
    async run(world) {
      const { big, small } = two(world);
      const from = await create(world, { name: 'source' });
      const to = await create(world, { name: 'cible' });
      const sum = `${await written(world, big, 3)} ${await written(world, small, 2)}`;

      await call(world, 'addCurrencies', [from], sum);
      await eventually(async () => assert.equal(await total(world, from), 3 * big + 2 * small));

      await call(world, 'removeCurrencies', [from], await written(world, big, 1));
      await eventually(async () => assert.equal(await total(world, from), 2 * big + 2 * small));

      await call(world, 'transferCurrencies', [from, to], await written(world, big, 1));
      await eventually(async () => {
        assert.equal(await total(world, from), big + 2 * small);
        assert.equal(await total(world, to), big);
      });
    },
  },
  {
    name: 'montants en texte : table aléatoire tirée vers un acteur',
    knownIssue: '#26',
    async run(world) {
      const { big } = two(world);
      const actor = await create(world, { name: 'butin' });
      const text = await written(world, big, 2);
      await world.gm.page.evaluate(
        async ([id, text]) => {
          const { game, RollTable } = window as any;
          const table = await RollTable.create({
            name: 'Banc auto table',
            formula: '1d1',
            results: [{ type: 'text', name: text, description: text, range: [1, 1] }],
          });
          await game.itempiles.API.rollItemTable(table, { targetActor: game.actors.get(id) });
        },
        [actor, text] as const,
      );
      await eventually(async () => assert.equal(await total(world, actor), 2 * big));
    },
  },
];
