// Types du kit de banc (version : fichier VERSION) pour un module en TypeScript : commande de recette, recette.mjs.
import type { Page } from '@playwright/test';
import type { OptionsMiseEnPlace } from './mise-en-place.mjs';

/** Ce que l'humain lit avant et pendant qu'il vérifie. Du texte seulement ; les liens sont en https. */
export interface Fiche {
  titre: string;
  /** Lien de l'issue : avec le module, il désigne le travail vérifié. */
  issue: string;
  pr?: string;
  version?: string;
  /** Ce qui a changé. */
  changements?: string;
  /** Ce qui est déjà en place dans le monde. */
  enPlace?: string;
  /** Par défaut : le MJ et les joueurs de la mise en place. */
  comptes?: { nom: string; role: 'mj' | 'joueur' }[];
  /** Un geste, puis ce que l'humain doit voir. */
  points: { geste: string; attendu: string }[];
}

export interface Recette {
  id: string;
  module: string;
  /** Version du système demandée ; absente : celle du service. */
  systeme?: string;
  etat: string;
  fiche: Fiche;
  notes: {
    /** `texte` : ce que l'humain a vu sur un problème, une remarque sinon. */
    points: { etat: 'ok' | 'probleme' | null; texte: string | null; precision: string | null; aPreciser: boolean }[];
    remarque: string | null;
  };
  verdict: { resultat: 'bon' | 'arevoir'; quand: string; lu: string | null } | null;
}

export interface OptionsRecette
  extends Pick<OptionsMiseEnPlace, 'module' | 'liens' | 'modules' | 'modulesFacultatifs' | 'generation' | 'systeme' | 'mj' | 'joueurs' | 'env'> {
  /** Prépare le monde (session MJ), une fois par recette. */
  preparer?: (page: Page, contexte: { url: string; fiche: Fiche }) => unknown;
  /** Arguments de la commande (ceux du processus par défaut). */
  args?: string[];
  /** Remplace la sortie ; le code de sortie du processus n'est alors pas posé. */
  journal?: (ligne: string) => void;
  journalErreur?: (ligne: string) => void;
}

/** Demande (ou retrouve) une recette et attend son verdict. `code` : 0 verdict reçu, 2 pas de verdict, 1 erreur. */
export function recette(
  fiche: Fiche | string | URL | undefined,
  options: OptionsRecette,
): Promise<{ code: number; recette: Recette | null; erreur?: unknown }>;

/** Le verdict, prêt à recopier mot pour mot dans l'issue. */
export function compteRendu(recette: Recette): string;
