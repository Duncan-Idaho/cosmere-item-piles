// Kit de banc (version : fichier VERSION) : commande de recette.
//
// Une recette est un monde préparé que l'humain ouvre, vérifie et juge. La commande lit la fiche, demande la recette au
// service, prépare le monde comme une mise en place de banc, la déclare prête, puis attend le verdict et l'écrit sur sa
// sortie. Elle se lance en arrière-plan : l'humain répond quand il veut. Relancée avec la même fiche, elle ne crée pas
// d'autre recette et retrouve le verdict.
//
// Script du module (un seul pour toutes ses recettes) :
//   import { recette } from './<dossier du kit>/recette.mjs';
//   await recette(undefined, { module: 'mon-module', liens: ['dist'], preparer: async (page, { fiche }) => { ... } });
//
//   node <script> <fiche.json>                       demande ou retrouve, puis attend le verdict
//   node <script> <fiche.json> --sans-attendre       demande ou retrouve, et rend la main
//   node <script> <fiche.json> --nouvelle            redemande, même si la fiche n'a pas changé
//   node <script> <fiche.json> --preciser 2 -        range la réponse de l'humain sur le point 2 (lue sur l'entrée)
//
// Code de sortie : 0 verdict reçu (bon ou à revoir), ou réponse rangée ; 2 pas de verdict ; 1 erreur.

import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { appel, adresseService, attendreBanc, BancIndisponible, DELAI_LIBERER_MS, exigerSysteme, versionSysteme } from './client.mjs';
import { preparerMonde } from './mise-en-place.mjs';

const SANS_VERDICT = 2;
// Une requête d'attente est courte (120 s au plus au service), puis relancée.
const ATTENTE_REQUETE_S = 60;
// Service injoignable pendant l'attente du verdict : au-delà, la commande s'arrête ; relancée, elle retrouve la recette.
const INJOIGNABLE_MAX_MS = 10 * 60 * 1000;
const REPRISE_MS = 5_000;
const COMPTES_MAX = 10;

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Même mise en forme que le service, pour reconnaître une fiche déjà demandée.
const texte = (v) => (typeof v === 'string' ? v.replaceAll('\r\n', '\n').trim() || null : v ?? null);
const lien = (v) => { try { return new URL(texte(v)).href; } catch { return texte(v); } };

function normaliser(f) {
  return JSON.stringify([
    texte(f.titre), lien(f.issue), lien(f.pr), texte(f.version), texte(f.changements), texte(f.enPlace),
    (f.comptes ?? []).map((c) => [texte(c?.nom), c?.role]),
    (f.points ?? []).map((p) => [texte(p?.geste), texte(p?.attendu)]),
  ]);
}

/** Même travail : même module et même issue (le service remplace alors l'ancienne recette). */
function cleTravail(module, fiche) {
  let issue;
  try { issue = new URL(fiche.issue); } catch { throw new Error('fiche : issue attendue, lien https'); }
  return `${module}|${issue.host}${issue.pathname.replace(/\/+$/, '')}`.toLowerCase();
}

async function lireFiche(source) {
  if (source && typeof source === 'object' && !(source instanceof URL)) return source;
  if (!source) throw new Error('fiche attendue : chemin d\'un fichier JSON');
  let brut;
  try { brut = await readFile(source, 'utf8'); } catch (e) { throw new Error(`fiche illisible : ${String(source)} (${e.code})`, { cause: e }); }
  try { return JSON.parse(brut.replace(/^\uFEFF/, '')); } catch (e) { throw new Error(`fiche : JSON invalide (${e.message})`, { cause: e }); }
}

function lireArguments(args) {
  const o = { positionnels: [], sansAttendre: false, nouvelle: false, preciser: null };
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--sans-attendre') o.sansAttendre = true;
    else if (a === '--nouvelle') o.nouvelle = true;
    else if (a === '--preciser') {
      const point = Number(args[++i]);
      const mots = args[++i];
      if (!Number.isInteger(point) || point < 1 || mots === undefined) {
        throw new Error('usage : --preciser <numéro du point> <texte, ou « - » pour le lire sur l\'entrée>');
      }
      o.preciser = { point, texte: mots };
    } else if (a.startsWith('--')) throw new Error(`option inconnue : ${a}`);
    else o.positionnels.push(a);
  }
  return o;
}

async function lireEntreeStandard() {
  let lu = '';
  process.stdin.setEncoding('utf8');
  for await (const morceau of process.stdin) lu += morceau;
  return lu;
}

const citation = (t, marge) => t.split('\n').map((l) => `${marge}> ${l}`).join('\n');
const ETATS = { ok: 'OK', probleme: '**Problème**' };
const etatDe = (n) => ETATS[n.etat] ?? 'Non vérifié';

/** Ce que l'humain a écrit sans en faire un problème : sur un point (avec lui), puis sur l'ensemble. */
function remarques({ fiche, notes }) {
  const lignes = fiche.points.flatMap((p, i) => {
    const n = notes.points[i] ?? {};
    return n.etat !== 'probleme' && n.texte ? [`- Point ${i + 1} (${etatDe(n)}) : ${p.geste} → attendu : ${p.attendu}`, citation(n.texte, '  ')] : [];
  });
  if (notes.remarque) lignes.push('- Remarque générale :', citation(notes.remarque, '  '));
  return lignes.length ? ['', 'Remarques (idées à proposer à l\'humain, pas des problèmes à corriger) :', ...lignes] : [];
}

/** Le verdict, prêt à recopier mot pour mot dans l'issue. */
export function compteRendu({ id, fiche, notes, verdict }) {
  const lignes = [
    `Recette « ${fiche.titre} » (${id}${fiche.version ? `, version ${fiche.version}` : ''})`,
    `Verdict de l'humain : ${verdict.resultat === 'bon' ? 'bon' : 'à revoir'} (${verdict.quand})`,
    '',
  ];
  fiche.points.forEach((p, i) => {
    const n = notes.points[i] ?? {};
    lignes.push(`${i + 1}. ${etatDe(n)} : ${p.geste} → attendu : ${p.attendu}`);
    if (n.etat === 'probleme' && n.texte) lignes.push(citation(n.texte, '   '));
    if (n.precision) lignes.push('   Précision donnée ensuite :', citation(n.precision, '   '));
    if (n.aPreciser) lignes.push('   À préciser : l\'humain n\'a rien écrit.');
  });
  lignes.push(...remarques({ fiche, notes }));
  return lignes.join('\n');
}

/**
 * Demande (ou retrouve) une recette et attend son verdict. Voir l'en-tête du fichier pour les options de la commande.
 * @param {object|string|URL} [fiche] la fiche, ou le chemin de son fichier JSON ; sinon le premier argument de la commande
 * @param {object} o options de la mise en place (module, liens, modules, modulesFacultatifs, generation, systeme, mj, joueurs,
 *   preparer), et :
 * @returns {Promise<{ code: number, recette: object|null }>} le code est aussi posé dans process.exitCode
 */
export async function recette(fiche, o) {
  const sortie = o.journal ?? ((ligne) => console.log(ligne));
  const erreur = o.journalErreur ?? ((ligne) => console.error(ligne));
  try {
    const r = await derouler(fiche, o, sortie);
    if (!o.journal) process.exitCode = r.code;
    return r;
  } catch (e) {
    erreur(e?.message ?? String(e));
    if (!o.journal) process.exitCode = 1;
    return { code: 1, recette: null, erreur: e };
  }
}

async function derouler(source, o, sortie) {
  const {
    module, liens = [], modules = [], modulesFacultatifs = [], generation = '13', mj = 'Gamemaster', joueurs = ['Joueur'], preparer,
    env = process.env, fetch = globalThis.fetch, args = process.argv.slice(2),
    monde = preparerMonde, lireEntree = lireEntreeStandard,
    sondeMs, renouvelerMs, repriseMs = REPRISE_MS, injoignableMaxMs = INJOIGNABLE_MAX_MS, attenteS = ATTENTE_REQUETE_S,
    systeme = env.FOUNDRY_BANCS_SYSTEME,
  } = o;
  if (!module) throw new Error('recette : module attendu');
  const options = lireArguments(args);
  const fiche = { ...await lireFiche(source ?? options.positionnels.shift()) };
  if (options.positionnels.length) throw new Error(`argument en trop : ${options.positionnels[0]}`);
  fiche.comptes ??= [{ nom: mj, role: 'mj' }, ...joueurs.map((nom) => ({ nom, role: 'joueur' }))].slice(0, COMPTES_MAX);
  const cle = cleTravail(module, fiche);

  const adresse = adresseService(env);
  if (adresse.erreur) throw new BancIndisponible(adresse.erreur);
  const service = { ...adresse, fetch };
  const chemin = (id, suite = '') => `/recettes/${encodeURIComponent(id)}${suite}`;

  /** Recettes du même travail, la plus récente d'abord. */
  const duTravail = async () => {
    const { statut, corps } = await appel(service, 'GET', '/recettes');
    if (statut === 404) throw new Error('le service de bancs ne propose pas les recettes : le mettre à jour');
    if (statut !== 200) throw new Error(`liste des recettes refusée (${statut}) : ${corps?.erreur ?? 'sans détail'}`);
    // Le même travail sur une autre version du système est une autre recette.
    return corps.recettes.filter((r) => r.module === module && cleTravail(r.module, r.fiche) === cle
      && (r.systeme ?? null) === versionSysteme(systeme));
  };
  const lire = async (id) => {
    const { statut, corps } = await appel(service, 'GET', chemin(id));
    if (statut === 404) return null;
    if (statut !== 200) throw new Error(`recette ${id} illisible (${statut}) : ${corps?.erreur ?? 'sans détail'}`);
    return corps;
  };

  if (options.preciser) return preciser(options.preciser);

  async function preciser({ point, texte: mots }) {
    const liste = await duTravail();
    const juge = liste.find((r) => r.verdict && !r.remplacee) ?? liste.find((r) => r.verdict);
    if (!juge) throw new Error('aucune recette jugée pour ce module et cette issue : rien à préciser');
    const reponse = mots === '-' ? await lireEntree() : mots;
    const { statut, corps } = await appel(service, 'POST', chemin(juge.id, '/precision'), { point: point - 1, texte: reponse });
    if (statut !== 200) throw new Error(`précision refusée (${statut}) : ${corps?.erreur ?? 'sans détail'}`);
    sortie(`Réponse rangée sur le point ${point}.`);
    sortie(compteRendu(corps));
    return { code: 0, recette: corps };
  }

  /** Préparation d'une recette neuve, jusqu'à « prête ». */
  async function demander() {
    const { statut, corps } = await appel(service, 'POST', '/recettes', {
      module, generation: String(generation), liens: liens.map((l) => path.resolve(l)), fiche, ...(systeme ? { systeme } : {}),
    });
    if (statut !== 201) throw new Error(`recette refusée (${statut}) : ${corps?.erreur ?? 'sans détail'}`);
    await exigerSysteme(service, systeme, corps.banc);
    const { id } = corps.recette;
    sortie(`recette ${id} : demandée`);
    let finie = false;
    const banc = await attendreBanc(service, corps.banc, {
      sondeMs, renouvelerMs,
      surEtat: ({ etat, rang }) => sortie(`recette ${id} : préparation, ${etat}${rang ? ` (rang ${rang})` : ''}`),
      surPerte: (raison) => { if (!finie) sortie(`recette ${id} : bail perdu (${raison}), préparation abandonnée`); },
    });
    try {
      await monde(banc.url, { module, modules, modulesFacultatifs, mj, joueurs, preparer, contexte: { fiche }, journal: sortie });
      finie = true;
      const prete = await appel(service, 'POST', chemin(id, '/prete'), undefined, DELAI_LIBERER_MS);
      if (prete.statut !== 200) throw new Error(`recette non prête (${prete.statut}) : ${prete.corps?.erreur ?? 'sans détail'}`);
      return prete.corps;
    } finally {
      // Prête, le bail n'existe plus : ceci arrête seulement son renouvellement. En échec, la recette est abandonnée.
      await banc.liberer();
    }
  }

  /** La recette déjà demandée avec cette fiche, ou à défaut un verdict jamais lu, qu'une neuve ferait oublier. */
  async function retrouver() {
    const liste = await duTravail();
    const derniere = liste.find((r) => !r.remplacee);
    if (derniere?.verdict && !derniere.verdict.lu && normaliser(derniere.fiche) !== normaliser(fiche)) {
      sortie(`La fiche a changé, mais le verdict de la recette ${derniere.id} n'a jamais été lu : le voici. `
        + 'Relancer ensuite la commande pour demander la nouvelle.');
      return derniere;
    }
    if (options.nouvelle || !derniere || normaliser(derniere.fiche) !== normaliser(fiche)) return null;
    // Instance supprimée sans verdict : il n'y a plus rien à attendre.
    if (derniere.archivee && !derniere.verdict) return null;
    return derniere;
  }

  let r = await retrouver();
  if (r) sortie(`recette ${r.id} : déjà demandée`);
  // Préparée par une autre commande, ou par une commande coupée (son bail expire seul) : attendre son sort.
  while (r?.etat === 'preparation' && !options.sansAttendre) {
    await pause(sondeMs ?? REPRISE_MS);
    r = await lire(r.id);
  }
  r ??= await demander();

  const rendre = (recetteLue) => {
    const { verdict, notes } = recetteLue;
    sortie('');
    sortie('--- à recopier mot pour mot dans l\'issue ---');
    sortie(compteRendu(recetteLue));
    sortie('--- fin ---');
    const aPreciser = notes.points.flatMap((p, i) => (p.aPreciser ? [i + 1] : []));
    if (aPreciser.length) {
      sortie('');
      sortie(`À PRÉCISER : problème sans explication, point${aPreciser.length > 1 ? 's' : ''} ${aPreciser.join(', ')}. `
        + 'Demander à l\'humain ce qu\'il a vu, puis ranger ses mots (un point à la fois) : '
        + `relancer cette commande avec --preciser ${aPreciser[0]} -`);
    }
    sortie(`Verdict : ${verdict.resultat === 'bon' ? 'bon' : 'à revoir'}.`);
    return { code: 0, recette: recetteLue };
  };

  /** Une requête d'attente : elle marque le verdict comme lu. null : la recette n'existe plus. */
  const attendre = async (id, dureeS) => {
    const { statut, corps } = await appel(service, 'POST', chemin(id, '/attendre'), { dureeS }, dureeS * 1000 + 10_000);
    if (statut === 404) return null;
    if (statut >= 500) throw new BancIndisponible(`erreur du service (${statut})`, { injoignable: true });
    if (statut !== 200) throw new Error(`attente refusée (${statut}) : ${corps?.erreur ?? 'sans détail'}`);
    return corps;
  };

  if (options.sansAttendre) {
    if (r.verdict) {
      // Envoyé à l'instant, le service le garde quelques secondes : l'humain peut encore le reprendre.
      const lue = await attendre(r.id, 0) ?? r;
      if (lue.verdict) return rendre(lue);
    }
    sortie(r.etat === 'preparation'
      ? `recette ${r.id} : encore en préparation, pas de verdict`
      : `recette ${r.id} : pas encore de verdict. Relancer la même commande pour l'attendre.`);
    return { code: SANS_VERDICT, recette: r };
  }

  if (!r.verdict) sortie(`recette ${r.id} : prête, l'humain l'ouvre depuis la page de suivi ; attente du verdict`);
  let injoignableDepuis = null;
  for (;;) {
    let lue;
    try {
      lue = await attendre(r.id, r.verdict ? 0 : attenteS);
      injoignableDepuis = null;
    } catch (e) {
      if (!e.injoignable) throw e;
      injoignableDepuis ??= Date.now();
      if (Date.now() - injoignableDepuis >= injoignableMaxMs) throw e;
      await pause(repriseMs);
      continue;
    }
    if (!lue) {
      sortie(`recette ${r.id} : elle n'existe plus (supprimée ou remplacée), pas de verdict`);
      return { code: SANS_VERDICT, recette: null };
    }
    if (lue.verdict) return rendre(lue);
    if (lue.archivee) {
      sortie(`recette ${r.id} : périmée sans verdict (instance supprimée). La redemander.`);
      const dites = remarques(lue);
      if (dites.length) sortie(dites.join('\n'));
      return { code: SANS_VERDICT, recette: lue };
    }
    r = lue;
  }
}
