/**
 * Live co-op campaign journey proof.
 *
 * Scope:
 *   - host creates a co-op campaign from the public UI
 *   - guest joins from a second browser context by room code
 *   - guest dashboard hydrates from the server-resident campaign snapshot
 *   - guest sends a campaign proposal over the campaign-sync socket
 *   - host approves it through the GM review surface
 *   - guest mirror updates from rendered UI and survives reload
 *   - guest sees the campaign's name and House, also one named later
 *   - guest on Forces and Missions follows the days the host advances
 *   - guest is told while the host is away, also after a reload, and may
 *     propose again when they are back
 *   - a saved GM rule change invalidates both reviews and persists on reload
 *
 * Mission launch/post-battle browser proof is intentionally bounded here:
 * the current campaign snapshot synchronizes the campaign ledger projection,
 * not mission definitions. The verify script pairs this browser proof with
 * participation and post-battle reconciliation contract tests.
 *
 * @tags @game @smoke @playtest @coop @multiplayer
 */

import {
  expect,
  test,
  type APIRequestContext,
  type Browser,
  type Page,
} from '@playwright/test';

const RUN_ID_HEADER = 'x-playwright-e2e-run-id';
const HOST_PASSWORD = 'HostPassword123!';
const GUEST_PASSWORD = 'GuestPassword123!';
const GUEST_SPEND_AMOUNT = 50_000;

interface ISeededIdentity {
  readonly id: string;
  readonly displayName: string;
}

interface ITokenResponse {
  readonly token: string;
  readonly playerId: string;
  readonly displayName: string;
}

interface ICreateCoopMatchResponse {
  readonly matchId: string;
  readonly roomCode?: string;
  readonly meta: {
    readonly roomCode?: string;
  };
}

interface ICampaignRecordResponse {
  readonly body: {
    readonly currentDate: string;
    readonly factionId: string;
  };
}

function e2eRunId(): string {
  const runId = process.env.PLAYWRIGHT_E2E_RUN_ID;
  if (!runId) {
    throw new Error('PLAYWRIGHT_E2E_RUN_ID missing from Playwright config');
  }
  return runId;
}

async function seedIdentity(
  request: APIRequestContext,
  displayName: string,
  password: string,
): Promise<ISeededIdentity> {
  const response = await request.post('/api/e2e/vault-identity', {
    headers: { [RUN_ID_HEADER]: e2eRunId() },
    data: { displayName, password },
  });
  expect(response.status(), await response.text()).toBe(201);
  return (await response.json()) as ISeededIdentity;
}

async function deleteIdentities(
  request: APIRequestContext,
  ids: readonly string[],
): Promise<void> {
  if (ids.length === 0) return;
  const response = await request.delete('/api/e2e/vault-identity', {
    headers: { [RUN_ID_HEADER]: e2eRunId() },
    data: { ids },
  });
  expect(response.status(), await response.text()).toBe(200);
}

async function openContextPage(browser: Browser): Promise<Page> {
  const context = await browser.newContext();
  return context.newPage();
}

function campaignIdFromUrl(page: Page): string {
  const match = /\/gameplay\/campaigns\/([^/?#]+)/.exec(page.url());
  if (!match?.[1]) {
    throw new Error(`Campaign id missing from URL ${page.url()}`);
  }
  return decodeURIComponent(match[1]);
}

async function readGuestMirrorBalance(page: Page): Promise<number> {
  return readRenderedNumber(page, 'guest-mirror-balance');
}

async function readGuestMirrorSalvage(page: Page): Promise<number> {
  return readRenderedNumber(page, 'guest-mirror-salvage');
}

async function readGuestMirrorUnitCount(page: Page): Promise<number> {
  return readRenderedNumber(page, 'guest-mirror-unit-count');
}

async function readRenderedNumber(page: Page, testId: string): Promise<number> {
  const text = (await page.getByTestId(testId).textContent()) ?? '';
  expect(text.toLowerCase()).not.toContain('pending');
  const numeric = Number(text.replace(/[^\d-]/g, ''));
  if (!Number.isFinite(numeric)) {
    throw new Error(`Unable to parse ${testId} from "${text}"`);
  }
  return numeric;
}

async function waitForCampaignStoreReady(page: Page): Promise<void> {
  await page.waitForFunction(
    () => {
      const win = window as unknown as {
        __ZUSTAND_STORES__?: { campaign?: unknown };
      };
      return win.__ZUSTAND_STORES__?.campaign !== undefined;
    },
    undefined,
    { timeout: 15_000 },
  );
}

/** Names the campaign's House as the host. */
async function nameHouse(page: Page, factionId: string): Promise<void> {
  await waitForCampaignStoreReady(page);
  await page.evaluate(async (id) => {
    const win = window as unknown as {
      __ZUSTAND_STORES__: {
        campaign: {
          getState: () => {
            updateCampaign: (patch: { factionId: string }) => unknown;
          };
        };
      };
    };
    await win.__ZUSTAND_STORES__.campaign
      .getState()
      .updateCampaign({ factionId: id });
  }, factionId);
}

/** Every campaign subtitle the page shows from now on, in order. */
async function recordFactions(page: Page): Promise<() => Promise<string[]>> {
  await page.evaluate(() => {
    const seen: string[] = [];
    (window as unknown as { __factions: string[] }).__factions = seen;
    new MutationObserver(() => {
      const [shown] =
        /Faction: [\w ]+/.exec(
          document.querySelector('h1')?.parentElement?.innerText ?? '',
        ) ?? [];
      if (shown && shown !== seen.at(-1)) seen.push(shown);
    }).observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true,
    });
  });
  return () =>
    page.evaluate(
      () => (window as unknown as { __factions: string[] }).__factions,
    );
}

/** The day of the campaign the page holds; not every page shows it. */
async function readHeldDate(page: Page): Promise<string | undefined> {
  return page.evaluate(() => {
    const win = window as unknown as {
      __ZUSTAND_STORES__?: {
        campaign?: {
          getState: () => { campaign: { currentDate: Date } | null };
        };
      };
    };
    return win.__ZUSTAND_STORES__?.campaign
      ?.getState()
      .campaign?.currentDate.toISOString()
      .slice(0, 10);
  });
}

async function enqueueCoopBattleOutcome(
  page: Page,
  input: {
    readonly matchId: string;
    readonly playerDestroyed: boolean;
    readonly playerFinalStatus: 'damaged' | 'destroyed';
    readonly opponentUnitId: string;
  },
): Promise<void> {
  await page.evaluate(
    ({ matchId, playerDestroyed, playerFinalStatus, opponentUnitId }) => {
      const win = window as unknown as {
        __ZUSTAND_STORES__?: {
          campaign?: {
            getState: () => {
              enqueueOutcome: (outcome: Record<string, unknown>) => void;
            };
          };
        };
      };
      const state = win.__ZUSTAND_STORES__?.campaign?.getState();
      if (!state) {
        throw new Error('Campaign store not exposed on window');
      }

      const unitDelta = (
        unitId: string,
        side: 'player' | 'opponent',
        destroyed: boolean,
        finalStatus: 'damaged' | 'destroyed',
      ) => ({
        unitId,
        side,
        destroyed,
        finalStatus,
        armorRemaining: { CT: 5, LT: 12, RT: 12 },
        internalsRemaining: { CT: 6, LT: 8, RT: 8 },
        destroyedLocations: [],
        destroyedComponents: [],
        heatEnd: 4,
        ammoRemaining: {},
        pilotState: {
          conscious: true,
          wounds: 1,
          killed: false,
          finalStatus: 'wounded',
        },
      });

      state.enqueueOutcome({
        version: 1,
        matchId,
        contractId: `e2e-coop-contract-${matchId}`,
        scenarioId: `e2e-coop-scenario-${matchId}`,
        endReason: 'destruction',
        report: {
          version: 1,
          matchId,
          winner: 'player',
          reason: 'destruction',
          turnCount: 5,
          units: [],
          mvpUnitId: null,
          log: [],
        },
        unitDeltas: [
          unitDelta(
            'e2e-coop-unit-1',
            'player',
            playerDestroyed,
            playerFinalStatus,
          ),
          unitDelta(opponentUnitId, 'opponent', true, 'destroyed'),
        ],
        capturedAt: new Date().toISOString(),
      });
    },
    input,
  );
}

async function readDashboardDate(page: Page): Promise<string> {
  const text =
    (await page
      .getByTestId('day-advance-current-date')
      .getAttribute('datetime')) ?? '';
  const value = text.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new Error(`Unable to parse campaign date from "${text}"`);
  }
  return value;
}

async function readServerCampaignDate(
  request: APIRequestContext,
  campaignId: string,
): Promise<string> {
  const response = await request.get(
    `/api/campaigns/${encodeURIComponent(campaignId)}`,
  );
  expect(response.status(), await response.text()).toBe(200);
  const record = (await response.json()) as ICampaignRecordResponse;
  return record.body.currentDate.slice(0, 10);
}

async function expectGuestDashboardSynced(page: Page): Promise<void> {
  await expect(page.getByTestId('coop-session-badge')).toContainText(
    'Co-op session: Guest',
    { timeout: 20_000 },
  );
  await expect(page.getByTestId('guest-mirror-sync-summary')).toBeVisible({
    timeout: 20_000,
  });
  await expect(page.getByTestId('guest-mirror-sync-status')).toContainText(
    'synced',
    { timeout: 20_000 },
  );
  await expect(page.getByTestId('host-gm-review-surface')).toHaveCount(0);
  await expect(page.getByTestId('host-command-authority-private')).toHaveCount(
    0,
  );
  await expect(
    page.getByText('Only the host can advance the day.'),
  ).toBeVisible();
  await expect(
    page.getByRole('button', {
      name: /^(Advance|Generate Mission|Save Now|Delete Campaign)/,
    }),
  ).toHaveCount(0);
}

async function reviewSharedRules(host: Page, guest: Page): Promise<void> {
  const hostPanel = host.getByTestId('shared-battle-rules');
  const guestPanel = guest.getByTestId('shared-battle-rules');
  const edit = { name: 'Edit Battle Rules' };
  const acknowledge = { name: 'I Have Reviewed These Rules' };
  for (const panel of [hostPanel, guestPanel]) {
    await expect(panel).toContainText('Using defaults');
    await panel.getByRole('button', acknowledge).click();
    await expect(panel).toContainText('You reviewed these rules.');
  }
  await expect(guestPanel.getByRole('button', edit)).toHaveCount(0);
  const [refreshed] = await Promise.all([
    host.waitForResponse(
      (response) =>
        new URL(response.url()).pathname.endsWith('/battle-rules') &&
        response.request().method() === 'POST' &&
        response.request().postDataJSON()?.kind === 'ReviewHouseRules',
      { timeout: 30_000 },
    ),
    hostPanel.getByRole('button', { name: 'Refresh Rules' }).click(),
  ]);
  expect(refreshed.status()).toBe(200);
  expect((await refreshed.json()).awaitingCount).toBe(0);
  await expect(hostPanel).toContainText(
    'Every member has reviewed these rules.',
  );
  await hostPanel.getByRole('button', edit).click();
  await hostPanel.getByRole('radio', { name: 'Stack', exact: true }).check();
  await hostPanel.getByRole('button', { name: 'Review Rule Changes' }).click();
  await expect(guestPanel).toContainText('Using defaults');
  await hostPanel.getByRole('button', { name: 'Save Battle Rules' }).click();
  await expect(hostPanel).toContainText(
    'Battle rules saved for future battles.',
  );
  // The guest receives the campaign change without refreshing or polling.
  for (const panel of [hostPanel, guestPanel]) {
    await expect(panel.getByTestId('battle-rules-summary')).toContainText(
      'Stack',
    );
    await expect(panel).toContainText(
      '2 members have not reviewed these rules yet.',
    );
    await expect(panel.getByRole('button', acknowledge)).toBeEnabled();
  }
  for (const panel of [guestPanel, hostPanel]) {
    await panel.getByRole('button', acknowledge).click();
    await expect(panel).toContainText('You reviewed these rules.');
  }
  await expect(hostPanel).toContainText(
    'Every member has reviewed these rules.',
  );
}

/** The guest is on Finances; the host's page leaves the campaign and returns. */
async function followGmAbsence(host: Page, guest: Page): Promise<void> {
  const campaignUrl = host.url();
  const banner = guest.getByTestId('campaign-sync-state');
  const spend = guest.getByTestId('guest-action-SpendFunds');
  const away = 'The game master is away. Proposals wait until they are back.';
  await host.goto('about:blank');
  await expect(banner).toHaveText(away, { timeout: 20_000 });
  await expect(spend).toBeDisabled();
  await guest.reload();
  await expect(banner).toHaveText(away, { timeout: 20_000 });
  await host.goto(campaignUrl);
  await expect(banner).toHaveAttribute('data-sync-state', 'live', {
    timeout: 20_000,
  });
  await expect(spend).toBeEnabled();
}

test.describe('live co-op campaign two-browser journey', () => {
  test('host and guest create, join, arbitrate, and reload through campaign-sync', async ({
    browser,
    request,
  }) => {
    test.setTimeout(180_000);

    const createdIdentityIds: string[] = [];
    let matchId: string | null = null;
    let hostWireToken: string | null = null;

    const hostPage = await openContextPage(browser);
    const guestPage = await openContextPage(browser);

    try {
      const hostIdentity = await seedIdentity(
        request,
        'Co-op Host E2E',
        HOST_PASSWORD,
      );
      createdIdentityIds.push(hostIdentity.id);

      await hostPage.goto('/gameplay/campaigns');
      await hostPage.waitForLoadState('domcontentloaded');
      await hostPage
        .getByTestId('create-coop-password-input')
        .fill(HOST_PASSWORD);

      const hostTokenResponse = hostPage.waitForResponse(
        (response) =>
          response.url().includes('/api/multiplayer/auth/token') &&
          response.request().method() === 'POST' &&
          response.status() === 200,
        { timeout: 30_000 },
      );
      const createMatchResponse = hostPage.waitForResponse(
        (response) =>
          response.url().endsWith('/api/multiplayer/matches') &&
          response.request().method() === 'POST' &&
          response.status() === 201,
        { timeout: 30_000 },
      );
      await Promise.all([
        hostPage.waitForURL(/\/gameplay\/campaigns\/[^/]+$/, {
          timeout: 30_000,
        }),
        hostPage.getByTestId('create-coop-campaign-btn').click(),
      ]);

      const hostToken = (await (
        await hostTokenResponse
      ).json()) as ITokenResponse;
      hostWireToken = hostToken.token;
      const created = (await (
        await createMatchResponse
      ).json()) as ICreateCoopMatchResponse;
      matchId = created.matchId;
      const roomCode = created.roomCode ?? created.meta.roomCode ?? null;
      expect(roomCode).toMatch(/^[A-Z0-9]{6}$/);

      await expect(hostPage.getByTestId('coop-session-badge')).toContainText(
        'Co-op session: Host',
        { timeout: 20_000 },
      );
      await expect(hostPage.getByTestId('host-gm-review-surface')).toBeVisible({
        timeout: 20_000,
      });

      await nameHouse(hostPage, 'Draconis Combine');
      const readFaction = async (): Promise<string> => {
        const response = await request.get(
          `/api/campaigns/${encodeURIComponent(campaignIdFromUrl(hostPage))}`,
        );
        const record = (await response.json()) as ICampaignRecordResponse;
        return record.body.factionId;
      };
      await expect
        .poll(readFaction, { timeout: 20_000 })
        .toBe('Draconis Combine');

      const guestIdentity = await seedIdentity(
        request,
        'Co-op Guest E2E',
        GUEST_PASSWORD,
      );
      createdIdentityIds.push(guestIdentity.id);

      await guestPage.goto('/gameplay/campaigns');
      await guestPage.waitForLoadState('domcontentloaded');
      await guestPage.getByTestId('join-coop-campaign-btn').click();
      await expect(guestPage.getByTestId('join-coop-dialog')).toBeVisible();
      await guestPage
        .getByTestId('join-coop-room-code-input')
        .fill(roomCode ?? '');
      await guestPage
        .getByTestId('join-coop-password-input')
        .fill(GUEST_PASSWORD);

      const factionsShown = await recordFactions(guestPage);
      const guestTokenResponse = guestPage.waitForResponse(
        (response) =>
          response.url().includes('/api/multiplayer/auth/token') &&
          response.request().method() === 'POST' &&
          response.status() === 200,
        { timeout: 30_000 },
      );
      await Promise.all([
        guestPage.waitForURL(/\/gameplay\/campaigns\/[^/]+$/, {
          timeout: 30_000,
        }),
        guestPage.getByTestId('join-coop-submit-btn').click(),
      ]);
      await guestTokenResponse;

      await expectGuestDashboardSynced(guestPage);
      const hostTitle = await hostPage
        .getByRole('heading', { level: 1 })
        .innerText();
      await expect(guestPage.getByRole('heading', { level: 1 })).toHaveText(
        hostTitle,
        { timeout: 20_000 },
      );
      await expect(
        guestPage.getByText('Faction: Draconis Combine'),
      ).toBeVisible({ timeout: 20_000 });
      expect(await factionsShown()).toEqual(['Faction: Draconis Combine']);
      await nameHouse(hostPage, 'Federated Suns');
      await expect
        .poll(readFaction, { timeout: 20_000 })
        .toBe('Federated Suns');
      await expect(guestPage.getByText('Faction: Federated Suns')).toBeVisible({
        timeout: 20_000,
      });
      const guestCampaignId = campaignIdFromUrl(guestPage);
      const initialGuestBalance = await readGuestMirrorBalance(guestPage);
      const initialGuestDate = await readDashboardDate(guestPage);

      await reviewSharedRules(hostPage, guestPage);
      await hostPage.getByTestId('advance-day-btn').click();
      await expect
        .poll(() => readServerCampaignDate(request, guestCampaignId), {
          timeout: 20_000,
        })
        .not.toBe(initialGuestDate);
      let advancedDate = await readServerCampaignDate(request, guestCampaignId);
      await expect
        .poll(() => readDashboardDate(guestPage), { timeout: 20_000 })
        .toBe(advancedDate);

      for (const page of ['forces', 'missions']) {
        await guestPage.goto(`/gameplay/campaigns/${guestCampaignId}/${page}`);
        await expect(
          guestPage.getByTestId('campaign-sync-state'),
        ).toHaveAttribute('data-sync-state', 'live', { timeout: 20_000 });
        const before = advancedDate;
        await hostPage.getByTestId('advance-day-btn').click();
        await expect
          .poll(() => readServerCampaignDate(request, guestCampaignId), {
            timeout: 20_000,
          })
          .not.toBe(before);
        advancedDate = await readServerCampaignDate(request, guestCampaignId);
        await expect
          .poll(() => readHeldDate(guestPage), { timeout: 20_000 })
          .toBe(advancedDate);
      }

      await guestPage.goto(`/gameplay/campaigns/${guestCampaignId}/finances`);
      await expect(guestPage.getByTestId('guest-proposal-surface')).toBeVisible(
        { timeout: 20_000 },
      );
      await expect(
        guestPage.getByTestId('host-command-authority-private'),
      ).toHaveCount(0);
      // Task 5.6: the guest's command controls are gated on its replica
      // having actually converged, so reaching a clickable action here is
      // itself the pairing of UI state with the delivered stream - the
      // advanced date above only arrived because events were delivered
      // AND applied. Asserted explicitly so a future regression that
      // ungates the controls cannot pass by clicking through a stale view.
      const syncState = guestPage.getByTestId('campaign-sync-state');
      await expect(syncState).toBeVisible({ timeout: 20_000 });
      await expect(syncState).toHaveAttribute('data-sync-state', 'live', {
        timeout: 20_000,
      });
      await expect(
        guestPage.getByTestId('guest-action-SpendFunds'),
      ).toBeEnabled({ timeout: 20_000 });
      await guestPage.getByTestId('guest-action-SpendFunds').click();
      await expect(guestPage.getByTestId('guest-proposal-pending')).toBeVisible(
        { timeout: 20_000 },
      );

      const pendingProposal = hostPage
        .locator('[data-testid^="pending-proposal-"]')
        .first();
      await expect(pendingProposal).toBeVisible({ timeout: 20_000 });
      await hostPage.locator('[data-testid^="approve-"]').first().click();

      await expect(
        guestPage.getByTestId('guest-proposal-committed'),
      ).toBeVisible({ timeout: 20_000 });

      await followGmAbsence(hostPage, guestPage);

      await guestPage.goto(`/gameplay/campaigns/${guestCampaignId}`);
      await expectGuestDashboardSynced(guestPage);
      await expect
        .poll(() => readGuestMirrorBalance(guestPage), { timeout: 20_000 })
        .toBe(initialGuestBalance - GUEST_SPEND_AMOUNT);

      const campaignPath = `/api/campaigns/${encodeURIComponent(guestCampaignId)}`;
      await Promise.all([
        guestPage.waitForRequest(
          (request) =>
            new URL(request.url()).pathname === campaignPath &&
            request.method() === 'GET',
          { timeout: 30_000 },
        ),
        guestPage.reload(),
      ]);
      await expectGuestDashboardSynced(guestPage);
      const savedRules = guestPage.getByTestId('shared-battle-rules');
      await expect(savedRules).toContainText('You reviewed these rules.');
      await expect(savedRules).toContainText(
        'Every member has reviewed these rules.',
      );
      await expect(
        savedRules.getByTestId('battle-rules-summary'),
      ).toContainText('Stack');
      expect(await readServerCampaignDate(request, guestCampaignId)).toBe(
        advancedDate,
      );
      await expect
        .poll(() => readDashboardDate(guestPage), { timeout: 20_000 })
        .toBe(advancedDate);
      await expect
        .poll(() => readGuestMirrorBalance(guestPage), { timeout: 20_000 })
        .toBe(initialGuestBalance - GUEST_SPEND_AMOUNT);

      // Reconciliation is host-authored. Use the sanctioned store bridge as
      // the trigger and assert only against guest-rendered mirror state.
      await waitForCampaignStoreReady(hostPage);
      const sharedBalance = initialGuestBalance - GUEST_SPEND_AMOUNT;
      expect(await readGuestMirrorBalance(guestPage)).toBe(sharedBalance);
      expect(await readGuestMirrorUnitCount(guestPage)).toBe(0);
      expect(await readGuestMirrorSalvage(guestPage)).toBe(0);

      await enqueueCoopBattleOutcome(hostPage, {
        matchId: `e2e-coop-reconcile-1-${guestCampaignId}`,
        playerDestroyed: false,
        playerFinalStatus: 'damaged',
        opponentUnitId: 'e2e-coop-opfor-1',
      });

      await expect
        .poll(() => readGuestMirrorUnitCount(guestPage), { timeout: 20_000 })
        .toBe(1);
      await expect
        .poll(() => readGuestMirrorSalvage(guestPage), { timeout: 20_000 })
        .toBe(50_000);
      await expect
        .poll(() => readGuestMirrorBalance(guestPage), { timeout: 20_000 })
        .toBe(sharedBalance);

      await enqueueCoopBattleOutcome(hostPage, {
        matchId: `e2e-coop-reconcile-2-${guestCampaignId}`,
        playerDestroyed: true,
        playerFinalStatus: 'destroyed',
        opponentUnitId: 'e2e-coop-opfor-2',
      });

      // A destroyed unit stays on the roster with status destroyed
      // (OD-u35g-coop-outcome-rewrites-record), so the mirror keeps it.
      await expect(guestPage.getByTestId('guest-mirror-unit-count')).toHaveText(
        '1, 1 destroyed',
        { timeout: 20_000 },
      );
      await expect
        .poll(() => readGuestMirrorSalvage(guestPage), { timeout: 20_000 })
        .toBe(100_000);
      await expect
        .poll(() => readGuestMirrorBalance(guestPage), { timeout: 20_000 })
        .toBe(sharedBalance);

      // The host ends the session: the guest is told and leaves, the host
      // keeps the campaign and can host the same one again.
      await hostPage.getByTestId('end-coop-session-btn').click();
      await hostPage.getByTestId('end-coop-session-confirm').click();
      await guestPage.waitForURL(/\/gameplay\/campaigns$/, {
        timeout: 20_000,
      });
      await expect(
        guestPage.getByText('The host ended this co-op session.', {
          exact: false,
        }),
      ).toBeVisible();
      await expect(hostPage.getByTestId('coop-session-badge')).toHaveCount(0, {
        timeout: 20_000,
      });
      expect(await readServerCampaignDate(request, guestCampaignId)).toBe(
        advancedDate,
      );

      // Seeding the guest made it this server's active identity; the host signs
      // in with their own password.
      const reactivated = await request.delete('/api/e2e/vault-identity', {
        headers: { [RUN_ID_HEADER]: e2eRunId() },
        data: { ids: [], restoreActiveId: hostIdentity.id },
      });
      expect((await reactivated.json()).restored).toBe(true);
      await hostPage.getByTestId('host-coop-session-btn').click();
      await hostPage.getByLabel('Vault Password').fill(HOST_PASSWORD);
      const rehosted = hostPage.waitForResponse(
        (response) =>
          response.url().endsWith('/api/multiplayer/matches') &&
          response.request().method() === 'POST',
        { timeout: 30_000 },
      );
      await hostPage.getByTestId('host-coop-session-confirm').click();
      const again = (await (await rehosted).json()) as ICreateCoopMatchResponse;
      expect(again.matchId).not.toBe(matchId);
      matchId = again.matchId;
      await expect(hostPage.getByTestId('coop-session-room-code')).toHaveText(
        again.roomCode ?? '',
        { timeout: 20_000 },
      );
      expect(campaignIdFromUrl(hostPage)).toBe(guestCampaignId);
    } finally {
      if (matchId && hostWireToken) {
        const deleteMatchResponse = await request.delete(
          `/api/multiplayer/matches/${encodeURIComponent(matchId)}`,
          { headers: { Authorization: `Bearer ${hostWireToken}` } },
        );
        expect(
          [200, 404].includes(deleteMatchResponse.status()),
          await deleteMatchResponse.text(),
        ).toBe(true);
      }
      await deleteIdentities(request, createdIdentityIds);
      await hostPage.context().close();
      await guestPage.context().close();
    }
  });
});
