/**
 * Awards System E2E Tests
 *
 * The pilot vault (`IPilot.awards`, SQLite through `/api/pilots`) is the one
 * award record (row 2.3.13). These tests seed awards the way production
 * stores them, through the pilot API, and check the pilot page shows them.
 * One entry per awardId; `timesEarned` counts repeats.
 *
 * @spec openspec/changes/add-comprehensive-e2e-tests/tasks.md - Section 12
 * @tags @awards @gameplay
 */

import {
  test,
  expect,
  type APIRequestContext,
  type Page,
} from '@playwright/test';

// =============================================================================
// Test Configuration
// =============================================================================

test.setTimeout(30000);

// Helper to wait for page hydration
async function waitForHydration(page: Page): Promise<void> {
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(500);
}

// =============================================================================
// Pilot API Fixtures
// =============================================================================

interface VaultAward {
  readonly awardId: string;
  readonly earnedAt: string;
  readonly context: { readonly campaignId?: string };
  readonly timesEarned: number;
}

const createdPilotIds = new Set<string>();

/** Create a persistent pilot through `POST /api/pilots`. */
async function createPilot(
  request: APIRequestContext,
  name: string,
): Promise<string> {
  const response = await request.post('/api/pilots', {
    data: {
      mode: 'template',
      template: 'veteran',
      identity: { name, callsign: 'AWARDS' },
    },
  });
  expect(response.status()).toBe(201);
  const body = (await response.json()) as {
    id?: string;
    pilot?: { id?: string };
  };
  const pilotId = body.pilot?.id ?? body.id;
  if (!pilotId) {
    throw new Error('POST /api/pilots returned no pilot id');
  }
  createdPilotIds.add(pilotId);
  return pilotId;
}

/** Write a pilot's vault awards through `PUT /api/pilots/:id`. */
async function putAwards(
  request: APIRequestContext,
  pilotId: string,
  awards: readonly VaultAward[],
): Promise<void> {
  const response = await request.put(
    `/api/pilots/${encodeURIComponent(pilotId)}`,
    { data: { awards } },
  );
  expect(response.status()).toBe(200);
}

function vaultAward(awardId: string, timesEarned = 1): VaultAward {
  return {
    awardId,
    earnedAt: '2026-12-01T00:00:00.000Z',
    context: { campaignId: 'e2e-awards' },
    timesEarned,
  };
}

async function openPilotOverview(page: Page, pilotId: string): Promise<void> {
  await page.goto(`/gameplay/pilots/${encodeURIComponent(pilotId)}`);
  await waitForHydration(page);
  await expect(page.getByRole('heading', { name: 'Awards' })).toBeVisible({
    timeout: 15000,
  });
}

test.afterAll(async ({ playwright }, testInfo) => {
  if (createdPilotIds.size === 0) return;
  const baseURL = testInfo.project.use.baseURL ?? 'http://localhost:3600';
  const ctx = await playwright.request.newContext({ baseURL });
  try {
    for (const pilotId of Array.from(createdPilotIds)) {
      await ctx.delete(`/api/pilots/${encodeURIComponent(pilotId)}`);
      createdPilotIds.delete(pilotId);
    }
  } finally {
    await ctx.dispose();
  }
});

// =============================================================================
// Vault Awards on the Pilot Page
// =============================================================================

test.describe(
  'Awards From the Pilot Vault @awards @gameplay',
  { tag: ['@subsystem:experience'] },
  () => {
    test('vault awards saved through the pilot API show on the pilot page', async ({
      page,
    }) => {
      const pilotId = await createPilot(page.request, 'Vault Award Pilot');
      await putAwards(page.request, pilotId, [
        vaultAward('first-blood'),
        vaultAward('warrior', 3),
      ]);

      // The award row reached SQLite, not just the response.
      const saved = await page.request.get(
        `/api/pilots/${encodeURIComponent(pilotId)}`,
      );
      const savedBody = (await saved.json()) as {
        pilot?: { awards?: VaultAward[] };
      };
      expect(
        (savedBody.pilot?.awards ?? []).map((award) => award.awardId),
      ).toEqual(['first-blood', 'warrior']);

      await openPilotOverview(page, pilotId);

      await expect(page.getByText(/^2 of \d+ earned$/)).toBeVisible();
      await expect(
        page.getByText('First Blood', { exact: true }),
      ).toBeVisible();
      await expect(page.getByText('Warrior', { exact: true })).toBeVisible();
    });

    test('a stacked vault award shows its times earned in the detail modal', async ({
      page,
    }) => {
      const pilotId = await createPilot(page.request, 'Stacked Award Pilot');
      await putAwards(page.request, pilotId, [vaultAward('warrior', 3)]);

      await openPilotOverview(page, pilotId);
      await expect(page.getByText(/^1 of \d+ earned$/)).toBeVisible();

      await page.getByText('Warrior', { exact: true }).click();

      await expect(
        page.getByRole('heading', { name: 'Warrior' }),
      ).toBeVisible();
      await expect(page.getByText('Award Earned')).toBeVisible();
      await expect(page.getByText('x3', { exact: true })).toBeVisible();
    });

    test('a pilot with no vault awards shows none earned', async ({ page }) => {
      const pilotId = await createPilot(page.request, 'No Award Pilot');

      await openPilotOverview(page, pilotId);

      await expect(page.getByText(/^0 of \d+ earned$/)).toBeVisible();
      await expect(page.getByText('First Blood', { exact: true })).toHaveCount(
        0,
      );
    });
  },
);

// =============================================================================
// Award UI Tests
// =============================================================================

test.describe(
  'Awards UI @awards @gameplay',
  { tag: ['@subsystem:experience'] },
  () => {
    test('pilots list page loads', async ({ page }) => {
      await page.goto('/gameplay/pilots');
      await waitForHydration(page);

      await expect(page).toHaveURL('/gameplay/pilots');
    });

    test('pilot create page loads', async ({ page }) => {
      await page.goto('/gameplay/pilots/create');
      await waitForHydration(page);

      await expect(page).toHaveURL('/gameplay/pilots/create');
    });
  },
);
