/** Letting a new device into a battle from the two sides of the home connection. */
import { expect, type Locator, type Page } from '@playwright/test';

import { createMatch } from './createMatch';
import { captureMatchCreation, markReady } from './gmTwoPlayerMatchFlow';
import { openDoor } from './homeDoor';

export const HOME_PASSWORD = 'HomeDoorPassword123!';

export async function hostHomeLobby(host: Page) {
  await host.goto('/multiplayer');
  await host.getByLabel('Vault Password').fill(HOME_PASSWORD);
  await host.getByLabel('Display name').fill('Dana');
  const { match } = await captureMatchCreation(host, () => createMatch(host));
  await host.waitForURL(/\/multiplayer\/lobby\/[A-Z0-9]+$/);
  return { match, door: await openDoor(host) };
}

export async function launchHomeBattle(host: Page, game: Page) {
  await markReady(host, 'alpha-1');
  await markReady(game, 'bravo-1');
  await host.getByRole('button', { name: 'Launch match' }).click();
  for (const page of [host, game])
    await expect(page.getByTestId('networked-game-surface')).toBeVisible({
      timeout: 60_000,
    });
}

/** Check both displays before the host makes a decision. */
export async function matchingRequest(
  host: Page,
  name: string,
  guestWord: Locator,
) {
  await expect(guestWord).toHaveText(/\S+/, { timeout: 20_000 });
  const word = (await guestWord.innerText()).trim();
  const request = host
    .getByTestId('home-door-request')
    .filter({ hasText: name });
  await expect(request.getByTestId('home-door-check-word')).toHaveText(word);
  return request;
}
