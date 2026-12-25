// Le monde joué, choisi par la configuration Playwright, et les noms communs à la mise en place et aux essais.
export const MISTBORN = process.env.BENCH_UNIVERSE === 'mistborn';

/** La monnaie du monde ; les sphères dun n'existent qu'en Stormlight. */
export const CURRENCY = MISTBORN ? 'boxings' : 'spheres';

/** La génération de Foundry du banc : 13 (version de travail), ou `FOUNDRY_BANCS_GENERATION=14`. */
export const GENERATION = process.env.FOUNDRY_BANCS_GENERATION || '13';

/** Avec `FOUNDRY_BANCS_OFFICIEL=1`, le Handbook officiel du monde est actif (servi par le service de bancs). */
export const OFFICIAL = process.env.FOUNDRY_BANCS_OFFICIEL === '1';
export const HANDBOOK = `cosmere-rpg-${MISTBORN ? 'mistborn' : 'stormlight'}-handbook`;

export const MODULE_ID = 'cosmere-item-piles';
/** Attente de repos et remise à zéro (module-essai/). */
export const TEST_MODULE = 'cosmere-item-piles-essais';
/** Tient lieu de Handbook : ne fait que déclarer la monnaie `dun` (module-dun/). */
export const DUN_MODULE = 'cosmere-item-piles-banc-dun';

export const PLAYER = 'Joueur';
export const PLAYER2 = 'Joueur 2';
