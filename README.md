# Cosmere Item Piles

[Item Piles](https://github.com/fantasycalendar/FoundryVTT-ItemPiles) integration for the
[Cosmere RPG](https://github.com/the-metalworks/cosmere-rpg) system (3.x) in Foundry VTT: item piles, containers and
merchants that know the system's physical items, prices and currencies.

> [!WARNING]
> **AI notice:** this module is written by an AI (Claude), under human direction.

## About this module

A personal module, shared publicly in case it helps someone else. It is written with AI assistance and developed separately: it is not affiliated with The Metalworks or with any community module, and it does not aim to replace any of them. No contributions or requests are sent to those projects.

Written from scratch for Cosmere RPG 3.x. Inspired by
[ItemPiles for Cosmere RPG](https://github.com/boxfriend/ItemPiles-Cosmere-Rpg) by Boxfriend (MIT), which targets the
2.x system. Use one or the other, not both.

Work in progress. Planned for the first version (Foundry 13, system 3.x):

- item piles accept only physical items (weapons, armor, equipment, loot), taken from the system rather than a fixed
  list;
- prices and quantities read from the system's item data;
- currencies taken from the system's currency registry (spheres for Stormlight, the right coins for Mistborn), with a
  world setting for the GM when several are possible (automatic by default: the currency the world's money items
  use most);
- opening a pile from the sidebar shows the Item Piles window instead of the actor sheet.

Foundry 14 follows once the system supports it.

## Installation

Not published yet. Once released, install it in Foundry from the manifest URL:
`https://github.com/Duncan-Idaho/cosmere-item-piles/releases/latest/download/module.json`.
Requires Item Piles (3.3.4 or later) and the Cosmere RPG system (3.0.0 or later).

## Development

```
npm ci
npm run build      # the module, in dist/
npm run typecheck
npm run lint
npm test           # Vitest, also in CI
```
