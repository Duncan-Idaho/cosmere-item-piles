// Types du kit de banc (version : fichier VERSION) pour un module en TypeScript : client du service, client.mjs.

export const MESSAGE_INDISPONIBLE: string;

/** Le service manque (adresse, jeton) ou ne répond pas. */
export class BancIndisponible extends Error {
  constructor(raison: string, options?: { injoignable?: boolean });
  raison: string;
  /** Le service n'a pas répondu (il redémarre peut-être) ; faux : adresse ou jeton en cause. */
  injoignable: boolean;
}

type Environnement = Record<string, string | undefined>;

/** Adresse et jeton du service, lus dans l'environnement ; `erreur` s'il manque le jeton. */
export function adresseService(env?: Environnement):
  | { base: string; jeton: string; erreur?: undefined }
  | { erreur: string; base?: undefined; jeton?: undefined };

/** attente, demarrage, pret ou echec. */
export interface EtatBanc {
  etat: string;
  rang: number | null;
  nom: string;
  url: string | null;
}

/** Un banc réservé : bail renouvelé en tâche de fond jusqu'à `liberer()`. */
export interface Banc extends EtatBanc {
  bail: string;
  erreur: string | null;
  /** Raison, si le service a mis fin au bail. */
  perdu: string | null;
  /** Renouvelle une fois ; rend la vue du bail, ou null s'il est terminé. */
  renouveler(): Promise<Record<string, any> | null>;
  demarrerRenouvellement(): void;
  /** Rend la place (arrête l'instance) ; peut être rappelé. */
  liberer(): Promise<{ libere: boolean; erreur?: string }>;
}

export interface OptionsReservation {
  /** Identifiant du module (sert à nommer l'instance). */
  module: string;
  /** Génération de Foundry (13 par défaut). */
  generation?: string | number;
  /** Dossiers de module liés dans l'instance (chemins absolus). */
  liens?: string[];
  /** Version du système Cosmere (« 3.2.0 ») ; sinon FOUNDRY_BANCS_SYSTEME, sinon celle du service. */
  systeme?: string;
  surEtat?: (vue: EtatBanc) => void;
  /** Le service a mis fin au bail (expiré, arrêté). */
  surPerte?: (raison: string) => void;
  attenteMaxMs?: number;
  env?: Environnement;
  fetch?: typeof globalThis.fetch;
  sondeMs?: number;
  renouvelerMs?: number;
  injoignableMaxMs?: number;
}

/** Forme d'une version du système telle que le service la rend (« release-3.2.0 » → « 3.2.0 »). */
export function versionSysteme(systeme: string | null | undefined): string | null;

/** Rend la demande et échoue si le service n'a pas pris la version demandée. */
export function exigerSysteme(
  service: { base: string; jeton: string; fetch: typeof globalThis.fetch },
  systeme: string | undefined, banc: { bail: string; systeme?: string },
): Promise<void>;

/** Réserve un banc et attend que son instance soit prête. */
export function reserver(options: OptionsReservation): Promise<Banc>;

/** Durée laissée aux demandes qui arrêtent une instance (libérer, déclarer une recette prête). */
export const DELAI_LIBERER_MS: number;

/** Appel au service, pour la commande de recette ; erreur réseau ou jeton refusé : BancIndisponible. */
export function appel(
  service: { base: string; jeton: string; fetch: typeof globalThis.fetch },
  methode: string, chemin: string, corps?: unknown, delaiMs?: number,
): Promise<{ statut: number; corps: any }>;

/** Suit une demande déjà acceptée jusqu'à l'instance prête, puis renouvelle son bail. */
export function attendreBanc(
  service: Parameters<typeof appel>[0],
  vue: Record<string, any>,
  options?: Pick<OptionsReservation, 'surEtat' | 'surPerte' | 'attenteMaxMs' | 'sondeMs' | 'renouvelerMs' | 'injoignableMaxMs'>,
): Promise<Banc>;
