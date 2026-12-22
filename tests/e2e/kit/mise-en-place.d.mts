// Types du kit de banc (version : fichier VERSION) pour un module en TypeScript : global-setup de mise-en-place.mjs.
import type { Page } from '@playwright/test';

export interface OptionsMiseEnPlace {
  /** Identifiant du module essayé (premier activé). */
  module: string;
  /** Dossiers liés dans l'instance (module construit, module d'essai), relatifs au dossier courant. */
  liens?: string[];
  /** Autres modules à activer (module d'essai, dépendances). */
  modules?: string[];
  /**
   * Modules à activer s'ils le peuvent : inactifs ou absents, ils sont annoncés dans la sortie et le banc continue (un
   * essai qui en dépend appelle `exigerModule`).
   */
  modulesFacultatifs?: string[];
  /** Génération de Foundry (13 par défaut). */
  generation?: string | number;
  /** Version du système Cosmere (« 3.2.0 ») ; sinon FOUNDRY_BANCS_SYSTEME, sinon celle du service. */
  systeme?: string;
  /** Utilisateur MJ du monde. */
  mj?: string;
  /** Joueurs à créer s'ils n'existent pas. */
  joueurs?: string[];
  /** Prépare le monde (session MJ), une fois par banc. */
  preparer?: (page: Page, contexte: { url: string }) => unknown;
  journal?: (ligne: string) => void;
  /** Environnement où sont posés le bail et l'adresse de l'instance (process.env par défaut). */
  env?: Record<string, string | undefined>;
}

/** Rend le global-setup de Playwright, qui rend lui-même le teardown (libère le banc). */
export function miseEnPlace(options: OptionsMiseEnPlace): () => Promise<() => Promise<void>>;

/** Prépare le monde d'une instance prête (modules, joueurs, `preparer`), pour un banc ou une recette. */
export function preparerMonde(url: string, options: Pick<OptionsMiseEnPlace, 'module' | 'modules' | 'modulesFacultatifs' | 'mj' | 'joueurs' | 'journal'> & {
  preparer?: (page: Page, contexte: any) => unknown;
  contexte?: Record<string, unknown>;
}): Promise<void>;
