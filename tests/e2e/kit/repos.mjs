// Kit de banc (version : fichier VERSION) : attente de repos de la page, à charger DANS Foundry par le module d'essai.
//
// Les gestionnaires de `Hooks` (ceux du module essayé, du système et des autres) sont suivis : ceux déjà inscrits sont
// enveloppés, les suivants le sont à leur inscription. `attendre()` rend la main quand toutes leurs promesses sont
// tenues, y compris celles des gestionnaires qu'ils ont déclenchés. Un essai qui vérifie que « rien ne se passe »
// attend ce repos au lieu d'une durée.
//
// Un travail lancé sans être rendu (`void travail()`, clic « utiliser » du système) n'a pas de promesse à suivre : on
// suit aussi, à partir d'`init`, les demandes au serveur qui attendent une réponse (`game.socket.emit` : documents,
// modèles de rendu), par lesquelles il passe presque toujours. Au repos : ni gestionnaire ni demande en attente pendant
// deux allers-retours de suite avec le serveur. L'aller-retour garantit aussi que ce que le serveur avait déjà diffusé
// à ce client est arrivé.
//
// Module d'essai (ce fichier copié à côté, et chargé avant tout autre script du module d'essai) :
//   import { suivreHooks } from './repos.mjs';
//   suivreHooks();
// Essai : await attendreRepos(mj.page)   (foundry.mjs). La remise à zéro du kit oublie ce qui reste en attente.
//
// Foundry attrape l'erreur d'une écoute et l'annonce sans sa pile d'origine (gardée dans `cause`) : le suivi la redit
// dans la console, pour que le banc voie quel module a échoué.
//
// Ce qui n'est pas suivi : les minuteries, les animations et les `fetch` d'un travail non rendu, un dialogue qu'il
// laisse ouvert, et ce qu'un autre client fait en recevant le changement.

/** Où le suivi est posé dans la page (partagé avec foundry.mjs). */
export const CLE_REPOS = Symbol.for('banc.repos');

const ORIGINE = Symbol.for('banc.repos.origine');

/**
 * Suit les gestionnaires de `hooks` et les demandes au serveur ; sans effet s'ils le sont déjà (même objet rendu).
 * @param {object} [hooks] Hooks de Foundry
 * @param {object} [o]
 * @param {(erreur: unknown) => void} [o.signaler] reçoit l'échec d'un gestionnaire (le suivi l'a attrapé)
 * @returns {{ attendre(limiteMs?: number): Promise<boolean>, oublier(): void, readonly enAttente: number }}
 */
export function suivreHooks(hooks = globalThis.Hooks, { signaler } = {}) {
  if (hooks[CLE_REPOS]) {
    globalThis[CLE_REPOS] = hooks[CLE_REPOS];
    return hooks[CLE_REPOS];
  }
  // Une erreur attrapée ici ne serait plus « non gérée » : on la redit, pour qu'elle reste visible dans le banc.
  const redire = signaler ?? ((e) => (globalThis.reportError ?? console.error)(e));
  const enCours = new Set();
  const reveils = new Set();
  // Demandes au serveur : combien sont parties, et l'`emit` d'origine (absent tant que la connexion n'est pas suivie).
  let parties = 0;
  let emettre = null;
  let oublis = 0;

  const suivre = (resultat) => {
    if (!resultat || typeof resultat.then !== 'function') return;
    enCours.add(resultat);
    resultat.then(
      () => enCours.delete(resultat),
      (e) => { enCours.delete(resultat); redire(e); },
    );
  };
  const envelopper = (fn) => {
    if (typeof fn !== 'function' || fn[ORIGINE]) return fn;
    const enveloppe = function (...args) {
      const resultat = fn.apply(this, args);
      suivre(resultat);
      return resultat;
    };
    enveloppe[ORIGINE] = fn;
    // Foundry nomme la fonction inscrite dans son message d'erreur.
    Object.defineProperty(enveloppe, 'name', { value: fn.name, configurable: true });
    return enveloppe;
  };

  for (const inscrits of Object.values(hooks.events)) {
    for (const inscrit of inscrits) inscrit.fn = envelopper(inscrit.fn);
  }
  // Les méthodes remplacées passent à l'origine le `this` de l'appel : détachées (`const { on } = Hooks`), elles
  // échouent au banc comme en jeu. Ni fonction fléchée ni `bind` ici.
  const { on, off } = hooks;
  on.call(hooks, 'error', (lieu, erreur) => {
    const pile = lieu === 'Hooks.#call' ? erreur?.cause?.stack : null;
    if (pile) console.error(`[banc] origine de l'erreur d'une écoute : ${pile}`);
  });
  hooks.on = function (nom, fn, options) {
    return on.call(this, nom, envelopper(fn), options);
  };
  // Foundry compare la fonction inscrite : la fonction d'origine doit retrouver son enveloppe.
  hooks.off = function (nom, fn) {
    if (typeof fn === 'function') {
      const inscrit = hooks.events[nom]?.find((e) => e.fn === fn || e.fn[ORIGINE] === fn);
      if (inscrit) return off.call(this, nom, inscrit.id);
    }
    return off.call(this, nom, fn);
  };

  const suivreDemandes = () => {
    const socket = globalThis.game?.socket;
    if (emettre || typeof socket?.emit !== 'function') return;
    const { emit } = socket;
    // Pour les allers-retours du suivi lui-même.
    emettre = emit.bind(socket);
    socket.emit = function (evenement, ...args) {
      const reponse = args.at(-1);
      if (typeof reponse !== 'function') return emit.call(this, evenement, ...args);
      let repondue;
      const demande = new Promise((r) => { repondue = r; });
      const recevoir = function (...recu) {
        enCours.delete(demande);
        repondue();
        return reponse.apply(this, recu);
      };
      // socket.io lit des propriétés de la fonction (`withError`, pour emitWithAck).
      args[args.length - 1] = Object.assign(recevoir, reponse);
      enCours.add(demande);
      parties++;
      try {
        return emit.call(this, evenement, ...args);
      } catch (e) {
        // Pas partie (appel détaché) : aucune réponse à attendre.
        enCours.delete(demande);
        throw e;
      }
    };
  };
  // La connexion existe avant `init`, mais pas encore quand les scripts des modules se chargent.
  suivreDemandes();
  if (!emettre) hooks.once?.('init', suivreDemandes);

  /** Attend `promesse` au plus jusqu'à `jusque`, ou jusqu'à un oubli ; rend false si le temps est passé. */
  const attendreAuPlus = async (promesse, jusque) => {
    const reste = jusque - performance.now();
    if (reste <= 0) return false;
    let minuterie;
    let reveil;
    const aTemps = await Promise.race([
      promesse.then(() => true),
      new Promise((r) => {
        reveil = () => r(true);
        reveils.add(reveil);
        if (reste !== Infinity) minuterie = setTimeout(() => r(false), reste);
      }),
    ]);
    clearTimeout(minuterie);
    reveils.delete(reveil);
    return aTemps;
  };
  /** Un aller-retour avec le serveur, puis les suites (microtâches) de ce qui vient d'arriver. */
  const allerRetour = async () => {
    await new Promise((r) => emettre('time', r));
    await new Promise((r) => setTimeout(r));
  };

  const repos = {
    /** Gestionnaires et demandes au serveur en attente. */
    get enAttente() {
      return enCours.size;
    },
    /**
     * Attend le repos ; rend false s'il n'est pas venu dans la limite (un gestionnaire qui attend la réponse à un
     * dialogue ne finit qu'une fois le dialogue répondu). Infinity : sans limite.
     */
    async attendre(limiteMs = 10_000) {
      // performance.now : un essai peut avancer Date.now.
      const jusque = performance.now() + limiteMs;
      const oublisAvant = oublis;
      for (let calmes = 0; calmes < 2;) {
        while (enCours.size) {
          if (!await attendreAuPlus(Promise.allSettled([...enCours]), jusque)) return false;
        }
        // Sans connexion suivie (avant `init`), seulement les gestionnaires.
        if (!emettre || oublis !== oublisAvant) return true;
        const avant = parties;
        if (!await attendreAuPlus(allerRetour(), jusque)) return false;
        calmes = enCours.size || parties !== avant ? 0 : calmes + 1;
      }
      return true;
    },
    /** Oublie ce qui reste en attente (dialogue fermé sans réponse) : l'essai suivant n'en dépend pas. */
    oublier() {
      oublis++;
      enCours.clear();
      for (const reveiller of reveils) reveiller();
    },
  };
  hooks[CLE_REPOS] = repos;
  globalThis[CLE_REPOS] = repos;
  return repos;
}
