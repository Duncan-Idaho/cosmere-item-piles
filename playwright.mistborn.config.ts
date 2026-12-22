// Banc en jeu sur un monde Mistborn : pièces, sans monnaie dun.
import { defineConfig } from '@playwright/test';
import base from './playwright.config';

// Lue par tests/e2e/universe.ts, dans la mise en place et dans les essais.
process.env.BENCH_UNIVERSE = 'mistborn';

export default defineConfig(base, { outputDir: 'test-results/mistborn' });
