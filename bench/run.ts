// `npm run bench` : construit le module, le copie dans l'instance de test, démarre Foundry sur chaque
// monde et joue les scénarios à la souris dans Chrome. Options : `--world <id>`, `--only <texte>`.
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import type { Browser } from 'playwright-core';
import {
  config,
  installModule,
  launchBrowser,
  output,
  startServer,
  stopServer,
} from './foundry.ts';
import { scenarios } from './scenarios/index.ts';
import { closeAll, openWorld, type World } from './world.ts';

const { values } = parseArgs({
  options: { world: { type: 'string' }, only: { type: 'string' } },
});

const results: { world: string; name: string; status: string; detail?: string }[] = [];

async function play(browser: Browser, world: World) {
  for (const scenario of scenarios) {
    if (values.only && !scenario.name.includes(values.only)) continue;
    if (scenario.when && !scenario.when(world)) continue;
    const sessions = [world.gm, world.player, world.player2];
    for (const session of sessions) session.errors.length = 0;
    let failure: string | undefined;
    try {
      await scenario.run(world);
      const errors = sessions.flatMap((s) => s.errors.map((e) => `${s.name} : ${e}`));
      if (errors.length) failure = `erreurs dans la console\n${errors.join('\n')}`;
    } catch (error) {
      failure = error instanceof Error ? error.message : String(error);
      for (const session of sessions) {
        const file = `${world.id}-${results.length}-${session.name}.png`.replace(/[^\w.-]+/g, '_');
        await session.page.screenshot({ path: join(output, file) }).catch(() => {});
      }
    }
    const { knownIssue } = scenario;
    const status = failure
      ? knownIssue
        ? `attendu (${knownIssue})`
        : 'ÉCHEC'
      : knownIssue
        ? `ok — retirer knownIssue ${knownIssue}`
        : 'ok';
    results.push({ world: world.id, name: scenario.name, status, detail: failure });
    console.log(`${status.padEnd(12)} ${world.id} · ${scenario.name}`);
    if (failure && !knownIssue) console.log(failure.replace(/^/gm, '    '));
    await closeAll(world).catch(() => {});
  }
}

const { data, worlds } = config();
installModule(data);
const browser = await launchBrowser();
try {
  for (const { id, currency } of worlds) {
    if (values.world && values.world !== id) continue;
    const server = await startServer(id);
    try {
      const world = await openWorld(browser, id, currency);
      await play(browser, world);
      for (const session of [world.gm, world.player, world.player2]) {
        await session.page.context().close();
      }
    } finally {
      await stopServer(server);
    }
  }
} finally {
  await browser.close();
}

const failed = results.filter((r) => r.status === 'ÉCHEC');
console.log(`\n${results.length} scénarios joués, ${failed.length} en échec. Captures : ${output}`);
process.exitCode = failed.length || !results.length ? 1 : 0;
