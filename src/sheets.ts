// Ouverture de l'interface Item Piles à la place de la feuille AppV2 d'un acteur-tas.
//
// Item Piles 3.3.4 enveloppe `render` des feuilles d'acteur AppV1 et saute les AppV2
// (`src/libwrapper.js`) : on enveloppe ces dernières, et elles seules, avec la signature AppV2
// `render(options)`. L'enveloppe est posée par le champ `SHEET_OVERRIDES` de l'intégration, qu'Item
// Piles appelle une fois prêt ; elle ne passe que par son API publique (`isValidItemPile`,
// `renderItemPileInterface`).
import { MODULE_ID } from './constants';

const ITEM_PILES = 'item-piles';
// Raccourci et réglage d'Item Piles qui inversent l'ouverture (« Force open inventory modifier »).
const FORCE_SHEET_KEYBINDING = 'force-open-item-pile-inventory';
const INVERT_SETTING = 'invertSheetOpen';

export interface ItemPilesSheetApi {
  isValidItemPile(target: unknown): boolean;
  renderItemPileInterface(target: unknown, options: { useDefaultCharacter: boolean }): unknown;
}

interface RenderOptions {
  force?: boolean;
  bypassItemPiles?: boolean;
  [key: string]: unknown;
}

interface Sheet {
  document?: unknown;
  rendered?: boolean;
}

type Render = (this: Sheet, ...args: unknown[]) => unknown;

/** Les options d'un appel AppV2, y compris la forme héritée `render(true, options)` qu'Item Piles emploie. */
export function renderOptions(args: unknown[]): RenderOptions {
  const [first, second] = args;
  if (typeof first === 'boolean') return { ...(second as RenderOptions | undefined), force: first };
  return (first as RenderOptions | undefined) ?? {};
}

/** Même test qu'Item Piles pour reconnaître une feuille AppV2 : celles qu'il ne prend pas en charge. */
export function isAppV2(cls: unknown): boolean {
  if (typeof cls !== 'function') return false;
  const { RENDER_STATES, prototype } = cls as { RENDER_STATES?: unknown; prototype?: object };
  return (
    RENDER_STATES === undefined &&
    typeof (prototype as { _renderHTML?: unknown })?._renderHTML === 'function'
  );
}

/**
 * Le raccourci d'Item Piles (Ctrl gauche par défaut) ouvre la vraie feuille, ou l'interface si son
 * réglage `invertSheetOpen` est coché. Illisible : on ouvre l'interface, comme Item Piles par défaut.
 */
export function shouldOpenInterface(): boolean {
  try {
    const keys = (game as unknown as { keyboard: { downKeys: Set<string> } }).keyboard.downKeys;
    const down = game
      .keybindings!.get(ITEM_PILES as never, FORCE_SHEET_KEYBINDING as never)
      .some((binding) => keys.has(binding?.key));
    const inverted = !!game.settings!.get(ITEM_PILES as never, INVERT_SETTING as never);
    return down === inverted;
  } catch {
    return true;
  }
}

/**
 * L'enveloppe de `render` : un rendu forcé d'une feuille fermée dont l'acteur est un tas ouvre
 * l'interface Item Piles et ne rend pas la feuille ; tout autre rendu passe tel quel.
 * `bypassItemPiles: true` (posé par les fenêtres d'Item Piles) ouvre la vraie feuille.
 */
export function makeRenderWrapper(
  getApi: () => ItemPilesSheetApi,
  openInterface: () => boolean = shouldOpenInterface,
) {
  return function (this: Sheet, wrapped: Render, ...args: unknown[]): unknown {
    const options = renderOptions(args);
    if (!options.force || options.bypassItemPiles || this.rendered)
      return wrapped.apply(this, args);

    let api: ItemPilesSheetApi;
    try {
      api = getApi();
      if (!api.isValidItemPile(this.document) || !openInterface()) return wrapped.apply(this, args);
    } catch {
      return wrapped.apply(this, args);
    }
    api.renderItemPileInterface(this.document, { useDefaultCharacter: true });
    return Promise.resolve(this);
  };
}

interface LibWrapper {
  register(packageId: string, target: string, fn: unknown, type: 'MIXED'): unknown;
}

type SheetClasses = Record<string, Record<string, { cls?: unknown }>>;

/** Les chemins des `render` à envelopper : feuilles d'acteur AppV2, chacune une fois. */
export function sheetRenderTargets(sheetClasses: SheetClasses): string[] {
  const targets: string[] = [];
  const seen = new Set<string>();
  for (const [type, sheets] of Object.entries(sheetClasses)) {
    for (const [id, entry] of Object.entries(sheets)) {
      if (seen.has(id) || !isAppV2(entry?.cls)) continue;
      seen.add(id);
      targets.push(`CONFIG.Actor.sheetClasses.${type}.["${id}"].cls.prototype.render`);
    }
  }
  return targets;
}

/** Le `SHEET_OVERRIDES` de l'intégration : enveloppe le `render` des feuilles d'acteur AppV2. */
export function registerSheetOverrides(
  libWrapper: LibWrapper,
  sheetClasses: SheetClasses,
  getApi: () => ItemPilesSheetApi,
): void {
  const wrapper = makeRenderWrapper(getApi);
  for (const target of sheetRenderTargets(sheetClasses)) {
    try {
      libWrapper.register(MODULE_ID, target, wrapper, 'MIXED');
    } catch (error) {
      console.warn(`${MODULE_ID} | enveloppe de ${target} impossible`, error);
    }
  }
}
