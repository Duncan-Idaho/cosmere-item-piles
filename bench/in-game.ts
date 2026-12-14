// Les outils posés dans la page du jeu (`window.banc`). La fonction `install` est envoyée telle quelle
// au navigateur : elle ne dépend de rien hors d'elle. Les objets et acteurs créés portent le préfixe
// `Banc auto`, pour être supprimés au passage suivant.

/* eslint-disable @typescript-eslint/no-explicit-any -- globales de Foundry et d'Item Piles. */

export const PREFIX = 'Banc auto';

export interface Coin {
  uuid: string;
  name: string;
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
      const item = await w.fromUuid(currency.data.uuid);
      list.push({
        uuid: currency.data.uuid,
        name: item.name,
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
        .filter((item: any) => item.name === coin.name && item.system.isMoney)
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
      const data = (await w.fromUuid(uuid)).toObject();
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

  const clean = async () => {
    const scene = game.scenes.active;
    const tokens = scene?.tokens
      .filter((t: any) => t.name.startsWith(prefix))
      .map((t: any) => t.id);
    if (tokens?.length) await scene.deleteEmbeddedDocuments('Token', tokens);
    for (const collection of [game.actors, game.tables]) {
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

  w.banc = { coinList, wallet, create, clean, closeAll };
}
