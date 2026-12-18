// L'instance Foundry du banc (serveur, module copié, sessions du navigateur). Tout vient de
// l'environnement (`bench/bench.env`, voir `bench/README.md`) : aucun chemin de machine dans le dépôt.
import { spawn, type ChildProcess } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, rmSync, createWriteStream, writeFileSync } from 'node:fs';
import { createConnection } from 'node:net';
import { join, resolve } from 'node:path';
import { chromium, type Browser, type Page } from 'playwright-core';

export const root = resolve(import.meta.dirname, '..');
export const output = join(root, 'test-results', 'bench');

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} manque : voir bench/README.md (bench/bench.env)`);
  return value;
}

export function config() {
  return {
    main: required('FOUNDRY_MAIN'),
    data: required('FOUNDRY_DATA'),
    node: process.env.FOUNDRY_NODE || process.execPath,
    appData: process.env.FOUNDRY_APPDATA,
    port: Number(process.env.FOUNDRY_PORT || 30009),
    worlds: (process.env.BENCH_WORLDS || 'banc-stormlight:spheres,banc-mistborn:boxings')
      .split(',')
      .map((entry) => {
        const [id, currency] = entry.trim().split(':');
        return { id: id!, currency: currency! };
      }),
  };
}

/** Copie le module construit dans les données de l'instance. */
export function installModule(data: string): void {
  const built = join(root, 'dist');
  if (!existsSync(join(built, 'module.json'))) throw new Error('dist/ absent : npm run build');
  const target = join(data, 'Data', 'modules', 'cosmere-item-piles');
  rmSync(target, { recursive: true, force: true });
  cpSync(built, target, { recursive: true });
  installDunModule(data);
}

/** Le module du banc qui tient lieu de Handbook : il ne fait que déclarer la monnaie `dun`. */
export const DUN_MODULE = 'cosmere-item-piles-banc-dun';

function installDunModule(data: string): void {
  const target = join(data, 'Data', 'modules', DUN_MODULE);
  mkdirSync(target, { recursive: true });
  const manifest = {
    id: DUN_MODULE,
    title: 'Banc auto : monnaie dun',
    description: 'Module du banc de cosmere-item-piles.',
    version: '1.0.0',
    compatibility: { minimum: '13' },
    esmodules: ['dun.js'],
  };
  writeFileSync(join(target, 'module.json'), JSON.stringify(manifest, null, 2));
  writeFileSync(
    join(target, 'dun.js'),
    `Hooks.once('init', () => {
  const { denominations } = CONFIG.COSMERE.currencies.spheres;
  cosmereRPG.api.registerCurrency({
    source: '${DUN_MODULE}',
    id: 'dun',
    label: 'Dun',
    denominations: foundry.utils.deepClone(denominations),
  });
});
`,
  );
}

const listening = (port: number) =>
  new Promise<boolean>((done) => {
    const socket = createConnection({ port, host: '127.0.0.1' });
    socket.on('connect', () => {
      socket.destroy();
      done(true);
    });
    socket.on('error', () => done(false));
  });

/** Démarre le serveur sur un monde ; refuse de s'appuyer sur un serveur déjà là. */
export async function startServer(world: string): Promise<ChildProcess> {
  const { main, data, node, appData, port } = config();
  if (await listening(port)) {
    throw new Error(`le port ${port} est pris : arrêter ce serveur ou changer FOUNDRY_PORT`);
  }
  mkdirSync(output, { recursive: true });
  const log = createWriteStream(join(output, `foundry-${world}.log`));
  const server = spawn(
    node,
    [
      main,
      `--dataPath=${data}`,
      `--port=${port}`,
      `--world=${world}`,
      '--noupnp',
      '--noipdiscovery',
      '--noupdate',
      '--nobackups',
    ],
    {
      env: {
        ...process.env,
        ...(appData && { APPDATA: appData }),
        ...(process.env.FOUNDRY_NODE_OPTIONS && { NODE_OPTIONS: process.env.FOUNDRY_NODE_OPTIONS }),
      },
    },
  );
  server.stdout.pipe(log);
  server.stderr.pipe(log);
  const deadline = Date.now() + 120_000;
  while (!(await listening(port))) {
    if (server.exitCode !== null || Date.now() > deadline) {
      server.kill();
      throw new Error(`Foundry n'a pas démarré : voir ${log.path}`);
    }
    await new Promise((done) => setTimeout(done, 500));
  }
  return server;
}

export async function stopServer(server: ChildProcess): Promise<void> {
  if (server.exitCode !== null) return;
  const closed = new Promise((done) => server.once('exit', done));
  server.kill();
  await closed;
  // Tué, Foundry n'a pas rendu son verrou : sans cela, le monde suivant ne démarre pas.
  rmSync(join(config().data, 'Config', 'options.json.lock'), { recursive: true, force: true });
}

/**
 * Chrome avec écran : sans écran, la page d'un joueur plante à l'ouverture d'un tas, jeu hors pause.
 */
export function launchBrowser(): Promise<Browser> {
  return chromium.launch({
    channel: process.env.BENCH_BROWSER || 'chrome',
    headless: false,
    // Une fenêtre masquée par une autre continue de jouer.
    args: ['--disable-renderer-backgrounding', '--disable-background-timer-throttling'],
  });
}

export interface Session {
  name: string;
  page: Page;
  errors: string[];
}

/** Une session (contexte à part, donc ses propres cookies) connectée au monde. */
export async function connect(browser: Browser, name: string): Promise<Session> {
  const context = await browser.newContext({ viewport: { width: 1500, height: 900 } });
  const page = await context.newPage();
  page.setDefaultTimeout(20_000);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('crash', () => errors.push('page plantée'));
  page.on('console', (message) => {
    const text = message.text();
    if (message.type() === 'error' || text.startsWith('cosmere-item-piles')) errors.push(text);
  });
  await page.goto(`http://localhost:${config().port}/join`);
  await page.selectOption('select[name=userid]', { label: name });
  await page.click('button[name=join]');
  await ready(page);
  return { name, page, errors };
}

export async function ready(page: Page): Promise<void> {
  await page.waitForFunction('globalThis.game?.ready === true', null, { timeout: 120_000 });
}
