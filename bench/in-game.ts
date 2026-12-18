// Les outils posés dans la page du jeu (`window.banc`). La fonction `install` est envoyée telle quelle
// au navigateur : elle ne dépend de rien hors d'elle. Les objets et acteurs créés portent le préfixe
// `Banc auto`, pour être supprimés au passage suivant.

/* eslint-disable @typescript-eslint/no-explicit-any -- globales de Foundry et d'Item Piles. */

export const PREFIX = 'Banc auto';

export interface Coin {
  uuid: string;
  /** Le nom de la monnaie dans Item Piles : « <objet> (dun) » pour une sphère dun. */
  name: string;
  /** Le nom de l'objet, le même pour une sphère chargée et la même dun. */
  item: string;
  /** La monnaie du prix de l'objet : l'état d'une sphère. */
  state: string;
  value: number;
  abbreviation: string;
}

export interface ActorSpec {
  name: string;
  type?: 'character' | 'adversary';
  owner?: string;
  coins?: { uuid: string; quantity: number }[];
  items?: { name: string; price: number; quantity?: number }[];
  /** Réglages Item Piles : l'acteur devient un tas ou un marchand. */
  pile?: Record<string, unknown>;
}

export function install({ prefix }: { prefix: string }): void {
  const w = window as any;
  const { game, foundry } = w;
  const api = () => game.itempiles.API;

  const coinList = async (): Promise<Coin[]> => {
    const list = [];
    for (const currency of api().CURRENCIES) {
      // Une sphère dun n'a pas de document : ses données sont écrites dans la monnaie.
      const item =
        (await w.fromUuid(currency.data.uuid)) ?? new w.Item.implementation(currency.data.item);
      list.push({
        uuid: currency.data.uuid,
        name: currency.name,
        item: item.name,
        state: item.system.price.currency,
        value: item.system.price.baseValue,
        abbreviation: currency.abbreviation,
      });
    }
    return list;
  };

  const wallet = async (actorId: string) => {
    const coins = await coinList();
    const actor = game.actors.get(actorId);
    const counts: Record<string, number> = {};
    let total = 0;
    for (const coin of coins) {
      const quantity = actor.items
        .filter(
          (item: any) =>
            item.name === coin.item &&
            item.system.isMoney &&
            item.system.price.currency === coin.state,
        )
        .reduce((sum: number, item: any) => sum + item.system.quantity, 0);
      if (quantity) counts[coin.name] = quantity;
      total += quantity * coin.value;
    }
    return { total: Number(total.toFixed(4)), counts };
  };

  const goods = (spec: { name: string; price: number; quantity?: number }) => {
    const currency = game.settings.get('cosmere-item-piles', 'currency');
    const { primary, secondary } = w.CONFIG.COSMERE.currencies[currency].denominations;
    return {
      name: `${prefix} ${spec.name}`,
      type: 'equipment',
      system: {
        quantity: spec.quantity ?? 1,
        price: {
          value: spec.price,
          currency,
          denomination: {
            primary: primary.find((d: any) => d.base).id,
            secondary: secondary?.find((d: any) => d.base).id ?? 'none',
          },
        },
      },
    };
  };

  const create = async (spec: ActorSpec): Promise<string> => {
    const items: object[] = (spec.items ?? []).map(goods);
    for (const { uuid, quantity } of spec.coins ?? []) {
      const document = await w.fromUuid(uuid);
      const currency = api().CURRENCIES.find((c: any) => c.data.uuid === uuid);
      const data = document?.toObject() ?? foundry.utils.deepClone(currency.data.item);
      data.system.quantity = quantity;
      items.push(data);
    }
    const owner = spec.owner && game.users.getName(spec.owner);
    const actor = await w.Actor.create({
      name: `${prefix} ${spec.name}`,
      type: spec.type ?? 'character',
      // Observateur : les autres joueurs voient l'acteur dans le répertoire.
      ownership: owner ? { default: 2, [owner.id]: 3 } : { default: 2 },
      items,
    });
    if (spec.pile) await api().updateItemPile(actor, { enabled: true, ...spec.pile });
    return actor.id;
  };

  /** Supprime ce que les passages précédents ont créé. */
  const clean = async () => {
    for (const collection of [game.scenes, game.actors, game.tables]) {
      for (const document of collection.filter((d: any) => d.name.startsWith(prefix))) {
        await document.delete();
      }
    }
    await w.ChatMessage.deleteDocuments(game.messages.map((m: any) => m.id));
  };

  const closeAll = async () => {
    const apps = [
      ...Object.values(w.ui.windows),
      ...foundry.applications.instances.values(),
    ] as any[];
    for (const app of apps) {
      const id = String(app.id ?? '');
      if (/item-pile|dialog|trade|^app-|Sheet|TJS/i.test(id) || app.document) await app.close();
    }
  };

  /** Une scène vide, à soi : les jetons du monde ne gênent pas les clics. */
  const stage = async () => {
    const scene = await w.Scene.create({
      name: `${prefix} scène`,
      width: 2000,
      height: 1200,
      padding: 0,
      grid: { size: 100 },
      tokenVision: false,
    });
    await scene.activate();
  };

  /** Un jeton lié de l'acteur, à `column` cases du coin du banc. */
  const place = async (actorId: string, column: number): Promise<string> => {
    const scene = game.scenes.active;
    const { sceneX, sceneY, size } = scene.dimensions;
    const data = await game.actors
      .get(actorId)
      .getTokenDocument({ x: sceneX + size * (2 + column), y: sceneY + size * 2, actorLink: true });
    const [token] = await scene.createEmbeddedDocuments('Token', [data.toObject()]);
    return token.id;
  };

  /** Retire les jetons de la scène : un scénario ne clique pas sur ceux d'un autre. */
  const clearTokens = async () => {
    const scene = game.scenes.active;
    await scene.deleteEmbeddedDocuments(
      'Token',
      scene.tokens.map((token: any) => token.id),
    );
  };

  w.banc = { clearTokens, coinList, wallet, create, clean, closeAll, place, stage };
}
