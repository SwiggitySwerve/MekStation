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

interface VaultBattleRecord {
  readonly matchId: string;
  readonly campaignId: string;
  readonly contractId: string | null;
  readonly scenarioId: string | null;
  readonly appliedOn: string;
  readonly kills: number;
  readonly damageDealt: number;
  readonly damageReceived: number;
  readonly survived: boolean;
  readonly result: 'victory' | 'defeat' | 'draw';
}

/** Write a pilot's vault awards and battle records in one PUT. */
async function putVault(
  request: APIRequestContext,
  pilotId: string,
  vault: {
    readonly awards: readonly VaultAward[];
    readonly battleRecords: readonly VaultBattleRecord[];
  },
): Promise<void> {
  const response = await request.put(
    `/api/pilots/${encodeURIComponent(pilotId)}`,
    { data: vault },
  );
  expect(response.status()).toBe(200);
}

function battleRecord(
  matchId: string,
  result: VaultBattleRecord['result'],
  appliedOn: string,
): VaultBattleRecord {
  return {
    matchId,
    campaignId: 'e2e-awards',
    contractId: null,
    scenarioId: null,
    appliedOn,
    kills: 1,
    damageDealt: 40,
    damageReceived: 10,
    survived: true,
    result,
  };
}

/** A pilot with one award and two campaign battles: 2 kills, 1-1. */
async function createRecordedPilot(
  request: APIRequestContext,
  name: string,
): Promise<string> {
  const pilotId = await createPilot(request, name);
  await putVault(request, pilotId, {
    awards: [vaultAward('first-blood')],
    battleRecords: [
      battleRecord('e2e-match-1', 'victory', '3025-01-02T00:00:00.000Z'),
      battleRecord('e2e-match-2', 'defeat', '3025-01-05T00:00:00.000Z'),
    ],
  });
  return pilotId;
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

    test('battle records saved through the pilot API drive career stats, career progress and the header ribbon', async ({
      page,
    }) => {
      const pilotId = await createRecordedPilot(
        page.request,
        'Career Record Pilot',
      );

      // The records reached SQLite, not just the response.
      const saved = await page.request.get(
        `/api/pilots/${encodeURIComponent(pilotId)}`,
      );
      const savedBody = (await saved.json()) as {
        pilot?: { battleRecords?: VaultBattleRecord[] };
      };
      expect(
        (savedBody.pilot?.battleRecords ?? []).map((record) => record.matchId),
      ).toEqual(['e2e-match-1', 'e2e-match-2']);

      await openPilotOverview(page, pilotId);

      await expect(
        page.getByRole('heading', { name: 'Career Award Progress' }),
      ).toBeVisible();
      const stat = (label: string) =>
        page.getByText(label, { exact: true }).locator('..');
      await expect(stat('Missions')).toHaveText('Missions2');
      await expect(stat('Victories')).toHaveText('Victories1');
      await expect(stat('Defeats')).toHaveText('Defeats1');
      await expect(stat('Win Rate')).toHaveText('Win Rate50%');
      await expect(stat('Total Kills')).toHaveText('Total Kills2');

      // The header ribbon opens the award's detail.
      await page
        .getByRole('button', { name: 'First Blood', exact: true })
        .click();
      await expect(
        page.getByRole('heading', { name: 'First Blood' }),
      ).toBeVisible();
      await expect(page.getByText('Award Earned')).toBeVisible();
    });

    test('the pilot list card shows the award ribbon and missions and kills from the battle records', async ({
      page,
    }) => {
      const pilotId = await createRecordedPilot(
        page.request,
        'Roster Record Pilot',
      );

      await page.goto('/gameplay/pilots');
      await waitForHydration(page);
      await page
        .getByPlaceholder('Search by name, callsign, or affiliation...')
        .fill('Roster Record Pilot');

      const card = page.locator(
        `a[href="/gameplay/pilots/${encodeURIComponent(pilotId)}"]`,
      );
      await expect(card).toBeVisible({ timeout: 15000 });
      await expect(card.locator('[title="First Blood"]')).toBeVisible();
      await expect(card.getByText('2 missions', { exact: true })).toBeVisible();
      await expect(card.getByText('2 kills', { exact: true })).toBeVisible();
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
