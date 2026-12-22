// Types du kit de banc (version : fichier VERSION) pour un module en TypeScript : fixtures.mjs sans retypage.
//   import { creerFixtures } from './kit/fixtures.mjs';
//   export const test = creerFixtures({ moduleEssai: 'mon-module-essais' });   // typé par ce fichier
import type {
  PlaywrightTestArgs, PlaywrightTestOptions, PlaywrightWorkerArgs, PlaywrightWorkerOptions, TestType,
} from '@playwright/test';
import type { SessionBanc } from './foundry.mjs';

export type { SessionBanc };

export interface FixturesEssai {
  /** Marque propre à l'essai, à poser sur chaque document créé (voir `marquer`). */
  marque: string;
  reglages: { poser(cle: string, valeur: unknown): Promise<void> };
  remiseAZero: void;
}

export interface FixturesWorker {
  mj: SessionBanc;
  joueur: SessionBanc;
  /**
   * Ouvre une session de plus (un utilisateur créé par la mise en place), ou rend celle déjà ouverte pour lui : gardée
   * jusqu'à la fin du worker et remise à zéro après chaque essai. `canvas` : celui des fixtures par défaut.
   */
  ouvrirSession: (utilisateur: string, options?: { canvas?: boolean }) => Promise<SessionBanc>;
}

export interface OptionsFixtures {
  mj?: string;
  joueur?: string;
  canvas?: boolean;
  moduleEssai?: string | null;
  toutSupprimer?: string[];
}

/** Les fixtures de Playwright (`browser`, `page`, `baseURL`…) et celles du kit. */
export function creerFixtures(options?: OptionsFixtures): TestType<
  PlaywrightTestArgs & PlaywrightTestOptions & FixturesEssai,
  PlaywrightWorkerArgs & PlaywrightWorkerOptions & FixturesWorker
>;
