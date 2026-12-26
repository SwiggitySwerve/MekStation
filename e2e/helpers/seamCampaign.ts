/**
 * Shared roster-materialization-handoff helpers for the seam (b) trust
 * anchor journeys (W2 groups 3 and 4 — `add-seam-trust-anchor-journeys`).
 *
 * These compose the action primitives in `./campaignFlow` and add the
 * seam-specific pieces those primitives do not provide: unique-per-run campaign
 * naming, selecting the FULL available roster (not a count capped at
 * `CAMPAIGN_ROSTER_SIZE`), a bare launch-to-pre-battle step that does not
 * assume a fixed selection count, and teardown for the two new
 * server-persisted row types (forces, encounters) the handoff anchor
 * materializes.
 */

import { expect, request, type Page } from '@playwright/test';

import {
  acceptContractAndOpenLaunch,
  createCampaignViaWizard,
  submitCampaignWizard,
  type CampaignFlowRecorder,
  type CampaignResult,
} from './campaignFlow';
import { assertNoMekStationLoading } from './wait';

/**
 * Minimal `CampaignFlowRecorder` for hard-assertion trust anchors: no
 * screenshot/console-buffer capture (that machinery belongs to the
 * capture-tolerant `WalkthroughRecorder` audit journeys use — design D5
 * forbids mixing capture-tolerant recording into an anchor). Just runs the
 * action against the bound page and returns an incrementing step index so
 * the shared `campaignFlow.ts` primitives (which expect a recorder) work
 * completely unmodified.
 */
export function createSilentStepRecorder(page: Page): CampaignFlowRecorder {
  let stepIndex = 0;
  return {
    async step(_title, action) {
      stepIndex += 1;
      await action(page);
      return stepIndex;
    },
  };
}

export interface SeamCampaignOptions {
  readonly namePrefix?: string;
  readonly description?: string;
  readonly rosterSize?: number;
}

/**
 * Create a campaign through the wizard with a unique `Date.now()`-suffixed
 * name — mirrors the uniquing pattern already used by
 * `campaignSeeders.ts:163` (`E2E Career Pilot ${Date.now()}`) so parallel
 * and repeated local runs never collide on campaign name.
 */
export async function createUniqueSeamCampaign(
  page: Page,
  options: SeamCampaignOptions = {},
): Promise<CampaignResult> {
  const recorder = createSilentStepRecorder(page);
  const namePrefix = options.namePrefix ?? 'Seam Roster Handoff';
  return createCampaignViaWizard(recorder, page, {
    name: `${namePrefix} ${Date.now()}`,
    description:
      options.description ??
      'Seam trust anchor campaign (roster materialization handoff)',
    rosterSize: options.rosterSize,
  });
}

/**
 * Click the FIRST available `add-unit-*` wizard template button twice —
 * guaranteeing two roster units share one canonical `unitRef` — plus one
 * click each on the next `extraTemplates` distinct templates and one on the
 * saved design named `savedDesign`, then add and assign one pilot per unit. Returns the total unit count added.
 *
 * WHY not `createCampaignViaWizard`'s own roster step (design D3's
 * mirrored-ref requirement, W2 group 4): that step cycles
 * `addUnitButtons.nth(index % availableUnitButtons)` for `rosterSize`
 * clicks, so a repeated `unitRef` only appears once `rosterSize` exceeds
 * the wizard's template count (4, `CreateCampaignPage.RosterStep.tsx`).
 * But the launch page ticks only the first 4 units
 * (`PRESELECTED_UNITS`, `missionReadinessProjection.ts`), so the
 * wraparound duplicate of a 5-unit roster would stay home. Explicitly
 * clicking one template twice keeps the whole roster ticked while still
 * guaranteeing the mirrored pair, "under the journey's own control"
 * (design D3) rather than depending on roster size arithmetic.
 */
export async function addMirroredCanonicalRefRosterUnits(
  page: Page,
  extraTemplates = 0,
  savedDesign?: string,
): Promise<number> {
  const addUnitButtons = page.locator('[data-testid^="add-unit-"]');
  await expect(addUnitButtons.first()).toBeVisible({ timeout: 10_000 });
  const totalUnits = 2 + extraTemplates + (savedDesign ? 1 : 0);

  // The mirrored pair: same template, distinct roster entries.
  await addUnitButtons.nth(0).click();
  await addUnitButtons.nth(0).click();
  // Any additional units are distinct templates (indices 1..extraTemplates).
  for (let index = 0; index < extraTemplates; index += 1) {
    await addUnitButtons.nth(index + 1).click();
  }
  if (savedDesign)
    await page
      .getByRole('button', { name: `Add saved design ${savedDesign}` })
      .click();

  for (let index = 0; index < totalUnits; index += 1) {
    await page.getByTestId('add-pilot-btn').click();
  }

  const unitPilotSelects = page.getByLabel(/^Assign pilot to /);
  await expect(unitPilotSelects).toHaveCount(totalUnits);
  for (let index = 0; index < totalUnits; index += 1) {
    await unitPilotSelects.nth(index).selectOption({ index: index + 1 });
  }

  return totalUnits;
}

export interface MirroredRosterCampaignOptions {
  readonly namePrefix?: string;
  readonly description?: string;
  /**
   * Distinct unit templates beyond the mirrored pair (default 0 — a
   * minimal 2-unit roster, both sharing one canonical `unitRef`, well
   * inside the 4-unit mission-readiness launch cap).
   */
  readonly extraTemplates?: number;
  /** Name of a design in the library that joins as the last unit. */
  readonly savedDesign?: string;
}

/**
 * Drive the campaign wizard through to a submitted campaign whose roster
 * fields a mirrored-canonical-ref pair (design D3), inlining the wizard's
 * navigation steps (`e2e/helpers/campaignFlow.ts`'s
 * `createCampaignViaWizard`) but swapping the generic round-robin
 * roster-add step for `addMirroredCanonicalRefRosterUnits` — kept local
 * to this seam-anchor helper module rather than parameterizing the
 * shared `createCampaignViaWizard` (design D2 boundary: seam-anchor
 * helpers stay self-contained, never reshaping journey helpers other
 * specs depend on).
 */
export async function createUniqueSeamCampaignWithMirroredRoster(
  page: Page,
  options: MirroredRosterCampaignOptions = {},
): Promise<CampaignResult> {
  const namePrefix = options.namePrefix ?? 'Seam Fresh Construction';
  const name = `${namePrefix} ${Date.now()}`;
  const description =
    options.description ??
    'Seam trust anchor campaign (mirrored canonical unitRef roster)';

  await page.goto('/gameplay/campaigns');
  await expect(page.getByTestId('create-campaign-btn')).toBeVisible({
    timeout: 20_000,
  });
  await assertNoMekStationLoading(page);

  await page.getByTestId('create-campaign-btn').click();
  await expect(page.getByTestId('campaign-name-input')).toBeVisible({
    timeout: 20_000,
  });

  await page.getByTestId('campaign-name-input').fill(name);
  await page.getByTestId('campaign-description-input').fill(description);
  await page.getByTestId('wizard-next-btn').click();
  await expect(
    page.getByRole('heading', { name: 'Campaign Type' }),
  ).toBeVisible();

  await page.getByTestId('wizard-next-btn').click();
  await expect(
    page.getByRole('heading', { name: 'Campaign Preset' }),
  ).toBeVisible();

  await page.getByTestId('wizard-next-btn').click();
  await expect(
    page.getByRole('heading', { name: 'Configure Roster' }),
  ).toBeVisible();

  await addMirroredCanonicalRefRosterUnits(
    page,
    options.extraTemplates ?? 0,
    options.savedDesign,
  );

  await page.getByTestId('wizard-next-btn').click();
  await expect(
    page.getByRole('heading', { name: 'Review Campaign' }),
  ).toBeVisible();

  await submitCampaignWizard(page);
  await expect(page.getByTestId('campaign-save-status-card')).toBeVisible({
    timeout: 20_000,
  });
  await assertNoMekStationLoading(page);

  return {
    campaignId: campaignIdFromUrl(page),
    campaignUrl: page.url(),
  };
}

function campaignIdFromUrl(page: Page): string {
  const match = page.url().match(/\/gameplay\/campaigns\/([^/?#]+)/);
  if (!match) {
    throw new Error(`Could not read campaign id from ${page.url()}`);
  }
  return decodeURIComponent(match[1]);
}

/** Accept the first contract and open the mission launch briefing. */
export async function openSeamMissionLaunchBriefing(
  page: Page,
  campaignId: string,
): Promise<void> {
  const recorder = createSilentStepRecorder(page);
  await acceptContractAndOpenLaunch(recorder, page, { campaignId });
}

/**
 * Check EVERY enabled, unchecked roster unit in the mission readiness
 * panel — never a capped count — so the anchor's rendered/API counts are
 * asserted against the roster's actual size, not an assumed literal.
 * Returns the number of units left selected afterward.
 */
export async function selectAllRosterUnits(page: Page): Promise<number> {
  await expect(page.getByTestId('mission-readiness-panel')).toBeVisible({
    timeout: 20_000,
  });
  const checkboxes = page
    .getByTestId('mission-readiness-panel')
    .locator('input[type="checkbox"]');
  const count = await checkboxes.count();
  for (let index = 0; index < count; index += 1) {
    const checkbox = checkboxes.nth(index);
    if ((await checkbox.isEnabled()) && !(await checkbox.isChecked())) {
      await checkbox.check();
    }
  }

  let selected = 0;
  for (let index = 0; index < count; index += 1) {
    if (await checkboxes.nth(index).isChecked()) {
      selected += 1;
    }
  }
  return selected;
}

export interface SeamLaunchResult {
  readonly encounterId: string;
  readonly preBattleUrl: string;
}

/**
 * Click the launch control and land on the pre-battle route. Assumes the
 * roster selection (e.g. `selectAllRosterUnits`) has already run — mirrors
 * the launch-click half of `campaignFlow.ts`'s `launchMissionToPreBattle`
 * without the capped-count selection baked in.
 */
export async function launchSelectedRosterToPreBattle(
  page: Page,
): Promise<SeamLaunchResult> {
  await page.getByTestId('launch-mission-direct').click();
  await expect(page).toHaveURL(/\/gameplay\/encounters\/[^/]+\/pre-battle/, {
    timeout: 30_000,
  });
  await expect(page.getByTestId('pre-battle-page')).toBeVisible({
    timeout: 20_000,
  });

  return {
    encounterId: encounterIdFromUrl(page),
    preBattleUrl: page.url(),
  };
}

/**
 * The units both forces of a launched encounter hold. The player's side must
 * be the `playerUnits` sent. The enemy is drawn by Battle Value with the
 * campaign's id in the seed, so a new campaign meets one, two or more units.
 */
export async function launchedForces(
  page: Page,
  encounterId: string,
  playerUnits: number,
): Promise<{ readonly forceIds: readonly string[]; readonly units: number }> {
  const read = async <T>(path: string): Promise<T> => {
    const response = await page.request.get(path);
    expect(
      response.ok(),
      `GET ${path} returned ${response.status()}`,
    ).toBeTruthy();
    return (await response.json()) as T;
  };
  const { encounter } = await read<{
    readonly encounter: Record<
      'playerForce' | 'opponentForce',
      { readonly forceId: string }
    >;
  }>(`/api/encounters/${encodeURIComponent(encounterId)}`);
  const forceIds = [
    encounter.playerForce.forceId,
    encounter.opponentForce.forceId,
  ];
  const [player, enemy] = await Promise.all(
    forceIds.map(async (id) => {
      const { force } = await read<{
        readonly force: {
          readonly assignments: readonly { readonly unitId: string | null }[];
        };
      }>(`/api/forces/${encodeURIComponent(id)}`);
      return force.assignments.filter(({ unitId }) => unitId).length;
    }),
  );
  expect(player, 'every selected unit is in the launched force').toBe(
    playerUnits,
  );
  expect(enemy, 'the battle has an enemy').toBeGreaterThan(0);
  return { forceIds, units: player + enemy };
}

/** Gives the encounter an enemy of one vehicle with a platoon inside it. */
export async function putEnemyTroopsAboard(
  page: Page,
  encounterId: string,
): Promise<{ readonly forceId: string }> {
  const send = async <T>(
    method: 'post' | 'put' | 'patch',
    path: string,
    data: object,
  ): Promise<T> => {
    const response = await page.request[method](path, { data });
    expect(
      response.ok(),
      `${method} ${path}: ${await response.text()}`,
    ).toBeTruthy();
    return (await response.json()) as T;
  };
  const { force } = await send<{
    readonly force: {
      readonly id: string;
      readonly assignments: readonly { readonly id: string }[];
    };
  }>('post', '/api/forces', {
    name: 'Mounted Platoon',
    forceType: 'lance',
    units: [
      { unitId: 'vehicles:heavy-wheeled-apc' },
      { unitId: 'infantry:foot-platoon-laser' },
    ],
  });
  const path = `/api/encounters/${encodeURIComponent(encounterId)}`;
  await send('put', `${path}/opponent-force`, { forceId: force.id });
  const [vehicle, platoon] = force.assignments;
  await send('patch', path, {
    mapConfig: { aboard: { [platoon.id]: vehicle.id } },
  });
  return { forceId: force.id };
}

function encounterIdFromUrl(page: Page): string {
  const match = page
    .url()
    .match(/\/gameplay\/encounters\/([^/?#]+)(?:\/pre-battle)?/);
  if (!match) {
    throw new Error(`Could not read encounter id from ${page.url()}`);
  }
  return decodeURIComponent(match[1]);
}

/**
 * Mutable id trackers for rows a seam journey materializes through the live
 * API — module-level sets the caller adds to as ids become known, then
 * hands to `deleteSeamMaterializedRows` in `test.afterAll`.
 */
export interface SeamMaterializedRowIds {
  readonly campaignIds: Set<string>;
  readonly encounterIds: Set<string>;
  readonly forceIds: Set<string>;
}

export function createSeamMaterializedRowTracker(): SeamMaterializedRowIds {
  return {
    campaignIds: new Set<string>(),
    encounterIds: new Set<string>(),
    forceIds: new Set<string>(),
  };
}

/**
 * A standalone context outlives the page fixtures in afterAll. Remove the
 * source forces first, then encounters and campaigns. A launched encounter
 * with a stored battle keeps its session link until the battle finishes.
 * Report all failures after attempting every tracked row.
 */
export async function deleteSeamMaterializedRows(
  tracker: SeamMaterializedRowIds,
  baseURL: string,
): Promise<void> {
  const ctx = await request.newContext({ baseURL });
  const failures: string[] = [];
  try {
    for (const [resource, ids] of [
      ['forces', tracker.forceIds],
      ['encounters', tracker.encounterIds],
      ['campaigns', tracker.campaignIds],
    ] as const) {
      for (const id of ids) {
        const path = `/api/${resource}/${encodeURIComponent(id)}`;
        try {
          const response = await ctx.delete(path);
          if (!response.ok())
            failures.push(`DELETE ${path} returned ${response.status()}`);
        } catch (error) {
          failures.push(`DELETE ${path} failed with ${String(error)}`);
        }
      }
    }
  } finally {
    await ctx.dispose();
  }
  if (failures.length) throw new Error(failures.join('\n'));
}
