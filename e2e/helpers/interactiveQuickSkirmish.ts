/** Shared UI setup for command, movement and targeting journeys.
 * @spec openspec/specs/tactical-map-interface/spec.md
 */
import { expect, type Page } from '@playwright/test';

export async function startInteractiveQuickSkirmish(
  page: Page,
  unitNames: readonly RegExp[] = [/Atlas AS7-D/i, /Marauder MAD-3R/i],
): Promise<void> {
  await page.goto('/gameplay/quick', { waitUntil: 'domcontentloaded' });
  await expect(page).toHaveURL(/\/gameplay\/quick/);

  const startQuickGame = page.getByRole('button', {
    name: /start quick game/i,
  });
  if (await startQuickGame.isVisible().catch(() => false)) {
    await startQuickGame.click();
  }

  await expect(
    page.getByRole('heading', { name: /select your units/i }),
  ).toBeVisible();
  for (const name of unitNames) {
    await page.getByRole('button', { name }).click();
  }
  await page.getByTestId('next-step-btn').click();

  await expect(
    page.getByRole('heading', { name: /configure scenario/i }),
  ).toBeVisible();
  await page.getByTestId('generate-scenario-btn').click();
  await expect(page.getByTestId('interactive-skirmish-btn')).toBeEnabled({
    timeout: 20_000,
  });
  await page.getByTestId('interactive-skirmish-btn').click();

  await page.waitForURL(/\/gameplay\/games\/[^/?]+$/, { timeout: 30_000 });
  await expect(page.getByTestId('game-session')).toBeVisible({
    timeout: 20_000,
  });
  await expect(page.getByTestId('tactical-action-dock')).toBeVisible();
}
