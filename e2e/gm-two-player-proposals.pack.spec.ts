/**
 * GM + two-player campaign proposal arbitration pack.
 *
 * Three isolated browser contexts (GM host + two guests) on the
 * CAMPAIGN channel, driven entirely through the production co-op
 * surfaces: the GM opens a co-op session from the campaign dashboard,
 * both guests join by room code, and both submit a real
 * `SpendFunds` proposal through `GuestProposalSurface`. The GM's
 * `HostGmReviewSurface` is the artifact under test.
 *
 * PROVEN HERE (letter quoted from
 * e2e/gm-two-player-acceptance-scenarios.md):
 *
 * E2E-30: "WHEN both players submit proposals concurrently THEN the GM
 *   SHALL see two actor-specific review items and resolving one SHALL
 *   not alter the other."
 *
 * E2E-29: "WHEN one proposal is vetoed and another times out THEN
 *   neither SHALL mutate campaign state and each SHALL clear only its
 *   own pending UI." Production wirings pass
 *   PRODUCTION_PROPOSAL_TIMEOUT_MS (120_000). The watchdog auto-veto
 *   is a CampaignDecision to the whole match; each guest filters on
 *   its own proposalId.
 *
 * @tags @proposal-pack @campaign @E2E-29 @E2E-30
 */

import {
  expect,
  test,
  type APIRequestContext,
  type Page,
} from '@playwright/test';

import {
  createGmTwoPlayerCampaignFixture,
  vaultMintResponse,
} from './fixtures/gmTwoPlayerCampaign';

type Fixture = Awaited<ReturnType<typeof createGmTwoPlayerCampaignFixture>>;
type Client = Fixture['clients'][number];
type Role = Client['role'];
type StoredToken = {
  readonly wireToken: string;
  readonly playerId: string;
  readonly displayName: string;
};

/** Production watchdog from campaignGmArbiterTimeout.ts. No env override. */
const PRODUCTION_PROPOSAL_TIMEOUT_MS = 120_000;

test('E2E-30 concurrent proposals stay attributable and independently resolvable @proposal-pack @E2E-30', async ({
  baseURL,
  browser,
  request,
}) => {
  test.setTimeout(240_000);
  const fixture = await createGmTwoPlayerCampaignFixture({
    browser,
    request,
    baseURL: baseURL ?? '',
  });
  try {
    const gm = clientByRole(fixture, 'future-gm');
    const playerOne = clientByRole(fixture, 'future-player-1');
    const playerTwo = clientByRole(fixture, 'future-player-2');
    for (const client of [gm, playerOne, playerTwo]) {
      await reuseFixtureIssuedToken(client.page, fixture.session.id);
    }

    const roomCode = await openCoopSession(gm.page, fixture.seed);
    await joinGuestByRoomCode(playerOne, roomCode, fixture.seed);
    await joinGuestByRoomCode(playerTwo, roomCode, fixture.seed);
    const campaignId = campaignIdFromUrl(gm.page);

    await openProposalSurface(playerOne.page, campaignId);
    await openProposalSurface(playerTwo.page, campaignId);

    // CONCURRENTLY: both clicks are issued without waiting for either
    // one to be acknowledged, so the two proposals race into the
    // arbiter's queue exactly as the letter's WHEN describes.
    await Promise.all([
      playerOne.page.getByTestId('guest-action-SpendFunds').click(),
      playerTwo.page.getByTestId('guest-action-SpendFunds').click(),
    ]);
    await expect(
      playerOne.page.getByTestId('guest-proposal-pending'),
    ).toBeVisible({ timeout: 20_000 });
    await expect(
      playerTwo.page.getByTestId('guest-proposal-pending'),
    ).toBeVisible({ timeout: 20_000 });

    // (a) TWO review items, each ATTRIBUTED to its own actor. The
    // filter is on the rendered proposing player's name, so a surface that
    // showed two items without attribution - or attributed both to one
    // player - fails here rather than passing on the count alone.
    const reviewItems = gm.page.locator('[data-testid^="pending-proposal-"]');
    await expect(reviewItems).toHaveCount(2, { timeout: 30_000 });
    const itemOne = reviewItems.filter({
      hasText: playerName(playerOne, fixture.seed),
    });
    const itemTwo = reviewItems.filter({
      hasText: playerName(playerTwo, fixture.seed),
    });
    await expect(itemOne).toHaveCount(1);
    await expect(itemTwo).toHaveCount(1);
    const proposalOne = await proposalIdOf(itemOne);
    const proposalTwo = await proposalIdOf(itemTwo);
    expect(proposalOne).not.toEqual(proposalTwo);

    // Captured BEFORE the resolution so "not altered" is a comparison
    // against a recorded value rather than against an expectation.
    const balanceBefore = await gm.page
      .getByTestId(`proposal-balance-${proposalTwo}`)
      .textContent();

    // (b) resolve exactly ONE of them. Veto is destructive, so the
    // review surface now opens VetoConfirmationDialog first; the click
    // on `veto-${id}` only raises the question. The decision is the
    // confirm — without it the proposal stays pending and the guest
    // never reaches `guest-proposal-vetoed`.
    await gm.page.getByTestId(`veto-${proposalOne}`).click();
    await gm.page.getByTestId('veto-confirm').click();

    // (c) the resolved proposal clears ITS OWN pending UI...
    await expect(
      playerOne.page.getByTestId('guest-proposal-vetoed'),
    ).toBeVisible({ timeout: 20_000 });
    await expect(
      gm.page.getByTestId(`pending-proposal-${proposalOne}`),
    ).toHaveCount(0, { timeout: 20_000 });

    // ...and the other is untouched. WHAT THE DOM CAN AND CANNOT SAY:
    // the GM's queue is accumulated in the browser from `CampaignProposal`
    // frames and an entry leaves it only when a `CampaignDecision` for
    // THAT id arrives (`CampaignCoopRouteSurfaceConnected`), so these
    // three rows prove exactly the letter's "the GM SHALL see" clause -
    // and nothing about the authority's own queue. MEASURED: an arbiter
    // mutated to drop every pending proposal on one decision leaves all
    // of them green.
    await expect(reviewItems).toHaveCount(1);
    await expect(
      gm.page.getByTestId(`pending-proposal-${proposalTwo}`),
    ).toHaveCount(1);
    expect(
      await gm.page
        .getByTestId(`proposal-balance-${proposalTwo}`)
        .textContent(),
    ).toEqual(balanceBefore);
    await expect(
      playerTwo.page.getByTestId('guest-proposal-pending'),
    ).toBeVisible();
    await expect(
      playerTwo.page.getByTestId('guest-proposal-vetoed'),
    ).toHaveCount(0);

    // (d) THE AUTHORITY still holds the other proposal, and that is what
    // "resolving one SHALL not alter the other" actually asserts. The
    // only way to read the arbiter's queue from a browser is to use it:
    // approving the survivor has to commit, which needs the entry the
    // first decision must not have disturbed. An arbiter that dropped it
    // answers nothing, and this guest stays pending forever.
    await gm.page.getByTestId(`approve-${proposalTwo}`).click();
    await expect(
      playerTwo.page.getByTestId('guest-proposal-committed'),
    ).toBeVisible({ timeout: 30_000 });
    // The first player's outcome is still its own: vetoed, not committed
    // by its neighbour's approval.
    await expect(
      playerOne.page.getByTestId('guest-proposal-vetoed'),
    ).toBeVisible();
    await expect(
      playerOne.page.getByTestId('guest-proposal-committed'),
    ).toHaveCount(0);
  } finally {
    await fixture.cleanup();
  }
});

test('E2E-29 veto and timeout commit nothing and clear only own pending UI @proposal-pack @E2E-29', async ({
  baseURL,
  browser,
  request,
}) => {
  // 120 s watchdog plus fixture/join; no env override shortens the wait.
  test.setTimeout(300_000);
  const fixture = await createGmTwoPlayerCampaignFixture({
    browser,
    request,
    baseURL: baseURL ?? '',
  });
  try {
    const gm = clientByRole(fixture, 'future-gm');
    const playerOne = clientByRole(fixture, 'future-player-1');
    const playerTwo = clientByRole(fixture, 'future-player-2');
    for (const client of [gm, playerOne, playerTwo]) {
      await reuseFixtureIssuedToken(client.page, fixture.session.id);
    }

    const tapOne = tapCampaignDecisions(playerOne.page);
    const tapTwo = tapCampaignDecisions(playerTwo.page);
    await tapOne.install();
    await tapTwo.install();

    const roomCode = await openCoopSession(gm.page, fixture.seed);
    await joinGuestByRoomCode(playerOne, roomCode, fixture.seed);
    await joinGuestByRoomCode(playerTwo, roomCode, fixture.seed);
    const campaignId = campaignIdFromUrl(gm.page);
    const headBefore = await readCampaignHeadRevision(request, campaignId);

    await openProposalSurface(playerOne.page, campaignId);
    await openProposalSurface(playerTwo.page, campaignId);
    await Promise.all([
      playerOne.page.getByTestId('guest-action-SpendFunds').click(),
      playerTwo.page.getByTestId('guest-action-SpendFunds').click(),
    ]);
    await expect(
      playerOne.page.getByTestId('guest-proposal-pending'),
    ).toBeVisible({ timeout: 20_000 });
    await expect(
      playerTwo.page.getByTestId('guest-proposal-pending'),
    ).toBeVisible({ timeout: 20_000 });

    const reviewItems = gm.page.locator('[data-testid^="pending-proposal-"]');
    await expect(reviewItems).toHaveCount(2, { timeout: 30_000 });
    const proposalOne = await proposalIdOf(
      reviewItems.filter({ hasText: playerName(playerOne, fixture.seed) }),
    );
    const proposalTwo = await proposalIdOf(
      reviewItems.filter({ hasText: playerName(playerTwo, fixture.seed) }),
    );

    // Finding #101: veto-<id> only opens VetoConfirmationDialog.
    await gm.page.getByTestId(`veto-${proposalOne}`).click();
    await gm.page.getByTestId('veto-confirm').click();

    await expect(
      playerOne.page.getByTestId('guest-proposal-vetoed'),
    ).toBeVisible({ timeout: 20_000 });
    await expect(
      playerTwo.page.getByTestId('guest-proposal-pending'),
    ).toBeVisible();
    await expect(
      playerTwo.page.getByTestId('guest-proposal-vetoed'),
    ).toHaveCount(0);
    await expectBothTapsSaw(tapOne, tapTwo, proposalOne);
    await expect(
      playerTwo.page.getByTestId('guest-proposal-vetoed'),
    ).toBeVisible({
      timeout: PRODUCTION_PROPOSAL_TIMEOUT_MS + 30_000,
    });
    await expect(
      playerOne.page.getByTestId('guest-proposal-vetoed'),
    ).toBeVisible();
    await expect(
      playerOne.page.getByTestId('guest-proposal-pending'),
    ).toHaveCount(0);
    await expectBothTapsSaw(tapOne, tapTwo, proposalTwo);

    expect(await readCampaignHeadRevision(request, campaignId)).toEqual(
      headBefore,
    );
  } finally {
    await fixture.cleanup();
  }
});

// ---------------------------------------------------------------------------
// Fixture driving (helpers modelled on
// e2e/authority-privacy-three-context.spec.ts, which owns the only other
// co-op UI join rig; consolidating them is its own seam)
// ---------------------------------------------------------------------------

/** The fixture's per-role vault password, derived from its run seed. */
function fixturePassword(role: Role, seed: string): string {
  return `GM2P-${role}-${seed.slice(0, 16)}!`;
}

/** The name the fixture gives a client; each role's is different. */
function playerName({ role }: Client, seed: string): string {
  return `GM2P ${role} ${seed.slice(0, 8)}`;
}

function clientByRole(fixture: Fixture, role: Role): Client {
  const found = fixture.clients.find((client) => client.role === role);
  if (!found) throw new Error(`fixture client missing for ${role}`);
  return found;
}

/**
 * The vault mint unlocks `repository.getActive()` only, and the fixture
 * seeds three identities in one process, so only the last-seeded vault
 * is active. Each context therefore replays the wire token the fixture
 * already minted for it instead of re-minting one that would 401.
 */
async function reuseFixtureIssuedToken(
  page: Page,
  fixtureSessionId: string,
): Promise<void> {
  const issued = await readCoopToken(page, fixtureSessionId);
  await page.route('**/api/multiplayer/auth/token', async (route) => {
    if (route.request().method() !== 'POST') {
      await route.continue();
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(vaultMintResponse(issued)),
    });
  });
}

/** The wire identity the fixture stored for this page's context. */
async function readCoopToken(
  page: Page,
  sessionId: string,
): Promise<StoredToken> {
  const stored = await page.evaluate((id) => {
    const raw = sessionStorage.getItem(`mekstation.coopCampaign.token.${id}`);
    return raw === null ? null : (JSON.parse(raw) as unknown);
  }, sessionId);
  if (
    typeof stored !== 'object' ||
    stored === null ||
    typeof (stored as StoredToken).wireToken !== 'string' ||
    (stored as StoredToken).wireToken.length === 0
  ) {
    throw new Error(`co-op token missing for session ${sessionId}`);
  }
  return stored as StoredToken;
}

/** Host opens a co-op session from the dashboard; returns its room code. */
async function openCoopSession(page: Page, seed: string): Promise<string> {
  await expect(page.getByTestId('create-coop-campaign-btn')).toBeVisible({
    timeout: 30_000,
  });
  await page
    .getByTestId('create-coop-password-input')
    .fill(fixturePassword('future-gm', seed));
  const created = page.waitForResponse(
    (response) =>
      response.url().endsWith('/api/multiplayer/matches') &&
      response.request().method() === 'POST' &&
      response.status() === 201,
    { timeout: 30_000 },
  );
  await Promise.all([
    page.waitForURL(/\/gameplay\/campaigns\/[^/]+$/, { timeout: 30_000 }),
    page.getByTestId('create-coop-campaign-btn').click(),
  ]);
  const body = (await (await created).json()) as {
    readonly roomCode?: string;
    readonly meta?: { readonly roomCode?: string };
  };
  const roomCode = body.roomCode ?? body.meta?.roomCode ?? null;
  if (roomCode === null) throw new Error('co-op room code missing');
  await expect(page.getByTestId('coop-session-badge')).toContainText(
    'Co-op session: Host',
    { timeout: 30_000 },
  );
  await expect(page.getByTestId('host-gm-review-surface')).toBeVisible({
    timeout: 30_000,
  });
  return roomCode;
}

async function joinGuestByRoomCode(
  client: Client,
  roomCode: string,
  seed: string,
): Promise<void> {
  const { page } = client;
  await page.goto('/gameplay/campaigns');
  await page.waitForLoadState('domcontentloaded');
  await page.getByTestId('join-coop-campaign-btn').click();
  await expect(page.getByTestId('join-coop-dialog')).toBeVisible({
    timeout: 30_000,
  });
  await page.getByTestId('join-coop-room-code-input').fill(roomCode);
  await page
    .getByTestId('join-coop-password-input')
    .fill(fixturePassword(client.role, seed));
  await Promise.all([
    page.waitForURL(/\/gameplay\/campaigns\/[^/]+$/, { timeout: 30_000 }),
    page.getByTestId('join-coop-submit-btn').click(),
  ]);
  await expect(page.getByTestId('coop-session-badge')).toContainText(
    'Co-op session: Guest',
    { timeout: 30_000 },
  );
  await expect(page.getByTestId('campaign-sync-state')).toHaveAttribute(
    'data-sync-state',
    'live',
    { timeout: 30_000 },
  );
}

/** A guest's finances route is where `SpendFunds` can be proposed. */
async function openProposalSurface(
  page: Page,
  campaignId: string,
): Promise<void> {
  await page.goto(`/gameplay/campaigns/${campaignId}/finances`);
  await expect(page.getByTestId('guest-proposal-surface')).toBeVisible({
    timeout: 30_000,
  });
  await expect(page.getByTestId('guest-action-SpendFunds')).toBeEnabled({
    timeout: 30_000,
  });
}

function campaignIdFromUrl(page: Page): string {
  const match = /\/gameplay\/campaigns\/([^/?#]+)/.exec(page.url());
  if (!match?.[1]) throw new Error(`campaign id missing from ${page.url()}`);
  return decodeURIComponent(match[1]);
}

/** The proposal id carried by one rendered review item's test id. */
async function proposalIdOf(
  item: ReturnType<Page['locator']>,
): Promise<string> {
  const testId = (await item.getAttribute('data-testid')) ?? '';
  const prefix = 'pending-proposal-';
  if (!testId.startsWith(prefix)) {
    throw new Error(`review item carried no proposal id: "${testId}"`);
  }
  return testId.slice(prefix.length);
}

type DecisionTap = {
  readonly frames: readonly { readonly proposalId: string }[];
  readonly install: () => Promise<void>;
};

/**
 * WHAT: observer-only tap of server CampaignDecision frames on this page.
 * WHY: auto-veto is broadcast to the whole match; the letter requires both
 * guests to receive both decisions while clearing only their own pending UI.
 */
function tapCampaignDecisions(page: Page): DecisionTap {
  const frames: { readonly proposalId: string }[] = [];
  return {
    frames,
    install: () =>
      page.routeWebSocket(
        (url) => url.pathname === '/api/multiplayer/socket',
        (route) => {
          const server = route.connectToServer();
          route.onMessage((message) => {
            server.send(message);
          });
          server.onMessage((message) => {
            try {
              const frame: unknown = JSON.parse(String(message));
              if (
                typeof frame === 'object' &&
                frame !== null &&
                'kind' in frame &&
                frame.kind === 'CampaignDecision' &&
                'proposalId' in frame &&
                typeof frame.proposalId === 'string' &&
                frame.proposalId.length > 0
              ) {
                frames.push({ proposalId: frame.proposalId });
              }
            } catch {
              // Non-JSON frames pass through unrecorded.
            }
            route.send(message);
          });
        },
      ),
  };
}

/**
 * WHAT: wait until both guest taps recorded a CampaignDecision for id.
 * WHY: the server fans the frame out to the whole match; UI filtering is
 * asserted separately against each guest's pending test ids.
 */
async function expectBothTapsSaw(
  tapOne: DecisionTap,
  tapTwo: DecisionTap,
  proposalId: string,
): Promise<void> {
  const seen = (tap: DecisionTap): number =>
    tap.frames.filter((frame) => frame.proposalId === proposalId).length;
  await expect.poll(() => seen(tapOne), { timeout: 20_000 }).toBeGreaterThan(0);
  await expect.poll(() => seen(tapTwo), { timeout: 20_000 }).toBeGreaterThan(0);
}

/**
 * WHAT: HTTP journal head plus campaigns-table version for one campaign.
 * WHY: veto and timeout must leave both unchanged; /head is the journal
 * revision a launch names, and version is what sibling HTTP rows compare
 * when no authoritative stream exists yet.
 */
async function readCampaignHeadRevision(
  request: APIRequestContext,
  campaignId: string,
): Promise<{
  readonly kind: string;
  readonly revision: number | null;
  readonly version: number | null;
}> {
  const encoded = encodeURIComponent(campaignId);
  const headResponse = await request.get(`/api/campaigns/${encoded}/head`);
  expect(headResponse.status(), await headResponse.text()).toBe(200);
  const head = (await headResponse.json()) as {
    kind?: unknown;
    revision?: unknown;
  };
  if (typeof head.kind !== 'string') {
    throw new Error('campaign head missing kind');
  }
  const campaignResponse = await request.get(`/api/campaigns/${encoded}`);
  expect(campaignResponse.status(), await campaignResponse.text()).toBe(200);
  const campaign = (await campaignResponse.json()) as { version?: unknown };
  return {
    kind: head.kind,
    revision: typeof head.revision === 'number' ? head.revision : null,
    version: typeof campaign.version === 'number' ? campaign.version : null,
  };
}
