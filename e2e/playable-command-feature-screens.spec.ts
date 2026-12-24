import { expect, test, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

import {
  createTestCampaign,
  deleteCampaign,
  persistCampaignThroughDashboard,
} from './fixtures/campaign';
import {
  ATLAS_AS7_D_E2E_UNIT_ID,
  expectCanonicalAtlasCustomizerStats,
  expectCanonicalAtlasStoredConfiguration,
} from './fixtures/campaignUnits';
import { seedCampaignWithRoster } from './helpers/campaignSeeders';
import { seedLedgerCharge } from './helpers/gmLedger';
import {
  beginPlayerMovement,
  plotGroundRoute,
  readBattleDraft,
  startInteractiveQuickSkirmish,
} from './helpers/interactiveQuickSkirmish';
import {
  battleMenu,
  closeBattlePanel,
  expectBattleRoot,
  openBattleDetails,
  openOrders,
} from './helpers/sharedBattle';
import { assertNoMekStationLoading } from './helpers/wait';

interface EvidenceScreen {
  readonly file: string;
  readonly readyMarker: string;
  readonly route: string;
  readonly routeKind: 'product' | 'harness';
}

interface SeededCampaign {
  readonly campaignId: string;
  readonly initialDate: string;
  readonly startingFunds: number;
}

const evidenceDir = path.resolve(
  process.cwd(),
  process.env.MEKSTATION_COMMAND_SCREEN_EVIDENCE_DIR ??
    '.sisyphus/evidence/feature-screens/2026-06-30-playable-command-screens',
);

const expectedEvidenceFiles = [
  '01-starmap-logistics-preview.png',
  '02-starmap-logistics-after-commit.png',
  '03-mission-readiness-roster.png',
  '04-campaign-refit-customizer.png',
  '05-readiness-return-after-refit-save.png',
  '06-gm-ledger-preview.png',
  '07-gm-ledger-approved-public-private.png',
  '08-gm-ledger-guest-redacted.png',
  '09-tactical-command-map-movement.png',
  '10-networked-host-gm-authority.png',
  '11-networked-guest-public-result.png',
] as const;

test.setTimeout(180_000);
// UTC, as CI runs: the starmap shows a midnight-UTC date that crosses a clock
// change a day early in other zones.
test.use({ timezoneId: 'UTC', viewport: { width: 1440, height: 1000 } });

test.describe('playable command feature screen evidence', () => {
  test('captures hydrated product and harness command screens with manifest metadata', async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const manifestScreens: EvidenceScreen[] = [];
    prepareEvidenceDirectory();

    await captureStarmapScreens(page, manifestScreens);
    await captureMissionReadinessScreens(page, manifestScreens);
    await captureGmLedgerScreens(page, manifestScreens);
    await captureTacticalCommandScreen(page, manifestScreens);
    await captureNetworkedCommandScreens(page, manifestScreens);

    writeEvidenceManifest(manifestScreens);
    expect(manifestScreens.map((screen) => screen.file)).toEqual(
      expectedEvidenceFiles,
    );
  });
});

function prepareEvidenceDirectory(): void {
  fs.mkdirSync(evidenceDir, { recursive: true });
  for (const file of expectedEvidenceFiles) {
    fs.rmSync(path.join(evidenceDir, file), { force: true });
  }
  for (const entry of fs.readdirSync(evidenceDir, { withFileTypes: true })) {
    if (entry.isFile() && /^failure-.*\.png$/i.test(entry.name)) {
      fs.rmSync(path.join(evidenceDir, entry.name), { force: true });
    }
  }
  fs.rmSync(path.join(evidenceDir, 'command-screen-evidence.json'), {
    force: true,
  });
  // Provenance README regenerates with the manifest — never leave a stale
  // one describing a previous capture's build mode.
  fs.rmSync(path.join(evidenceDir, 'README.md'), { force: true });
}

async function captureEvidence(
  page: Page,
  manifestScreens: EvidenceScreen[],
  options: {
    readonly file: (typeof expectedEvidenceFiles)[number];
    readonly readyMarker: string;
    readonly readyLocator: ReturnType<Page['getByTestId']>;
    readonly routeKind: 'product' | 'harness';
  },
): Promise<void> {
  await expect(options.readyLocator).toBeVisible({ timeout: 20_000 });
  await assertNoMekStationLoading(page);
  await page.waitForTimeout(250);
  await page.screenshot({
    animations: 'disabled',
    fullPage: true,
    path: path.join(evidenceDir, options.file),
  });
  manifestScreens.push({
    file: options.file,
    readyMarker: options.readyMarker,
    route: page.url(),
    routeKind: options.routeKind,
  });
}

function writeEvidenceManifest(screens: readonly EvidenceScreen[]): void {
  const buildMode =
    process.env.MEKSTATION_COMMAND_SCREEN_BUILD_MODE === 'production'
      ? 'production'
      : 'development';
  const proofMode =
    process.env.MEKSTATION_COMMAND_SCREEN_PROOF_MODE ??
    (buildMode === 'production' ? 'production-signoff' : 'dev-only');
  const capturedAt = new Date().toISOString();

  fs.writeFileSync(
    path.join(evidenceDir, 'command-screen-evidence.json'),
    `${JSON.stringify(
      {
        schemaVersion: 1,
        buildMode,
        proofMode,
        capturedAt,
        captureCommand:
          'node scripts/playwright/run-playwright.mjs test --project=chromium e2e/playable-command-feature-screens.spec.ts --workers=1',
        screens,
      },
      null,
      2,
    )}\n`,
  );

  writeEvidenceProvenanceReadme(screens, buildMode, proofMode, capturedAt);
}

/**
 * Human-visible provenance beside the PNGs (re-audit H2/H3): the manifest
 * carries buildMode / proofMode / routeKind, but a reviewer browsing the
 * folder sees only screenshots — the dev-build N badge and the networked
 * harness frames read as product truth without a label at eye level. This
 * README is GENERATED from the same values the manifest records, so the
 * two cannot drift.
 */
function writeEvidenceProvenanceReadme(
  screens: readonly EvidenceScreen[],
  buildMode: 'development' | 'production',
  proofMode: string,
  capturedAt: string,
): void {
  const banner =
    buildMode === 'production'
      ? '**Production-build evidence** — captured against `npm run build` + the standalone server.'
      : '**DEV-BUILD EVIDENCE** — captured against the dev server (`next dev`); the N badge on frames is the Next.js dev indicator, not product UI. For sign-off captures run this spec through scripts/playwright/run-playwright.mjs with --prod-evidence.';
  const harnessCount = screens.filter(
    (screen) => screen.routeKind === 'harness',
  ).length;
  const lines = [
    '# Command-screen evidence provenance',
    '',
    `- Build mode: \`${buildMode}\` / proof mode: \`${proofMode}\``,
    `- Captured at: ${capturedAt}`,
    '',
    banner,
    '',
    `Harness frames below are E2E proof pages, NOT product UI (${harnessCount} of ${screens.length} screens).`,
    '',
    '| Screen | Kind |',
    '| --- | --- |',
    ...screens.map(
      (screen) =>
        `| ${screen.file} | ${
          screen.routeKind === 'harness' ? '**E2E HARNESS**' : 'product'
        } |`,
    ),
    '',
  ];
  fs.writeFileSync(path.join(evidenceDir, 'README.md'), lines.join('\n'));
}

async function waitForCampaignStoresReady(page: Page): Promise<void> {
  await page.waitForFunction(
    () => {
      const stores = (
        window as unknown as {
          __ZUSTAND_STORES__?: { campaign?: unknown; campaignRoster?: unknown };
        }
      ).__ZUSTAND_STORES__;
      return Boolean(stores?.campaign && stores.campaignRoster);
    },
    undefined,
    { timeout: 15_000 },
  );
}

async function seedTravelCampaign(page: Page): Promise<SeededCampaign> {
  await page.goto('/gameplay/campaigns');
  await waitForCampaignStoresReady(page);

  return page.evaluate(() => {
    type StoreApi = {
      getState: () => Record<string, any>;
    };
    type ExposedStore = StoreApi | (() => StoreApi);
    const resolveStore = (store: ExposedStore): StoreApi =>
      typeof (store as StoreApi).getState === 'function'
        ? (store as StoreApi)
        : (store as () => StoreApi)();

    const stores = (
      window as unknown as {
        __ZUSTAND_STORES__?: {
          campaign?: ExposedStore;
        };
      }
    ).__ZUSTAND_STORES__;

    if (!stores?.campaign) {
      throw new Error('Campaign store is not exposed');
    }

    const campaignStore = resolveStore(stores.campaign);
    const campaignState = campaignStore.getState();
    const startingFunds = 2_000_000;
    const campaignId = campaignState.createCampaign(
      'E2E Starmap Logistics Evidence',
      'Davion',
      {
        startingFunds,
        payForMaintenance: false,
        payForSalaries: false,
        unitMarketMethod: 'none',
        personnelMarketStyle: 'disabled',
        contractMarketMethod: 'none',
      },
    );
    const initialDate = '3025-01-01T00:00:00.000Z';
    campaignState.updateCampaign({
      currentDate: new Date(initialDate),
      currentSystemId: 'terra',
      updatedAt: initialDate,
    });

    return { campaignId, initialDate, startingFunds };
  });
}

async function captureStarmapScreens(
  page: Page,
  manifestScreens: EvidenceScreen[],
): Promise<void> {
  const seeded = await seedTravelCampaign(page);
  await persistCampaignThroughDashboard(page, seeded.campaignId);

  try {
    await page.goto(`/gameplay/campaigns/${seeded.campaignId}/starmap`);
    await assertNoMekStationLoading(page);
    await expect(page.getByTestId('starmap-travel-controls')).toBeVisible({
      timeout: 20_000,
    });
    const destination = page.getByRole('combobox', { name: 'Destination' });
    await destination.fill('Luthien');
    await destination.press('Enter');
    await expect(page.getByTestId('starmap-route-status')).toContainText(
      'ready',
    );
    await expect(page.getByTestId('starmap-detail-status')).toContainText(
      'Zoom',
    );
    await expect(page.getByTestId('starmap-detail-status')).not.toContainText(
      'Detail',
    );
    await expect(page.getByTestId('starmap-detail-status')).not.toContainText(
      'LOD',
    );
    await expect(page.getByTestId('starmap-annotation-legend')).toBeVisible();
    await expect(page.getByTestId('starmap-travel-preview')).not.toContainText(
      'roster-owned',
    );
    await expect(page.getByTestId('starmap-travel-preview')).not.toContainText(
      'GM time cascade',
    );
    await captureEvidence(page, manifestScreens, {
      file: '01-starmap-logistics-preview.png',
      readyLocator: page.getByTestId('starmap-route-status'),
      readyMarker: 'starmap-route-status:ready',
      routeKind: 'product',
    });

    await page.getByTestId('starmap-travel-btn').click();
    await expect(page.getByTestId('starmap-current-system')).toContainText(
      'Luthien',
    );
    await expect(page.getByTestId('starmap-arrival-date')).toContainText(
      '3025-04-09',
    );
    await expect(page.getByTestId('starmap-travel-btn')).toBeDisabled();
    await expect(page.getByTestId('starmap-travel-btn')).toContainText(
      'Approve Travel',
    );
    await expect(
      page.getByTestId('starmap-travel-action-reason'),
    ).toContainText('Luthien is already the campaign location.');
    await expect(
      page.getByTestId('starmap-travel-action-reason'),
    ).not.toContainText('destination-current-system');
    await captureEvidence(page, manifestScreens, {
      file: '02-starmap-logistics-after-commit.png',
      readyLocator: page.getByTestId('starmap-current-system'),
      readyMarker: 'starmap-current-system:Luthien',
      routeKind: 'product',
    });
  } finally {
    await deleteCampaign(page, seeded.campaignId).catch(() => undefined);
  }
}

async function captureMissionReadinessScreens(
  page: Page,
  manifestScreens: EvidenceScreen[],
): Promise<void> {
  await page.goto('/gameplay/campaigns');
  await waitForCampaignStoresReady(page);
  const seeded = await seedCampaignWithRoster(page, {
    name: 'E2E Customizer Handoff Evidence',
    missionName: 'Mission Readiness Evidence',
  });
  await expectCanonicalAtlasStoredConfiguration(page);
  await persistCampaignThroughDashboard(page, seeded.campaignId);

  try {
    await page.goto(
      `/gameplay/campaigns/${seeded.campaignId}/missions/${seeded.missionId}/launch`,
    );
    await assertNoMekStationLoading(page);
    await expect(page.getByTestId('mission-readiness-panel')).toBeVisible();
    await expect(page.locator('body')).toContainText(
      'E2E Customizer Handoff Evidence',
    );
    await expect(page.locator('body')).not.toContainText('mission-alpha');
    await expect(page.locator('body')).not.toContainText(
      'single-player mission',
    );
    await expect(page.getByTestId('mission-readiness-status')).toContainText(
      'Launch blocked',
    );
    await expect(
      page.getByTestId(
        `mission-readiness-action-${ATLAS_AS7_D_E2E_UNIT_ID}-pilot_unassigned`,
      ),
    ).toContainText('Assign pilot');
    await expect(
      page.getByTestId('mission-readiness-panel').getByRole('alert'),
    ).toContainText('No pilot assigned. Assign one before launch.');
    await expect(page.getByTestId('launch-mission-direct')).toBeDisabled();
    await captureEvidence(page, manifestScreens, {
      file: '03-mission-readiness-roster.png',
      readyLocator: page.getByTestId('mission-readiness-panel'),
      readyMarker: 'mission-readiness-panel',
      routeKind: 'product',
    });

    await page
      .getByTestId(`mission-readiness-customize-${ATLAS_AS7_D_E2E_UNIT_ID}`)
      .click();
    await expect(page).toHaveURL(/\/customizer.*returnTo=mission-readiness/);
    await assertNoMekStationLoading(page);
    await expect(page.getByTestId('campaign-refit-command-bar')).toBeVisible({
      timeout: 20_000,
    });
    await expectCanonicalAtlasCustomizerStats(page);
    await expect(page.getByTestId('campaign-refit-save')).toBeDisabled();
    await expect(page.getByTestId('campaign-refit-no-delta')).toContainText(
      'No refit order will be created',
    );
    await expect(page.getByTestId('campaign-refit-context')).toContainText(
      '3025-01-03',
    );
    await expect(page.getByTestId('campaign-refit-context')).toContainText(
      'Campaign refit limits',
    );
    await expect(page.getByTestId('campaign-refit-context')).not.toContainText(
      '3025-01-03T00:00:00.000Z',
    );
    await expect(page.getByTestId('campaign-refit-context')).not.toContainText(
      'campaign-owned-refit',
    );
    await captureEvidence(page, manifestScreens, {
      file: '04-campaign-refit-customizer.png',
      readyLocator: page.getByTestId('campaign-refit-command-bar'),
      readyMarker: 'campaign-refit-command-bar',
      routeKind: 'product',
    });

    await page.getByTestId('structure-heat-sink-decrement').click();
    await expect(page.getByTestId('campaign-refit-change-count')).toContainText(
      '1 change to this unit',
    );
    await expect(page.getByTestId('campaign-refit-save')).toBeEnabled();
    await page.getByTestId('campaign-refit-save').click();
    await expect(
      page.getByTestId('mission-readiness-refit-return-status'),
    ).toContainText('Refit order saved');
    await expect(page.getByTestId('mission-readiness-panel')).toBeVisible();
    await expect(page.getByTestId('mission-readiness-status')).toContainText(
      'Launch blocked',
    );
    await expect(
      page.getByTestId('mission-readiness-panel').getByRole('alert'),
    ).toContainText([
      'No pilot assigned. Assign one before launch.',
      'Unit is being refit and cannot deploy.',
    ]);
    await expect(page.getByTestId('launch-mission-direct')).toBeDisabled();
    await captureEvidence(page, manifestScreens, {
      file: '05-readiness-return-after-refit-save.png',
      readyLocator: page.getByTestId('mission-readiness-refit-return-status'),
      readyMarker: 'mission-readiness-refit-return-status',
      routeKind: 'product',
    });
  } finally {
    await deleteCampaign(page, seeded.campaignId).catch(() => undefined);
  }
}

async function stampGuestCoopSession(page: Page): Promise<void> {
  await page.evaluate(() => {
    type CampaignStoreApi = {
      getState: () => {
        updateCampaign: (updates: Record<string, unknown>) => void;
      };
    };
    type ExposedCampaignStore = CampaignStoreApi | (() => CampaignStoreApi);

    const stores = (
      window as unknown as {
        __ZUSTAND_STORES__?: {
          campaign?: ExposedCampaignStore;
        };
      }
    ).__ZUSTAND_STORES__;

    if (!stores?.campaign) {
      throw new Error('Campaign store not exposed');
    }

    const exposed = stores.campaign;
    const store = 'getState' in exposed ? exposed : exposed();
    store.getState().updateCampaign({
      coopSession: {
        mode: 'guest',
        roomCode: 'GUESTGM',
        hostMatchId: 'match-gm-ledger-host',
      },
    });
  });
}

async function captureGmLedgerScreens(
  page: Page,
  manifestScreens: EvidenceScreen[],
): Promise<void> {
  await page.goto('/gameplay/campaigns', { waitUntil: 'domcontentloaded' });
  const campaignId = await createTestCampaign(page, {
    name: 'GM Ledger Evidence',
    cBills: 1_000_000,
    persist: true,
  });

  try {
    await page.goto(`/gameplay/campaigns/${campaignId}/gm-ledger`, {
      waitUntil: 'domcontentloaded',
    });
    await assertNoMekStationLoading(page);
    await seedLedgerCharge(page);
    await page.getByTestId('gm-ledger-correction-type').selectOption('funds');
    await page.getByTestId('gm-ledger-reason').fill('Table ruling');
    await page.getByTestId('gm-ledger-preview-btn').click();
    await expect(page.getByTestId('gm-ledger-preview-status')).toContainText(
      'ready',
    );
    await captureEvidence(page, manifestScreens, {
      file: '06-gm-ledger-preview.png',
      readyLocator: page.getByTestId('gm-ledger-preview-status'),
      readyMarker: 'gm-ledger-preview-status:ready',
      routeKind: 'product',
    });

    await page.getByTestId('gm-ledger-approve-btn').click();
    await expect(page.getByTestId('gm-ledger-approval-status')).toContainText(
      'Approved and applied',
    );
    await captureEvidence(page, manifestScreens, {
      file: '07-gm-ledger-approved-public-private.png',
      readyLocator: page.getByTestId('gm-ledger-approval-status'),
      readyMarker: 'gm-ledger-approval-status:approved',
      routeKind: 'product',
    });

    await stampGuestCoopSession(page);
    await page.goto(`/gameplay/campaigns/${campaignId}/gm-ledger`, {
      waitUntil: 'domcontentloaded',
    });
    await assertNoMekStationLoading(page);
    await expect(
      page.getByTestId('gm-ledger-player-only-notice'),
    ).toBeVisible();
    await captureEvidence(page, manifestScreens, {
      file: '08-gm-ledger-guest-redacted.png',
      readyLocator: page.getByTestId('gm-ledger-player-only-notice'),
      readyMarker: 'gm-ledger-player-only-notice',
      routeKind: 'product',
    });
  } finally {
    await deleteCampaign(page, campaignId).catch(() => undefined);
  }
}

async function captureTacticalCommandScreen(
  page: Page,
  manifestScreens: EvidenceScreen[],
): Promise<void> {
  await startInteractiveQuickSkirmish(page);
  await assertNoMekStationLoading(page);
  await beginPlayerMovement(page);
  await expect(page.getByTestId('phase-name')).toContainText(/Movement/i);
  await expectBattleRoot(page);
  const draft = await readBattleDraft(page);
  expect(draft.actor).toBeTruthy();
  expect(draft.items).toHaveLength(0);
  await expect(page.getByTestId('map-panel')).toHaveAttribute(
    'data-map-panel-width',
    '100',
  );
  await expect
    .poll(() => page.getByTestId('hex-map-container').boundingBox())
    .toEqual({
      x: 0,
      y: 0,
      ...page.viewportSize(),
    });
  await expect(page.locator('[data-reachable="true"]').first()).toBeVisible();
  await expect(page.getByTestId('facing-picker-trigger')).toHaveAccessibleName(
    /^Turn in place /,
  );
  for (const retired of [
    'combat-planning-panel-movement',
    'movement-mode-readout',
    'movement-type-switcher',
    'turn-in-place-toggle',
    'command-btn-facing.rotate-right',
    'command-btn-facing.rotate-left',
    'command-btn-movement.evade',
  ])
    await expect(page.getByTestId(retired)).toHaveCount(0);

  const panel = await openOrders(page);
  const composer = panel.getByTestId('movement-intent-composer');
  const budgets = panel.getByTestId('movement-budget-resolver');
  await expect(composer).toHaveAttribute(
    'data-composer-next-step',
    'plot-or-stay',
  );
  await expect(budgets).toBeHidden();
  const hold = page.getByTestId('movement-lock-in-btn');
  await expect(hold).toHaveAccessibleName(/^Hold position/);
  await expect(hold).toBeEnabled();
  const more = panel.getByRole('button', { name: 'More movement options' });
  const posture = panel.getByTestId('movement-posture-palette');
  const cost = panel.getByTestId('movement-cost-ledger');
  await expect(posture).toBeHidden();
  await expect(cost).toBeHidden();
  await more.click();
  await panel.getByRole('button', { name: 'Posture', exact: true }).click();
  const evade = posture.getByTestId('posture-action-EVADE');
  await expect(evade).toHaveAccessibleName(/^Evade, 0 MP/);
  await expect(evade).toBeEnabled();
  await closeBattlePanel(page);
  await page.keyboard.press('v');
  await expect
    .poll(async () => (await readBattleDraft(page)).items.length)
    .toBe(1);
  await openOrders(page);
  if (await more.isVisible()) await more.click();
  await panel
    .getByRole('button', { name: 'Movement cost', exact: true })
    .click();
  await expect(posture).toBeHidden();
  await expect(cost).toBeVisible();
  const drafts = cost.getByTestId('movement-cost-ledger-rows').getByRole('row');
  await expect(drafts).toHaveCount(1);
  await expect(drafts).toContainText('Evade');
  await cost.getByRole('button', { name: 'Remove Evade' }).click();
  await expect(drafts).toHaveCount(0);
  await panel.getByRole('button', { name: 'Back to movement' }).click();
  await expect(hold).toHaveAccessibleName(/^Hold position/);
  await closeBattlePanel(page);

  const menu = battleMenu(page);
  await menu.click();
  await expect(panel.getByTestId('command-group-utility-danger')).toBeVisible();
  await expect(panel.getByTestId('command-btn-utility.eject')).toHaveAttribute(
    'data-command-danger',
    'true',
  );
  await expect(page.getByTestId('command-btn-utility.concede')).toHaveCount(0);
  await expect(panel.getByTestId('concede-button')).toBeVisible();
  await closeBattlePanel(page);
  await expect(menu).toBeFocused();
  await openOrders(page);
  await expect(hold).toBeEnabled();
  await expect(panel.getByTestId('tactical-action-dock')).not.toContainText(
    'Interactive:',
  );
  expect(await readBattleDraft(page)).toEqual(draft);
  // The speed buttons only appear once the player has a route to price.
  await closeBattlePanel(page);
  await plotGroundRoute(page, 'mouse');
  await openOrders(page);
  await expect(composer).toBeVisible();
  await expect(budgets).toBeVisible();
  const walk = budgets.getByTestId('budget-option-walk');
  await walk.click();
  await expect(walk).toHaveAttribute('aria-pressed', 'true');
  await expect(hold).toBeEnabled();
  const planned = await readBattleDraft(page);
  expect(planned.actor).toBe(draft.actor);
  expect(planned.events).toBe(draft.events);
  expect(planned.items.length).toBeGreaterThan(0);
  await captureEvidence(page, manifestScreens, {
    file: '09-tactical-command-map-movement.png',
    readyLocator: page.getByTestId('tactical-action-dock'),
    readyMarker: 'tactical-action-dock:movement',
    routeKind: 'product',
  });
}

async function captureNetworkedCommandScreens(
  page: Page,
  manifestScreens: EvidenceScreen[],
): Promise<void> {
  await page.goto('/e2e/networked-command-proof');
  await assertNoMekStationLoading(page);
  await page.getByTestId('network-proof-reset').click();
  await expectBattleRoot(page);
  await openBattleDetails(page, 'Match Details');
  await expect(page.getByTestId('networked-game-surface')).toBeVisible();
  await page.getByTestId('networked-gm-rewind-preview-btn').click();
  await expect(page.getByTestId('network-proof-preview-status')).toContainText(
    'Preview ready',
  );
  await page.getByTestId('gm-rewind-confirm').click();
  await page.getByTestId('gm-rewind-cancel').click();
  await expect(page.getByTestId('network-command-result-feed')).toContainText(
    'Atlas armor corrected by the host GM.',
  );
  await captureEvidence(page, manifestScreens, {
    file: '10-networked-host-gm-authority.png',
    readyLocator: page.getByTestId('network-command-result-feed'),
    readyMarker: 'network-command-result-feed:host-result',
    routeKind: 'harness',
  });

  await page.getByTestId('network-proof-role-guest').click();
  await openBattleDetails(page, 'Match Details');
  await expect(
    page.getByTestId('network-command-authority-summary'),
  ).toContainText('Guest public mirror');
  await page.getByTestId('concede-button').click();
  await expect(page.getByTestId('network-proof-intent-log')).not.toContainText(
    'pid_guest:concede',
  );
  await page.getByTestId('concede-button-confirm').click();
  await expect(page.getByTestId('network-proof-intent-log')).toContainText(
    'pid_guest:concede',
  );
  await captureEvidence(page, manifestScreens, {
    file: '11-networked-guest-public-result.png',
    readyLocator: page.getByTestId('network-command-authority-summary'),
    readyMarker: 'network-command-authority-summary:guest-public-mirror',
    routeKind: 'harness',
  });
}
