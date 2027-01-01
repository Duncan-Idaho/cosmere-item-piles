// Kit de banc (version : fichier VERSION) : gestes communs dans Foundry, par l'API de la page (page.evaluate).
// Connexion d'un utilisateur, activation des modules, utilisateurs du monde, marque des documents d'un essai et
// remise à zéro entre deux essais (vue, sélection et vision de la scène comprises, avec canevas).
/* global game, CONST, ui, foundry, canvas, Hooks, document -- exécutés dans la page de Foundry */

/** Foundry refuse les écrans trop petits. */
export const VUE = { width: 1600, height: 900 };

/** Portée et clé du drapeau qui marque les documents créés par un essai (flags.world.banc). */
export const PORTEE_MARQUE = 'world';
export const CLE_MARQUE = 'banc';

/** Données de création marquées : Actor.create(marquer({ name, type }, marque)). */
export function marquer(donnees, marque) {
  const flags = donnees.flags ?? {};
  return { ...donnees, flags: { ...flags, [PORTEE_MARQUE]: { ...(flags[PORTEE_MARQUE] ?? {}), [CLE_MARQUE]: marque } } };
}

export async function attendrePret(page, delaiMs = 90_000) {
  await page.waitForFunction(() => typeof game !== 'undefined' && game.ready === true, null, { timeout: delaiMs });
}

/**
 * Ouvre un contexte de navigateur séparé (donc une session Foundry séparée) et rejoint le monde.
 * @returns {Promise<{ context, page, utilisateur: string, erreurs: string[], scene?: object }>} `scene` : avec canevas,
 * le départ que la remise à zéro rend (suivreScene)
 */
export async function connecter(navigateur, url, utilisateur, { canvas = false } = {}) {
  const context = await navigateur.newContext({ baseURL: url, viewport: VUE });
  try {
    // Réglage client posé avant le chargement : évite un rechargement.
    await context.addInitScript((sansCanvas) => localStorage.setItem('core.noCanvas', sansCanvas), String(!canvas));
    const page = await context.newPage();
    const erreurs = [];
    page.on('pageerror', (e) => erreurs.push(e.stack ?? e.message));
    page.on('console', (m) => { if (m.type() === 'error') erreurs.push(`${m.text()} (${m.location().url})`); });
    await page.goto('/join');
    // `userid` en V13, `userId` en V14.
    await page.selectOption('select[name="userid" i]', { label: utilisateur });
    await page.click('button[name="join"]');
    await attendrePret(page);
    const scene = canvas ? await suivreScene(page) : undefined;
    return { context, page, utilisateur, erreurs, scene };
  } catch (e) {
    // Connexion manquée : l'utilisateur reste libre pour une autre.
    await context.close().catch(() => {});
    throw e;
  }
}

/** Quitte : fermer le contexte libère l'utilisateur pour une autre connexion. */
export async function quitter(session) {
  await session?.context.close();
}

/**
 * Active les modules (MJ), recharge la page une fois et vérifie qu'ils sont actifs, avec des dépendances au moins à la
 * version minimale qu'ils déclarent (Foundry 13 les active quand même). Un module de `ids` qui ne l'est pas est une
 * erreur ; un module de `facultatifs` (seulement) est rendu avec sa raison.
 * @returns {Promise<{ id: string, raison: string }[]>} les modules facultatifs inutilisables ou absents
 */
export async function activerModules(page, ids, { facultatifs = [] } = {}) {
  const tous = [...new Set([...ids, ...facultatifs])];
  const aRecharger = await page.evaluate(async ({ tous, facultatifs }) => {
    const absents = tous.filter((id) => !game.modules.get(id) && !facultatifs.includes(id));
    if (absents.length) throw new Error(`modules absents de l'instance : ${absents.join(', ')}`);
    const presents = tous.filter((id) => game.modules.get(id));
    // Avec ce qu'ils exigent et que l'instance a (le socle d'un module, par exemple) : sans lui, il ne fait rien.
    for (const id of presents) {
      for (const r of game.modules.get(id).relationships?.requires ?? []) {
        if (r.type !== 'system' && game.modules.get(r.id) && !presents.includes(r.id)) presents.push(r.id);
      }
    }
    if (presents.every((id) => game.modules.get(id).active)) return false;
    const configuration = { ...game.settings.get('core', 'moduleConfiguration') };
    for (const id of presents) configuration[id] = true;
    await game.settings.set('core', 'moduleConfiguration', configuration);
    return true;
  }, { tous, facultatifs });
  if (aRecharger) {
    await page.reload();
    await attendrePret(page);
  }
  const inutilisables = await modulesInutilisables(page, tous);
  const requis = inutilisables.filter(({ id }) => !facultatifs.includes(id));
  const dire = (modules) => modules.map((m) => m.raison).join(', ');
  const inactifs = requis.filter((m) => !m.actif);
  if (inactifs.length) throw new Error(`modules toujours inactifs : ${dire(inactifs)}`);
  if (requis.length) throw new Error(`dépendance sous le minimum déclaré : ${dire(requis)}`);
  return inutilisables.map(({ id, raison }) => ({ id, raison }));
}

/**
 * À appeler au début d'un essai qui dépend d'un module facultatif : le fait échouer, avec la raison, si ce module n'est
 * pas actif dans la page, ou si une de ses dépendances est sous le minimum qu'il déclare (au lieu d'un échec incompréhensible plus loin, ou d'un essai sauté).
 */
export async function exigerModule(page, id) {
  const [vu] = await modulesInutilisables(page, [id]);
  if (vu) throw new Error(`module requis par l'essai ${vu.actif ? 'sous son minimum' : 'inactif'} : ${vu.raison}`);
}

/** Les modules de `ids` inactifs, ou actifs avec une dépendance sous son minimum, avec la raison. */
async function modulesInutilisables(page, ids) {
  // Avec ce que chacun exige et que l'instance n'a pas : c'est presque toujours la cause.
  return page.evaluate((modules) => {
    const manque = ({ id, compatibility: c }, present) => {
      if (!present) return `${id} absent`;
      const trop = c?.minimum && foundry.utils.isNewerVersion(c.minimum, present.version) ? `${c.minimum} au moins`
        : c?.maximum && foundry.utils.isNewerVersion(present.version, c.maximum) ? `${c.maximum} au plus` : null;
      if (trop) return `${id} ${trop}, ${present.version} dans l'instance`;
      return present.active === false ? `${id} inactif` : null;
    };
    const sousMinimum = ({ compatibility: c }, present) => Boolean(present && c?.minimum
      && foundry.utils.isNewerVersion(c.minimum, present.version));
    const presentDe = (r) => (r.type === 'system' ? game.system : game.modules.get(r.id));
    const tropAnciennes = (m) => [...(m.relationships?.systems ?? [])].some((s) => s.id === game.system.id && sousMinimum(s, game.system))
      || [...(m.relationships?.requires ?? [])].some((r) => sousMinimum(r, presentDe(r)));
    return modules.filter((id) => { const m = game.modules.get(id); return !m?.active || tropAnciennes(m); }).map((id) => {
      const m = game.modules.get(id);
      if (!m) return { id, actif: false, raison: `${id} absent de l'instance` };
      const systemes = [...(m.relationships?.systems ?? [])];
      // Un module peut accepter plusieurs systèmes : celui du monde compte.
      const systeme = systemes.find((s) => s.id === game.system.id);
      const causes = [
        systemes.length && !systeme ? `prévu pour ${systemes.map((s) => s.id).join(', ')}` : systeme && manque(systeme, game.system),
        ...[...(m.relationships?.requires ?? [])].map((r) => manque(r, presentDe(r))),
      ].filter(Boolean);
      return { id, actif: Boolean(m.active), raison: `${id} ${m.version ?? ''}`.trim() + (causes.length ? ` (exige : ${causes.join(' ; ')})` : '') };
    });
  }, ids);
}

/** Crée l'utilisateur s'il n'existe pas (MJ) ; rôle : PLAYER, TRUSTED, ASSISTANT ou GAMEMASTER. */
export async function assurerUtilisateur(page, nom, role = 'PLAYER') {
  await page.evaluate(async ({ nom, role }) => {
    if (game.users.getName(nom)) return;
    await foundry.documents.User.create({ name: nom, role: CONST.USER_ROLES[role] });
  }, { nom, role });
}

/** Lit un réglage (« module.cle »). */
export async function lireReglage(page, cle) {
  return page.evaluate((cle) => {
    const i = cle.indexOf('.');
    return game.settings.get(cle.slice(0, i), cle.slice(i + 1));
  }, cle);
}

/** Pose un réglage (« module.cle ») ; rend la valeur d'avant. */
export async function poserReglage(page, cle, valeur) {
  return page.evaluate(async ({ cle, valeur }) => {
    const i = cle.indexOf('.');
    const [ns, k] = [cle.slice(0, i), cle.slice(i + 1)];
    const avant = game.settings.get(ns, k);
    await game.settings.set(ns, k, valeur);
    return avant;
  }, { cle, valeur });
}

/**
 * Attend le repos de la page (le module d'essai a chargé repos.mjs) : ni gestionnaire de hook ni demande au serveur en
 * attente pendant deux allers-retours de suite. Rend false si le repos n'est pas venu dans la limite (ms) : par exemple
 * un gestionnaire qui attend la réponse à un dialogue. À appeler après avoir vu l'effet du geste, quand il en a un.
 */
export async function attendreRepos(page, { limite = 10_000 } = {}) {
  return page.evaluate(async (limite) => {
    const repos = globalThis[Symbol.for('banc.repos')];
    if (!repos) throw new Error('attente de repos absente : le module d\'essai doit charger repos.mjs (suivreHooks)');
    return repos.attendre(limite);
  }, limite);
}

/** Oublie ce qui reste en attente dans la page ; sans effet si repos.mjs n'est pas chargé. */
export async function oublierAttentes(page) {
  await page.evaluate(() => globalThis[Symbol.for('banc.repos')]?.oublier());
}

/**
 * Ferme les fenêtres ouvertes (fiches, dialogues) d'une session, sans toucher à l'interface fixe, et attend la fin des
 * fermetures. Une fenêtre en cours de rendu ou de fermeture compte aussi, comme celle qui s'ouvre pendant ce temps.
 * Au plus `limite` ms : une fenêtre qui refuse de se fermer n'arrête pas le banc.
 */
export async function fermerFenetres(page, { limite = 5000 } = {}) {
  await page.evaluate(async (limite) => {
    // États communs aux deux générations de fenêtres (RENDER_STATES).
    const FERMETURE = -2;
    const RENDU = 1;
    // performance.now : un essai peut avancer Date.now.
    const jusque = performance.now() + limite;
    const pause = (ms) => new Promise((r) => setTimeout(r, ms));
    const anciennes = () => Object.values(ui.windows ?? {});
    const nouvelles = () => [...(foundry.applications?.instances?.values?.() ?? [])].filter((app) => app.hasFrame);

    const fermer = async (app, ancienne) => {
      // Une ancienne fenêtre (Application) fermée pendant son rendu reviendrait à la fin de celui-ci. Une nouvelle
      // (ApplicationV2) met elle-même sa fermeture à la suite du rendu ou de la fermeture en cours.
      while (ancienne && [RENDU, FERMETURE].includes(app._state) && performance.now() < jusque) await pause(20);
      if (!ancienne || anciennes().includes(app)) await app.close?.({ force: true });
    };

    // Une fenêtre encore là après sa fermeture la refuse : on ne la lui redemande pas.
    const demandees = new Set();
    for (let calmes = 0; calmes < 2 && performance.now() < jusque;) {
      const v1 = anciennes();
      const ouvertes = [...v1, ...nouvelles()];
      for (const app of demandees) if (!ouvertes.includes(app)) demandees.delete(app);
      const restantes = ouvertes.filter((app) => !demandees.has(app));
      if (restantes.length) {
        calmes = 0;
        for (const app of restantes) demandees.add(app);
        let minuterie;
        await Promise.race([
          Promise.allSettled(restantes.map((app) => fermer(app, v1.includes(app)))),
          new Promise((r) => { minuterie = setTimeout(r, Math.max(0, jusque - performance.now())); }),
        ]);
        clearTimeout(minuterie);
        continue;
      }
      // Un premier rendu n'est inscrit nulle part avant sa fin : laisser finir ce que la page a en cours, puis revoir.
      if (++calmes < 2) {
        await pause(20);
        await globalThis[Symbol.for('banc.repos')]?.attendre?.(500);
      }
    }
  }, limite);
}

/** Retire les notifications affichées ou en file d'une session : un essai qui les compte ne voit que les siennes. */
export async function viderNotifications(page) {
  await page.evaluate(() => { ui.notifications?.clear?.(); });
}

/**
 * Remise propre au module d'essai (api.remiseAZero, si elle existe) dans la page d'un joueur : seul l'état gardé en
 * mémoire y compte. Un module d'essai qui y écrit des documents sans regarder `game.user.isGM` est refusé par Foundry :
 * l'échec n'arrête rien, son message est rendu (null si tout va bien).
 */
export async function remettreModuleEssai(page, moduleEssai, { limite = 5000 } = {}) {
  return page.evaluate(async ({ moduleEssai, limite }) => {
    const api = game.modules.get(moduleEssai)?.api;
    if (!api?.remiseAZero) return null;
    let minuterie;
    try {
      return await Promise.race([
        (async () => { await api.remiseAZero(); return null; })(),
        new Promise((r) => { minuterie = setTimeout(() => r(`pas finie après ${limite} ms`), limite); }),
      ]);
    } catch (e) {
      return String(e?.message ?? e);
    } finally {
      clearTimeout(minuterie);
    }
  }, { moduleEssai, limite });
}

/**
 * La scène d'une session avec canevas. Sans `memoire`, relève son départ : vue et jetons pris de la scène affichée, et,
 * chez le MJ, la vision des jetons de chaque scène. Avec, les rend. Une scène affichée plus tard est relevée à son
 * `canvasReady`. La mémoire rendue est à repasser à l'appel suivant : elle survit ainsi à un rechargement de la page.
 */
export async function suivreScene(page, memoire = null) {
  return page.evaluate(async (memoire) => {
    const cle = Symbol.for('banc.scene');
    let suivi = globalThis[cle];
    const relever = () => {
      const id = canvas.ready && canvas.scene?.id;
      if (!id || suivi.vues[id]) return;
      const { x, y } = canvas.stage.pivot;
      suivi.vues[id] = { x, y, scale: canvas.stage.scale.x, jetons: canvas.tokens.controlled.map((j) => j.id) };
    };
    if (!suivi) {
      suivi = globalThis[cle] = memoire ?? { vues: {}, visions: {} };
      Hooks.on('canvasReady', relever);
    }
    if (!memoire) {
      relever();
      if (game.user.isGM) for (const scene of game.scenes) suivi.visions[scene.id] = scene.tokenVision;
      return suivi;
    }
    if (game.user.isGM) {
      for (const scene of game.scenes) {
        const vision = suivi.visions[scene.id];
        if (vision !== undefined && scene.tokenVision !== vision) await scene.update({ tokenVision: vision });
      }
    }
    const depart = canvas.ready && suivi.vues[canvas.scene?.id];
    if (depart) {
      const { jetons, ...vue } = depart;
      // Un recentrage encore en cours reprendrait la main sur la vue rendue.
      (foundry.canvas?.animation?.CanvasAnimation ?? globalThis.CanvasAnimation)?.terminateAnimation('canvas.animatePan');
      canvas.tokens.releaseAll();
      for (const id of jetons) canvas.tokens.get(id)?.control({ releaseOthers: false });
      canvas.pan(vue);
    }
    return suivi;
  }, memoire);
}

/**
 * Remise à zéro de toutes les sessions ouvertes, sans reconnexion : fenêtres fermées partout, monde remis par le MJ
 * (remettreAZero), état du module d'essai remis chez les autres, scène rendue (suivreScene), puis notifications et attentes de repos oubliées.
 * @param {{ page, scene?: object }} mj session MJ
 * @param {Iterable<{ page, utilisateur?: string, scene?: object }>} sessions sessions ouvertes (celle du MJ comprise ou non)
 * @param {object} [o] options de remettreAZero, et `avertir(ligne)` : reçoit l'échec d'une remise chez un joueur
 */
export async function remettreSessionsAZero(mj, sessions, { moduleEssai = null, toutSupprimer, avertir = console.warn } = {}) {
  const toutes = new Set([mj, ...sessions]);
  for (const s of toutes) await fermerFenetres(s.page);
  const bilan = await remettreAZero(mj.page, { moduleEssai, toutSupprimer });
  for (const s of toutes) {
    if (s !== mj && moduleEssai) {
      const echec = await remettreModuleEssai(s.page, moduleEssai);
      if (echec) avertir(`[banc] ${moduleEssai} : remiseAZero en échec chez ${s.utilisateur} (écrire seulement si game.user.isGM) : ${echec}`);
    }
    // Après le module d'essai : il peut changer d'abord ce que la vue montre.
    if (s.scene) s.scene = await suivreScene(s.page, s.scene);
    await viderNotifications(s.page);
    // Un gestionnaire resté en attente (dialogue fermé sans réponse) ne bloque pas l'essai suivant.
    await oublierAttentes(s.page);
  }
  return bilan;
}

/**
 * Remise à zéro par l'API entre deux essais (session MJ) : d'abord la remise propre au module d'essai
 * (game.modules.get(moduleEssai).api.remiseAZero, si elle existe), puis la suppression des documents marqués
 * (flags.world.banc) du monde et de ceux marqués dans les scènes et acteurs gardés, et de tous les documents des
 * collections `toutSupprimer` (par défaut les combats). Rend ce qui a été supprimé, par collection.
 */
export async function remettreAZero(page, { moduleEssai = null, toutSupprimer = ['combats'] } = {}) {
  return page.evaluate(async ({ moduleEssai, toutSupprimer, portee, cle }) => {
    const bilan = {};
    const api = moduleEssai ? game.modules.get(moduleEssai)?.api : null;
    if (api?.remiseAZero) await api.remiseAZero();

    const marque = (doc) => Boolean(doc.flags?.[portee]?.[cle]);
    for (const nom of toutSupprimer) {
      const collection = game[nom];
      if (!collection?.size) continue;
      bilan[nom] = collection.size;
      await collection.documentClass.deleteDocuments(collection.map((d) => d.id));
    }
    // Les combats d'abord (déjà faits), puis ce qui contient : jetons et objets marqués de documents gardés.
    for (const scene of game.scenes) {
      if (marque(scene)) continue;
      const ids = scene.tokens.filter(marque).map((t) => t.id);
      if (ids.length) { await scene.deleteEmbeddedDocuments('Token', ids); bilan.tokens = (bilan.tokens ?? 0) + ids.length; }
    }
    for (const acteur of game.actors) {
      if (marque(acteur)) continue;
      const ids = acteur.items.filter(marque).map((i) => i.id);
      if (ids.length) { await acteur.deleteEmbeddedDocuments('Item', ids); bilan.objetsEmbarques = (bilan.objetsEmbarques ?? 0) + ids.length; }
    }
    const collections = ['combats', 'messages', 'actors', 'items', 'journal', 'scenes', 'tables', 'macros', 'cards', 'playlists', 'folders'];
    for (const nom of collections) {
      const collection = game[nom];
      if (!collection) continue;
      const ids = collection.filter(marque).map((d) => d.id);
      if (!ids.length) continue;
      await collection.documentClass.deleteDocuments(ids);
      bilan[nom] = (bilan[nom] ?? 0) + ids.length;
    }
    return bilan;
  }, { moduleEssai, toutSupprimer, portee: PORTEE_MARQUE, cle: CLE_MARQUE });
}

/**
 * Limite de temps d'une étape qui n'en a pas (page.evaluate, commande CDP) : rend la valeur du travail, ou échoue en
 * nommant l'étape. Le travail n'est pas annulé.
 */
export async function limiter(etape, travail, delai = 30_000) {
  let minuterie;
  const limite = new Promise((_, echec) => {
    minuterie = setTimeout(() => echec(new Error(`étape « ${etape} » sans réponse après ${delai} ms`)), delai);
  });
  try {
    return await Promise.race([travail, limite]);
  } finally {
    clearTimeout(minuterie);
  }
}

/**
 * Charge et décode les images de la page, même différées (`loading="lazy"`) et hors de vue : à faire avant de défiler et
 * de mesurer. Rend les adresses des images illisibles.
 */
export async function chargerImages(page, selecteur = 'img') {
  return page.evaluate(async (selecteur) => {
    const images = [...document.querySelectorAll(selecteur)];
    const illisibles = await Promise.all(images.map(async (image) => {
      image.loading = 'eager';
      return image.decode().then(() => null, () => image.src);
    }));
    return illisibles.filter((src) => src !== null);
  }, selecteur);
}
