// Kit de banc (version : fichier VERSION) : client du service de bancs.
//
// reserver() demande une place (un Foundry prêt + la place d'un navigateur), renouvelle le bail tant que le banc
// tourne, et rend le banc une fois l'instance prête ; banc.liberer() rend la place, même en échec.
//
// Adresse et jeton viennent de l'environnement : FOUNDRY_BANCS_URL (ou FOUNDRY_BANCS_PORT, sur 127.0.0.1) et
// FOUNDRY_BANCS_JETON. Sans eux, ou service injoignable : BancIndisponible, « banc en jeu non disponible ». Il n'y a
// pas de repli : sans service, pas de banc en jeu. Une fois la demande reçue, un service injoignable est réessayé
// jusqu'à 2 min pendant l'attente de la place : il redémarre peut-être, et garde alors la demande et son rang.

export const MESSAGE_INDISPONIBLE = 'banc en jeu non disponible';

/** Le service manque (adresse, jeton) ou ne répond pas. */
export class BancIndisponible extends Error {
  constructor(raison, { injoignable = false } = {}) {
    super(`${MESSAGE_INDISPONIBLE} : ${raison}`);
    this.name = 'BancIndisponible';
    this.raison = raison;
    /** Le service n'a pas répondu (il redémarre peut-être) ; faux : adresse ou jeton en cause. */
    this.injoignable = injoignable;
  }
}

const PORT_DEFAUT = 47300;
const DELAI_REQUETE_MS = 10_000;
// Libérer répond une fois l'instance arrêtée, qui peut finir son lancement d'abord.
export const DELAI_LIBERER_MS = 180_000;
const SONDE_MS = 2_000;
const RENOUVELLEMENT_MS = 15_000;
// Service injoignable pendant l'attente d'une place : le temps d'un redémarrage, qui garde la demande et son rang.
const INJOIGNABLE_MAX_MS = 2 * 60 * 1000;
const ATTENTE_MAX_MS = 60 * 60 * 1000;

/** Adresse et jeton du service, lus dans l'environnement ; { erreur } s'il manque le jeton. */
export function adresseService(env = process.env) {
  // Sans adresse, le port de départ du service (47300, sur 127.0.0.1) : le jeton seul suffit.
  const base = env.FOUNDRY_BANCS_URL || `http://127.0.0.1:${env.FOUNDRY_BANCS_PORT || PORT_DEFAUT}`;
  if (!env.FOUNDRY_BANCS_JETON) return { erreur: 'FOUNDRY_BANCS_JETON absent de l\'environnement' };
  return { base: base.replace(/\/+$/, ''), jeton: env.FOUNDRY_BANCS_JETON };
}

/** Appel au service ; erreur réseau ou délai : BancIndisponible. Rend { statut, corps }. */
export async function appel({ base, jeton, fetch }, methode, chemin, corps, delaiMs = DELAI_REQUETE_MS) {
  let r;
  try {
    r = await fetch(`${base}${chemin}`, {
      method: methode,
      headers: { authorization: `Bearer ${jeton}`, ...(corps ? { 'content-type': 'application/json' } : {}) },
      body: corps ? JSON.stringify(corps) : undefined,
      signal: AbortSignal.timeout(delaiMs),
    });
  } catch (e) {
    throw new BancIndisponible(`service injoignable (${e?.cause?.code ?? e?.name ?? 'réseau'})`, { injoignable: true });
  }
  let contenu = null;
  try { contenu = await r.json(); } catch { /* corps vide ou non JSON */ }
  if (r.status === 401) throw new BancIndisponible('jeton refusé par le service');
  return { statut: r.status, corps: contenu };
}

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Un banc réservé : bail renouvelé en tâche de fond jusqu'à liberer().
 * Champs : bail, nom, url (adresse de Foundry), etat ; perdu vaut la raison si le service a mis fin au bail.
 */
class Banc {
  #service;
  #minuterie = null;
  #libere = null;
  #renouvelerMs;
  #surPerte;

  constructor(service, vue, { renouvelerMs, surPerte }) {
    this.#service = service;
    this.#renouvelerMs = renouvelerMs;
    this.#surPerte = surPerte;
    this.perdu = null;
    this.#appliquer(vue);
  }

  #appliquer(vue) {
    this.bail = vue.bail;
    this.nom = vue.nom;
    this.etat = vue.etat;
    this.url = vue.url ?? null;
    this.rang = vue.rang ?? null;
    this.erreur = vue.erreur ?? null;
  }

  /** Renouvelle une fois ; rend la vue, ou null si le bail est terminé (410/404). */
  async renouveler() {
    const { statut, corps } = await appel(this.#service, 'POST', `/bancs/${encodeURIComponent(this.bail)}/renouveler`);
    if (statut === 200) { this.#appliquer(corps); return corps; }
    this.perdu = statut === 410 ? (corps?.etat ?? 'termine') : 'inconnu';
    this.#arreterRenouvellement();
    this.#surPerte?.(this.perdu);
    return null;
  }

  /** Renouvellement en tâche de fond ; une erreur passagère (service redémarré) est réessayée au tour suivant. */
  demarrerRenouvellement() {
    if (this.#minuterie || this.#libere) return;
    this.#minuterie = setInterval(() => { this.renouveler().catch(() => {}); }, this.#renouvelerMs);
    // Le renouvellement seul ne retient pas le processus : Playwright, lui, le garde ouvert tant que le banc tourne.
    this.#minuterie.unref?.();
  }

  #arreterRenouvellement() {
    if (this.#minuterie) clearInterval(this.#minuterie);
    this.#minuterie = null;
  }

  /** Rend la place (arrête l'instance) ; idempotent. Service injoignable : le bail expirera seul. */
  liberer() {
    this.#libere ??= (async () => {
      this.#arreterRenouvellement();
      try {
        const { corps } = await appel(this.#service, 'DELETE', `/bancs/${encodeURIComponent(this.bail)}`, undefined, DELAI_LIBERER_MS);
        return { libere: Boolean(corps?.libere) };
      } catch (e) {
        if (e instanceof BancIndisponible) return { libere: false, erreur: e.message };
        throw e;
      }
    })();
    return this.#libere;
  }
}

/** « release-3.2.0 » et « 3.2.0 » sont la même version ; le service la rend sous la seconde forme. */
export const versionSysteme = (systeme) => (systeme ? String(systeme).replace(/^release-/, '') : null);

/**
 * Un service d'avant ignore la version demandée et servirait la sienne sans le dire : la demande est alors rendue.
 */
export async function exigerSysteme(service, systeme, banc) {
  if (!systeme || banc.systeme === versionSysteme(systeme)) return;
  await appel(service, 'DELETE', `/bancs/${encodeURIComponent(banc.bail)}`, undefined, DELAI_LIBERER_MS);
  throw new Error('le service de bancs ne sait pas choisir la version du système : le mettre à jour');
}

/**
 * Réserve un banc et attend que son instance soit prête.
 * @param {object} o
 * @param {string} o.module identifiant du module (sert à nommer l'instance)
 * @param {string|number} [o.generation] génération de Foundry ("13")
 * @param {string[]} [o.liens] dossiers de module (chemins absolus, avec module.json) liés dans l'instance
 * @param {string} [o.systeme] version du système Cosmere (« 3.2.0 », « prerelease-3.2.0 ») ; sinon FOUNDRY_BANCS_SYSTEME,
 *   sinon celle du service
 * @param {(vue: object) => void} [o.surEtat] appelé à chaque changement d'état ou de rang (attente, demarrage, pret)
 * @param {(raison: string) => void} [o.surPerte] le service a mis fin au bail (expiré, arrêté)
 * @param {number} [o.attenteMaxMs] attente maximale de la place et du lancement (1 h)
 * @param {object} [o.env] environnement (process.env)
 * @param {typeof fetch} [o.fetch]
 * @param {number} [o.sondeMs] intervalle des renouvellements pendant l'attente (2 s)
 * @param {number} [o.renouvelerMs] intervalle des renouvellements une fois prêt (15 s)
 * @param {number} [o.injoignableMaxMs] service injoignable toléré pendant l'attente, une fois la demande reçue (2 min)
 * @returns {Promise<Banc>}
 */
export async function reserver({
  module, generation = '13', liens = [], surEtat, surPerte, attenteMaxMs = ATTENTE_MAX_MS,
  env = process.env, fetch = globalThis.fetch, sondeMs = SONDE_MS, renouvelerMs = RENOUVELLEMENT_MS,
  injoignableMaxMs = INJOIGNABLE_MAX_MS, systeme = env.FOUNDRY_BANCS_SYSTEME,
}) {
  const adresse = adresseService(env);
  if (adresse.erreur) throw new BancIndisponible(adresse.erreur);
  const service = { ...adresse, fetch };

  const { statut, corps } = await appel(service, 'POST', '/bancs', { module, generation: String(generation), liens, ...(systeme ? { systeme } : {}) });
  if (statut !== 201) throw new Error(`réservation refusée (${statut}) : ${corps?.erreur ?? 'sans détail'}`);
  await exigerSysteme(service, systeme, corps);
  return attendreBanc(service, corps, { surEtat, surPerte, attenteMaxMs, sondeMs, renouvelerMs, injoignableMaxMs });
}

/**
 * Suit une demande déjà acceptée (la vue rendue par le service) jusqu'à l'instance prête, puis renouvelle son bail.
 * En échec, la demande est rendue. Sert à reserver() et à la recette.
 * @returns {Promise<Banc>}
 */
export async function attendreBanc(service, corps, {
  surEtat, surPerte, attenteMaxMs = ATTENTE_MAX_MS, sondeMs = SONDE_MS, renouvelerMs = RENOUVELLEMENT_MS,
  injoignableMaxMs = INJOIGNABLE_MAX_MS,
} = {}) {
  const banc = new Banc(service, corps, { renouvelerMs, surPerte });

  let dernier = '';
  const signaler = () => {
    const cle = `${banc.etat}:${banc.rang ?? ''}`;
    if (cle !== dernier) { dernier = cle; surEtat?.({ etat: banc.etat, rang: banc.rang, nom: banc.nom, url: banc.url }); }
  };
  try {
    signaler();
    const limite = Date.now() + attenteMaxMs;
    let injoignableDepuis = null;
    while (banc.etat === 'attente' || banc.etat === 'demarrage') {
      if (Date.now() > limite) throw new Error(`banc ${banc.nom} pas prêt après ${Math.round(attenteMaxMs / 1000)} s (${banc.etat})`);
      await pause(sondeMs);
      let vue;
      try {
        vue = await banc.renouveler();
        injoignableDepuis = null;
      } catch (e) {
        if (!e.injoignable) throw e;
        injoignableDepuis ??= Date.now();
        if (Date.now() - injoignableDepuis >= injoignableMaxMs) throw e;
        continue;
      }
      if (!vue) throw new Error(`banc ${banc.nom} terminé par le service (${banc.perdu}) avant d'être prêt`);
      signaler();
    }
    if (banc.etat !== 'pret') throw new Error(`lancement du banc ${banc.nom} en échec : ${banc.erreur ?? banc.etat}`);
  } catch (e) {
    await banc.liberer();
    throw e;
  }
  banc.demarrerRenouvellement();
  return banc;
}
