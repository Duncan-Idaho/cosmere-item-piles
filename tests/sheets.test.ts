import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildIntegration } from '../src/item-piles';
import {
  isAppV2,
  makeRenderWrapper,
  registerSheetOverrides,
  renderOptions,
  sheetRenderTargets,
  shouldOpenInterface,
  type ItemPilesSheetApi,
} from '../src/sheets';

// Doublures : une feuille AppV2 (pas de `RENDER_STATES`, un `_renderHTML`) et une AppV1.
class SheetV2 {
  rendered = false;
  constructor(public document: { name: string }) {}
  _renderHTML() {}
  render(): unknown {
    this.rendered = true;
    return Promise.resolve(this);
  }
}
class SheetV1 {
  static RENDER_STATES = { NONE: 0 };
  render() {}
}

const pile = { name: 'tas' };
const hero = { name: 'héros' };

function api() {
  return {
    isValidItemPile: (target: unknown) => target === pile,
    renderItemPileInterface: vi.fn<ItemPilesSheetApi['renderItemPileInterface']>(),
  };
}

/** Une feuille dont `render` passe par l'enveloppe, comme libWrapper le ferait. */
function wrappedSheet(
  document: { name: string },
  itemPiles: ItemPilesSheetApi,
  openInterface = () => true,
) {
  const sheet = new SheetV2(document);
  // La méthode d'origine, que l'enveloppe appelle (le `wrapped` de libWrapper).
  const original = vi.fn(function (this: SheetV2) {
    return SheetV2.prototype.render.call(this);
  });
  const wrapper = makeRenderWrapper(() => itemPiles, openInterface);
  const render = (...args: unknown[]) => wrapper.call(sheet, original, ...args);
  return { sheet, render, original };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('ouverture d’un acteur-tas', () => {
  it('ouvre l’interface Item Piles et ne rend pas la feuille', async () => {
    const itemPiles = api();
    const { sheet, render } = wrappedSheet(pile, itemPiles);

    await expect(render({ force: true })).resolves.toBe(sheet);

    expect(itemPiles.renderItemPileInterface).toHaveBeenCalledWith(pile, {
      useDefaultCharacter: true,
    });
    expect(sheet.rendered).toBe(false);
  });

  it('accepte la forme héritée `render(true, options)`', () => {
    const itemPiles = api();
    const { sheet, render } = wrappedSheet(pile, itemPiles);
    render(true, { focus: true });
    expect(itemPiles.renderItemPileInterface).toHaveBeenCalledOnce();
    expect(sheet.rendered).toBe(false);
  });

  it('rend la feuille d’un autre acteur normalement', async () => {
    const itemPiles = api();
    const { sheet, render } = wrappedSheet(hero, itemPiles);
    await expect(render({ force: true })).resolves.toBe(sheet);
    expect(sheet.rendered).toBe(true);
    expect(itemPiles.renderItemPileInterface).not.toHaveBeenCalled();
  });

  it('rend la vraie feuille du tas quand Item Piles le demande ou que le raccourci est tenu', () => {
    for (const [args, open] of [
      [[{ force: true, bypassItemPiles: true }], true],
      [[true, { bypassItemPiles: true }], true],
      [[{ force: true }], false],
    ] as const) {
      const itemPiles = api();
      const { sheet, render } = wrappedSheet(pile, itemPiles, () => open);
      render(...args);
      expect(sheet.rendered).toBe(true);
      expect(itemPiles.renderItemPileInterface).not.toHaveBeenCalled();
    }
  });

  it('laisse passer les rendus non forcés et ceux d’une feuille déjà ouverte', () => {
    const itemPiles = api();
    const { sheet, render, original } = wrappedSheet(pile, itemPiles);
    render();
    render({ parts: ['inventory'] });
    sheet.rendered = true;
    render({ force: true });
    expect(original).toHaveBeenCalledTimes(3);
    expect(itemPiles.renderItemPileInterface).not.toHaveBeenCalled();
  });

  it('rend la feuille si l’API d’Item Piles est illisible', () => {
    const { sheet } = wrappedSheet(pile, api());
    const wrapper = makeRenderWrapper(() => {
      throw new Error('absente');
    });
    wrapper.call(sheet, sheet.render.bind(sheet), { force: true });
    expect(sheet.rendered).toBe(true);
  });
});

describe('options de rendu', () => {
  it('normalise les deux signatures', () => {
    expect(renderOptions([])).toEqual({});
    expect(renderOptions([{ force: true }])).toEqual({ force: true });
    expect(renderOptions([false, { focus: true }])).toEqual({ focus: true, force: false });
    expect(renderOptions([true])).toEqual({ force: true });
  });
});

describe('raccourci d’Item Piles', () => {
  const stub = (down: boolean, inverted: boolean) => {
    vi.stubGlobal('game', {
      keyboard: { downKeys: new Set(down ? ['ControlLeft'] : []) },
      keybindings: { get: () => [{ key: 'ControlLeft' }] },
      settings: { get: () => inverted },
    });
  };

  it('ouvre l’interface sauf raccourci tenu, et l’inverse si le réglage est coché', () => {
    stub(false, false);
    expect(shouldOpenInterface()).toBe(true);
    stub(true, false);
    expect(shouldOpenInterface()).toBe(false);
    stub(false, true);
    expect(shouldOpenInterface()).toBe(false);
    stub(true, true);
    expect(shouldOpenInterface()).toBe(true);
  });

  it('ouvre l’interface si le raccourci est illisible', () => {
    vi.stubGlobal('game', {});
    expect(shouldOpenInterface()).toBe(true);
  });
});

describe('pose des enveloppes', () => {
  const sheetClasses = {
    character: {
      'cosmere-rpg.CharacterSheet': { cls: SheetV2 },
      'autre.SheetV1': { cls: SheetV1 },
    },
    adversary: {
      'cosmere-rpg.AdversarySheet': { cls: SheetV2 },
      'cosmere-rpg.CharacterSheet': { cls: SheetV2 },
    },
    vide: { 'cassée.Sheet': {} },
  };

  it('ne vise que les feuilles d’acteur AppV2, une fois chacune', () => {
    expect(isAppV2(SheetV2)).toBe(true);
    expect(isAppV2(SheetV1)).toBe(false);
    expect(sheetRenderTargets(sheetClasses)).toEqual([
      'CONFIG.Actor.sheetClasses.character.["cosmere-rpg.CharacterSheet"].cls.prototype.render',
      'CONFIG.Actor.sheetClasses.adversary.["cosmere-rpg.AdversarySheet"].cls.prototype.render',
    ]);
  });

  it('enregistre chaque enveloppe auprès de libWrapper, sans s’arrêter sur une erreur', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const register = vi.fn().mockImplementationOnce(() => {
      throw new Error('refus');
    });
    registerSheetOverrides({ register }, sheetClasses, api);
    expect(register).toHaveBeenCalledTimes(2);
    expect(register).toHaveBeenLastCalledWith(
      'cosmere-item-piles',
      expect.stringContaining('AdversarySheet'),
      expect.any(Function),
      'MIXED',
    );
    expect(warn).toHaveBeenCalledOnce();
  });

  it('est confiée à Item Piles par le champ SHEET_OVERRIDES de l’intégration', () => {
    const register = vi.fn();
    vi.stubGlobal('libWrapper', { register });
    vi.stubGlobal('CONFIG', { Actor: { sheetClasses } });
    vi.stubGlobal('game', { itempiles: { API: api() } });

    const { SHEET_OVERRIDES } = buildIntegration();
    expect(register).not.toHaveBeenCalled();
    SHEET_OVERRIDES();
    expect(register).toHaveBeenCalledTimes(2);
  });
});
