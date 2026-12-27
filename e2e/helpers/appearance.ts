import type { Page } from '@playwright/test';

export const APPEARANCE_ROUTES = [
  '/',
  '/units',
  '/compendium',
  '/compendium/units',
  '/compendium/equipment',
  '/compendium/rules',
  '/gameplay',
  '/gameplay/campaigns',
  '/gameplay/forces',
  '/gameplay/pilots',
  '/gameplay/encounters',
  '/gameplay/quick',
  '/gameplay/games',
  '/multiplayer',
  '/contacts',
  '/shared',
  '/share',
  '/compare',
  '/replay-library',
  '/audit/timeline',
];

export async function savedAppearance(page: Page) {
  return page.evaluate(
    () => JSON.parse(localStorage.getItem('mekstation-appearance')!).state,
  );
}

export async function paletteSurface(page: Page) {
  return page
    .locator('body')
    .evaluate((body) =>
      getComputedStyle(body).getPropertyValue('--surface-base').trim(),
    );
}
