// Kit de banc (version : fichier VERSION) : modèle de global-setup Playwright.
//
// Réserve un banc au service (le module construit est lié dans l'instance), active les modules, crée les joueurs,
// prépare le monde par une fonction du module, puis rend le teardown qui libère le banc (même en échec). Le bail est
// renouvelé par ce processus pendant tout le banc. Les workers lisent l'adresse de Foundry dans
// FOUNDRY_BANCS_INSTANCE ; le reporter lit le bail dans FOUNDRY_BANCS_BAIL.
//
// global-setup du module :
//   import { miseEnPlace } from './<dossier du kit>/mise-en-place.mjs';
//   export default miseEnPlace({ module: 'mon-module', liens: ['dist'], modules: ['mon-module-essais'],
//     preparer: async (page) => { await page.evaluate(...) } });

import path from 'node:path';
import { chromium } from '@playwright/test';
import { reserver } from './client.mjs';
import { CLE_FILE } from './reporter.mjs';
import { activerModules, assurerUtilisateur, connecter, quitter } from './foundry.mjs';

/**
 * Prépare le monde d'une instance prête, en session MJ : modules actifs, joueurs, puis la fonction du module.
 * Sert à la mise en place d'un banc et à la recette.
 */
export async function preparerMonde(url, {
  module, modules = [], modulesFacultatifs = [], mj = 'Gamemaster', joueurs = ['Joueur'], preparer, contexte = {},
  journal = (ligne) => console.log(`[banc] ${ligne}`),
}) {
  // Une place = un Foundry + un navigateur : le navigateur s'ouvre une fois la place prête.
  const navigateur = await chromium.launch();
  try {
    const session = await connecter(navigateur, url, mj);
    const inactifs = await activerModules(session.page, [module, ...modules], { facultatifs: modulesFacultatifs });
    for (const { raison } of inactifs) journal(`module facultatif inutilisable, le banc continue : ${raison}`);
    // Les versions servies : une dépendance suit sa dernière release, la sortie du banc dit laquelle il a essayée.
    const actifs = await session.page.evaluate(() => [...globalThis.game.modules].filter((m) => m.active).map((m) => `${m.id} ${m.version}`));
    journal(`modules actifs : ${actifs.join(', ')}`);
    for (const joueur of joueurs) await assurerUtilisateur(session.page, joueur);
    if (preparer) await preparer(session.page, { ...contexte, url });
    await quitter(session);
  } finally {
    await navigateur.close();
  }
}

/**
 * @param {object} o
 * @param {string} o.module identifiant du module essayé (premier activé)
 * @param {string[]} o.liens dossiers liés dans l'instance (module construit, module d'essai), relatifs au dossier courant
 * @param {string[]} [o.modules] autres modules à activer (module d'essai, dépendances, installés par le manifeste)
 * @param {string[]} [o.modulesFacultatifs] modules à activer s'ils le peuvent : inactifs, ils sont annoncés et le banc
 *   continue (un essai qui en dépend appelle exigerModule, de foundry.mjs)
 * @param {string|number} [o.generation] génération de Foundry
 * @param {string} [o.systeme] version du système Cosmere ; sinon FOUNDRY_BANCS_SYSTEME, sinon celle du service
 * @param {string} [o.mj] utilisateur MJ du monde
 * @param {string[]} [o.joueurs] joueurs à créer s'ils n'existent pas
 * @param {(page, contexte: { url: string }) => Promise<void>} [o.preparer] prépare le monde (session MJ), une fois par banc
 * @param {(ligne: string) => void} [o.journal]
 * @param {object} [o.env] environnement, où sont posés FOUNDRY_BANCS_BAIL et FOUNDRY_BANCS_INSTANCE
 */
export function miseEnPlace({
  module, liens = [], modules = [], modulesFacultatifs = [], generation = '13', mj = 'Gamemaster', joueurs = ['Joueur'], preparer, systeme,
  journal = (ligne) => console.log(`[banc] ${ligne}`), env = process.env,
}) {
  return async function globalSetup() {
    const banc = await reserver({
      module, generation, env, systeme,
      liens: liens.map((l) => path.resolve(l)),
      surEtat: ({ etat, rang, nom }) => journal(`${nom} : ${etat}${rang ? ` (rang ${rang})` : ''}`),
      surPerte: (raison) => journal(`bail perdu (${raison}) : l'instance est arrêtée par le service`),
    });
    env.FOUNDRY_BANCS_BAIL = banc.bail;
    env.FOUNDRY_BANCS_INSTANCE = banc.url;
    journal(`${banc.nom} prêt`);
    try {
      await preparerMonde(banc.url, { module, modules, modulesFacultatifs, mj, joueurs, preparer, journal });
    } catch (e) {
      await banc.liberer();
      throw e;
    }
    return async function teardown() {
      // Les derniers envois du reporter partent avant que le bail ne soit rendu (5 s au plus).
      const fileReporter = globalThis[CLE_FILE]?.();
      if (fileReporter) await Promise.race([fileReporter, new Promise((r) => setTimeout(r, 5000).unref?.())]);
      const r = await banc.liberer();
      journal(`${banc.nom} ${r.libere ? 'libéré' : `déjà terminé${r.erreur ? ` (${r.erreur})` : ''}`}`);
    };
  };
}
