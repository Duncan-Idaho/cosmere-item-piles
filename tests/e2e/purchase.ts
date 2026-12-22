// La fenêtre d'achat chez le marchand, en joueur, à la souris : gestes et lecture communs aux essais.
import type { Page } from '@playwright/test';
import { openFromDirectory, type World } from './world';

/* eslint-disable @typescript-eslint/no-explicit-any -- globales de Foundry dans la page. */

export const MERCHANT = '[id^="item-pile-merchant-"]';
export const DIALOG = '[id^="item-pile-buy-item-dialog-"]';
export const PAYMENT = `${DIALOG} .cosmere-item-piles-payment`;

export const nbsp = (text: string) => text.replace(/\u00a0/g, ' ').trim();

/** La fenêtre du module : lignes données et rendues (« n nom (valeur) »). */
export async function announced(page: Page) {
  await page.locator(PAYMENT).waitFor();
  const column = async (child: number) => {
    const texts = await page.locator(`${PAYMENT} > :nth-child(${child}) span`).allTextContents();
    return texts
      .map(nbsp)
      .map((text) => /^(\d+) (.+) \((.+)\)$/.exec(text))
      .filter((match) => match !== null)
      .map(([, quantity, name]) => ({ quantity: Number(quantity), name: name! }));
  };
  return { given: await column(3), change: await column(4) };
}

/** Le porte-monnaie attendu après le paiement annoncé. */
export function expected(
  before: Record<string, number>,
  { given, change }: Awaited<ReturnType<typeof announced>>,
) {
  const counts = { ...before };
  for (const { name, quantity } of given) counts[name] = (counts[name] ?? 0) - quantity;
  for (const { name, quantity } of change) counts[name] = (counts[name] ?? 0) + quantity;
  return Object.fromEntries(Object.entries(counts).filter(([, quantity]) => quantity));
}

/** Attend que le joueur ait reçu le premier tirage des monnaies du marchand. */
async function drawn(page: Page, merchant: string) {
  await page.waitForFunction(
    (id) =>
      Array.isArray(
        (window as any).game.actors.get(id).flags['item-piles'].data.overrideCurrencies,
      ),
    merchant,
  );
}

/**
 * Ouvre le marchand et la fenêtre d'achat de son objet, en cliquant dès que le marchand est affiché,
 * donc peut-être avant que son premier tirage des monnaies n'arrive : la fenêtre doit le suivre.
 */
export async function openPurchase(world: World, merchant: string) {
  const { page } = world.player;
  await openFromDirectory(page, merchant);
  await page.locator(`${MERCHANT} .price-container small`).first().waitFor();
  await page.click(`${MERCHANT} .sidebar-buttons span:has-text("Buy")`);
  await page.locator(DIALOG).waitFor();
  await drawn(page, merchant);
  return page;
}

export const confirm = (page: Page) => page.click(`${DIALOG} footer button:first-child`);
