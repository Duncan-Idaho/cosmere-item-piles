// Commun aux deux bancs en jeu, un par monde : playwright.stormlight.config.ts et playwright.mistborn.config.ts.
import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'tests/e2e',
  // L'instance vient du service de bancs du poste (tests/e2e/kit/BANCS.md).
  globalSetup: './tests/e2e/global-setup.ts',
  // Un monde par banc : essais en série.
  workers: 1,
  fullyParallel: false,
  timeout: 120_000,
  expect: { timeout: 10_000 },
  reporter: [['list'], ['./tests/e2e/kit/reporter.mjs']],
  outputDir: 'test-results/stormlight',
  use: {
    actionTimeout: 15_000,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    // La carte graphique du poste, pour le canevas.
    launchOptions:
      process.platform === 'win32'
        ? {
            args: [
              '--use-angle=d3d11',
              '--enable-gpu',
              '--ignore-gpu-blocklist',
              '--enable-gpu-rasterization',
            ],
          }
        : {},
  },
});
