// Types du kit de banc (version : fichier VERSION) pour un module en TypeScript : gestes de foundry.mjs.
import type { Browser, BrowserContext, Page } from '@playwright/test';

export interface SessionBanc {
  context: BrowserContext;
  page: Page;
  utilisateur: string;
  /** Erreurs de la console et de la page, avec leur source ; s'accumulent pendant toute la session. */
  erreurs: string[];
}

export interface OptionsRemise {
  /** Module d'essai dont `api.remiseAZero()` est appelée. */
  moduleEssai?: string | null;
  /** Collections de `game` vidées entièrement (par défaut les combats). */
  toutSupprimer?: string[];
}

/** Documents supprimés, par collection. */
export type BilanRemise = Record<string, number>;

export const VUE: { width: number; height: number };
export const PORTEE_MARQUE: string;
export const CLE_MARQUE: string;

export function marquer<T extends object>(donnees: T, marque: string): T & { flags: Record<string, any> };
export function attendrePret(page: Page, delaiMs?: number): Promise<void>;
export function connecter(navigateur: Browser, url: string, utilisateur: string, options?: { canvas?: boolean }): Promise<SessionBanc>;
export function quitter(session?: Pick<SessionBanc, 'context'> | null): Promise<void>;
/** Rend les modules `facultatifs` inactifs ou absents ; un module de `ids` resté inactif est une erreur. */
export function activerModules(page: Page, ids: string[], options?: { facultatifs?: string[] }): Promise<{ id: string; raison: string }[]>;
/** Fait échouer l'essai, avec la raison, si le module n'est pas actif dans la page. */
export function exigerModule(page: Page, id: string): Promise<void>;
/** Rôle : PLAYER (par défaut), TRUSTED, ASSISTANT ou GAMEMASTER. */
export function assurerUtilisateur(page: Page, nom: string, role?: string): Promise<void>;
export function lireReglage<T = any>(page: Page, cle: string): Promise<T>;
/** Rend la valeur d'avant. */
export function poserReglage<T = any>(page: Page, cle: string, valeur: unknown): Promise<T>;
/** Rend false si le repos n'est pas venu dans la limite (ms, 10 s par défaut). */
export function attendreRepos(page: Page, options?: { limite?: number }): Promise<boolean>;
export function oublierAttentes(page: Page): Promise<void>;
/** Attend la fin des rendus et des fermetures en cours, au plus `limite` ms (5 s par défaut). */
export function fermerFenetres(page: Page, options?: { limite?: number }): Promise<void>;
export function viderNotifications(page: Page): Promise<void>;
/** Rend le message de l'échec, ou null. */
export function remettreModuleEssai(page: Page, moduleEssai: string, options?: { limite?: number }): Promise<string | null>;
export function remettreAZero(page: Page, options?: OptionsRemise): Promise<BilanRemise>;
export function remettreSessionsAZero(
  mj: Pick<SessionBanc, 'page'>,
  sessions: Iterable<Pick<SessionBanc, 'page'> & { utilisateur?: string }>,
  options?: OptionsRemise & { avertir?: (ligne: string) => void },
): Promise<BilanRemise>;
