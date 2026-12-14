import type { World } from '../world.ts';
import { amountScenarios } from './amounts.ts';
import { pileScenarios } from './piles.ts';
import { playerScenarios } from './players.ts';
import { merchantScenarios } from './merchant.ts';

export interface Scenario {
  name: string;
  /** Défaut connu et suivi : l'échec est attendu tant que cette issue n'est pas livrée. */
  knownIssue?: string;
  run(world: World): Promise<void>;
}

export const scenarios: Scenario[] = [
  ...merchantScenarios,
  ...amountScenarios,
  ...pileScenarios,
  ...playerScenarios,
];
