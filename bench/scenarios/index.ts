import type { World } from '../world.ts';
import { amountScenarios } from './amounts.ts';
import { dunScenarios } from './dun.ts';
import { pileScenarios } from './piles.ts';
import { playerScenarios } from './players.ts';
import { merchantScenarios } from './merchant.ts';

export interface Scenario {
  name: string;
  /** Défaut connu et suivi : l'échec est attendu tant que cette issue n'est pas livrée. */
  knownIssue?: string;
  /** Les mondes où le scénario a un sens ; absent : tous. */
  when?(world: World): boolean;
  run(world: World): Promise<void>;
}

export const scenarios: Scenario[] = [
  ...merchantScenarios,
  ...dunScenarios,
  ...amountScenarios,
  ...pileScenarios,
  ...playerScenarios,
];
