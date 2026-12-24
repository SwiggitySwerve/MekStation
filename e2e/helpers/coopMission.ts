/** Steps a host takes to put a co-op mission on, shared by its specs. */
import { expect, type APIRequestContext, type Page } from '@playwright/test';

export const HOST_PASSWORD = 'HostPassword123!';

export async function seedIdentity(
  request: APIRequestContext,
  displayName: string,
  password: string,
): Promise<void> {
  const response = await request.post('/api/e2e/vault-identity', {
    headers: {
      'x-playwright-e2e-run-id': process.env.PLAYWRIGHT_E2E_RUN_ID ?? '',
    },
    data: { displayName, password },
  });
  expect(response.status(), await response.text()).toBe(201);
}

export async function addSecondForce(
  page: Page,
  campaignId: string,
): Promise<void> {
  await page.goto(`/gameplay/campaigns/${campaignId}/forces`);
  await page.getByLabel('New Force Name').fill('Second Lance');
  await page.getByRole('button', { name: 'Add Force' }).click();
  const unitForce = page.locator('[data-testid^="unit-force-"]').first();
  await unitForce.selectOption({ label: 'Second Lance' });
  await expect(unitForce).toBeEnabled();
}

export async function hostSession(
  page: Page,
  campaignId: string,
): Promise<string> {
  await page.goto(`/gameplay/campaigns/${campaignId}`);
  await page.getByRole('button', { name: 'Host Co-op Session' }).click();
  await page.getByLabel('Vault Password').fill(HOST_PASSWORD);
  const created = page.waitForResponse(
    (response) =>
      response.url().endsWith('/api/multiplayer/matches') &&
      response.request().method() === 'POST',
  );
  await page.getByTestId('host-coop-session-confirm').click();
  const body = (await (await created).json()) as {
    readonly roomCode?: string;
    readonly meta?: { readonly roomCode?: string };
  };
  const room = body.roomCode ?? body.meta?.roomCode;
  if (!room) throw new Error('The session has no room code');
  return room;
}
