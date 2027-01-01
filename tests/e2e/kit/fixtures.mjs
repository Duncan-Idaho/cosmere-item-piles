// Kit de banc (version : fichier VERSION) : fixtures Playwright communes.
//
// - `mj` et `joueur` : sessions connectées une fois par worker (le MJ d'abord), jamais par essai.
// - `ouvrirSession(utilisateur)` : une session de plus pour le worker (un second joueur, par exemple), remise à zéro
//   comme les deux autres.
// - `marque` : la marque de l'essai, à poser sur chaque document qu'il crée (marquer(donnees, marque)).
// - `reglages.poser('module.cle', valeur)` : réglage remis à sa valeur d'avant à la fin de l'essai.
// - remise à zéro automatique après chaque essai, par l'API : remise du module d'essai (dans chaque session), documents
//   marqués supprimés, combats fermés, fenêtres fermées, notifications vidées, attentes de repos oubliées (repos.mjs) ;
//   avec canevas, vue, jetons pris et vision de la scène rendus.
//   Ni reconnexion ni rechargement.
//
//   import { creerFixtures } from './<dossier du kit>/fixtures.mjs';
//   export const test = creerFixtures({ moduleEssai: 'mon-module-essais' });
//   export { expect } from '@playwright/test';

import { test as base } from '@playwright/test';
import { connecter, poserReglage, quitter, remettreSessionsAZero } from './foundry.mjs';

function adresseInstance() {
  const url = process.env.FOUNDRY_BANCS_INSTANCE;
  if (!url) throw new Error('FOUNDRY_BANCS_INSTANCE absent : la mise en place du kit (global-setup) n\'a pas réservé de banc');
  return url;
}

/**
 * @param {object} [o]
 * @param {string} [o.mj] utilisateur MJ
 * @param {string} [o.joueur] utilisateur joueur (créé par la mise en place)
 * @param {boolean} [o.canvas] sessions avec le canvas (plus lent ; seulement si les essais le demandent)
 * @param {string} [o.moduleEssai] module d'essai qui expose api.remiseAZero(), appelée dans chaque session
 * @param {string[]} [o.toutSupprimer] collections vidées entièrement après chaque essai (par défaut les combats)
 */
export function creerFixtures({ mj = 'Gamemaster', joueur = 'Joueur', canvas = false, moduleEssai = null, toutSupprimer = ['combats'] } = {}) {
  // Sessions ouvertes dans ce worker : toutes sont remises à zéro après chaque essai.
  const sessions = new Set();
  // Le même échec revient à chaque essai : dit une fois.
  const dits = new Set();
  const avertir = (ligne) => {
    if (dits.has(ligne)) return;
    dits.add(ligne);
    console.warn(ligne);
  };
  const ouvrir = async (navigateur, utilisateur, options) => {
    const session = await connecter(navigateur, adresseInstance(), utilisateur, { canvas, ...options });
    sessions.add(session);
    return session;
  };
  const fermer = async (session) => {
    sessions.delete(session);
    await quitter(session);
  };

  return base.extend({
    mj: [async ({ browser }, use) => {
      const session = await ouvrir(browser, mj);
      await use(session);
      await fermer(session);
    }, { scope: 'worker' }],

    // Le MJ d'abord : beaucoup de modules comptent sur un MJ actif.
    // eslint-disable-next-line no-unused-vars -- dépendance d'ordre seulement
    joueur: [async ({ browser, mj: _mj }, use) => {
      const session = await ouvrir(browser, joueur);
      await use(session);
      await fermer(session);
    }, { scope: 'worker' }],

    // Fabrique : une session par utilisateur, ouverte à la première demande et gardée jusqu'à la fin du worker.
    // eslint-disable-next-line no-unused-vars -- dépendance d'ordre seulement (le MJ d'abord)
    ouvrirSession: [async ({ browser, mj: _mj }, use) => {
      const ouvertes = new Map();
      await use((utilisateur, options) => {
        if (!ouvertes.has(utilisateur)) {
          const ouverture = ouvrir(browser, utilisateur, options);
          ouvertes.set(utilisateur, ouverture);
          // Une connexion manquée se retente à la demande suivante.
          ouverture.catch(() => ouvertes.delete(utilisateur));
        }
        return ouvertes.get(utilisateur);
      });
      for (const ouverture of ouvertes.values()) await fermer(await ouverture.catch(() => null));
    }, { scope: 'worker' }],

    // eslint-disable-next-line no-empty-pattern -- Playwright exige un motif d'objet
    marque: async ({}, use, info) => {
      await use(`essai-${info.testId}`);
    },

    reglages: async ({ mj: session }, use) => {
      const avant = new Map();
      await use({
        async poser(cle, valeur) {
          const ancien = await poserReglage(session.page, cle, valeur);
          if (!avant.has(cle)) avant.set(cle, ancien);
        },
      });
      for (const [cle, valeur] of [...avant].reverse()) await poserReglage(session.page, cle, valeur);
    },

    remiseAZero: [async ({ mj: session }, use) => {
      await use();
      await remettreSessionsAZero(session, sessions, { moduleEssai, toutSupprimer, avertir });
    }, { auto: true }],
  });
}
