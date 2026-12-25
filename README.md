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

Work in progress. The module (Foundry 13 and 14, system 3.x), tried in a test instance, does this:

- item piles accept only physical items (weapons, armor, equipment, loot), taken from the system rather than a fixed
  list;
- prices and quantities read from the system's item data;
- currencies taken from the system's currency registry (spheres for Stormlight, the right coins for Mistborn), with a
  world setting for the GM when several are possible (automatic by default: the currency the world's money items
  use most);
- prices shown as a value ("150 mk", "12 mk 2 cp") in the merchant list, the trade window and the chat, not in the
  name of a particular gem; prices round up to the smallest coin;
- realistic coins in merchant trades: the payer hands over the fewest coins (exact amount when sensible, otherwise a
  larger coin rather than a pile of small ones), change comes back in the largest coins, and coins of equal value come
  in random colours, drawn in advance so that the trade window shows exactly the coins exchanged;
- optional (world setting, off by default): a merchant with limited currencies only gives back the coins it owns; when
  it cannot give all the change, the trade window warns the buyer of the exact loss before they confirm;
- amounts written as text (roll table results, GM macros calling `addCurrencies`, `removeCurrencies`…) name each coin
  by its value: `2 × 5 mk` is two coins of 5 mk, spaces and case ignored. Coins of equal value are told apart by the
  item name, as listed in Item Piles' currency settings (`3 × 5 mk-<item name>`); the value alone picks the first of
  them. Removing, transferring or paying an amount counts its value, paid with whatever coins the actor has;
- a sphere changer in every merchant window (Stormlight): players swap their whole purse at equal value, for the most
  diamonds or for the fewest spheres. The window shows exactly what changes hands before they confirm. The merchant's
  own spheres are the limit: when they fall short, it offers the largest exchange possible, never at a loss;
- dun spheres, when the Stormlight Handbook module registers their currency (nothing changes without it). A dun sphere is
  the system's sphere, same name, with its price currency set to dun; it never stacks with infused ones:
  - merchants accept them at full value, players spend them first, and change comes back infused;
  - players can swap them for the same ones, infused, in the sphere changer; its other choices infuse them too;
  - a GM can give a merchant a fee on dun spheres (button in the merchant window, 0% by default), kept in exchanges and
    payments alike. Players then pay with infused spheres first; dun ones only complete the payment, worth their value
    minus the fee, with change in dun. The windows show what the fee costs before they confirm, and the sphere changer
    can leave dun spheres alone;
- opening a pile from the sidebar shows the Item Piles window instead of the actor sheet.

### Foundry 14

The module installs on Foundry 13 and 14. It was tried on Foundry 14.371 with a port of the system to Foundry 14
(3.2.0.1), with and without the official handbooks. No published release of the system declares Foundry 14 yet (3.2.0
stops at 13): until one does, Foundry 14 is of no use to most players.

## Installation

In Foundry, *Install Module*, then paste this manifest URL:

`https://github.com/Duncan-Idaho/cosmere-item-piles/releases/latest/download/module.json`

To install a specific version instead, use the manifest URL of its tag, for example
`https://github.com/Duncan-Idaho/cosmere-item-piles/releases/download/v0.1.3/module.json`. Foundry's update check
offers the latest release in both cases.

Requires Item Piles (3.3.4 or later) and the Cosmere RPG system (3.0.0 or later).

## Development

```
npm ci
npm run build      # the module, in dist/
npm run typecheck
npm run lint
npm test           # Vitest, also in CI
npm run test:contract   # against the pinned Item Piles sources, also in CI
npm run test:e2e   # in game, only on a machine that runs the author's test bench service: CLAUDE.md (in French)
```
