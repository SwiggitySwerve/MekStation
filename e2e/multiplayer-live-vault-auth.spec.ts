/**
 * Multiplayer live vault-auth proof.
 *
 * Scope:
 *   - seeds two players and a read-only spectator through the E2E vault
 *   - drives the public host, join and watch flows in independent contexts
 *   - proves both players connect through signed vault tokens
 *   - launches a match with multiplayer fog disabled and verifies both clients render the
 *     networked surface
 *   - verifies the initiative winner can defer, the other seat acts first
 *     across reconnect, and movement and shooting follow that order
 *
 * Release proof: REST-created matches now bootstrap the active host with a
 * real unit roster, so the launched browser surface renders unit-backed
 * tactical state through the same signed WebSocket path the players use.
 *
 * @tags @game @smoke @playtest @multiplayer
 */

import {
  expect,
  test,
  type APIRequestContext,
  type Browser,
  type Locator,
  type Page,
  type TestInfo,
} from '@playwright/test';

import {
  advancePhase,
  deferToOtherSeat,
  holdPosition,
  pass,
} from './helpers/gmTwoPlayerTurns';
import {
  checkHostedMovementBudget,
  plotHostedWalk,
  removeHostedLeg,
} from './helpers/hostedMovementBudget';
import {
  aimWheelAtFirstTarget,
  battleAdvance,
  battleMenu,
  battlePanel,
  battlePhase,
  closeBattlePanel,
  mapTools,
  openBattleDetails,
  reviewShots,
} from './helpers/sharedBattle';

const RUN_ID_HEADER = 'x-playwright-e2e-run-id';
const HOST_PASSWORD = 'HostPassword123!';
const GUEST_PASSWORD = 'GuestPassword123!';

interface ISeededIdentity {
  readonly id: string;
  readonly displayName: string;
}

interface ITokenResponse {
  readonly token: string;
  readonly playerId: string;
  readonly displayName: string;
}

interface ICreateMatchResponse {
  readonly matchId: string;
  readonly roomCode?: string;
  readonly meta: {
    readonly roomCode?: string;
    readonly config: { readonly fogOfWar?: boolean };
    readonly unitBootstrap?: readonly {
      readonly unitId: string;
      readonly unitRef: string;
      readonly side: 'player' | 'opponent';
    }[];
  };
}

/** The player surfaces share the skirmish controls. The separate spectator
 * viewport below still proves the read-only layout at both sizes. */
async function checkPlayerBoard(page: Page) {
  const { width, height } = page.viewportSize()!;
  const compact = width < 850 || height < 500;
  await expect(
    page.getByTestId(compact ? 'compact-battle' : 'desktop-battle'),
  ).toBeInViewport({ ratio: 1 });
  await expect
    .poll(() => page.getByTestId('hex-map-container').boundingBox())
    .toEqual({ x: 0, y: 0, width, height });
  await expect(battleMenu(page)).toBeInViewport({ ratio: 1 });
  await expect(battlePhase(page)).toBeInViewport({ ratio: 1 });
  await expect(page.getByTestId('networked-surface-side')).toBeHidden();
  await expect(page.getByTestId('concede-button')).toBeHidden();
  for (const control of [
    'compact-map',
    'compact-terrain',
    'compact-targeting',
    'reset-view-btn',
    'zoom-in-btn',
    'zoom-out-btn',
  ]) {
    const button = page.getByTestId(control);
    await expect(button).toBeInViewport({ ratio: 1 });
    const box = (await button.boundingBox())!;
    expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
    await button.click({ trial: true, timeout: 2500 });
  }
}

async function checkHostedTarget(
  page: Page,
  enemyId: string,
  info: TestInfo,
  prefix: string,
) {
  await page.setViewportSize({ width: 1440, height: 900 });
  const grip = page.getByTestId('weapon-wheel-grip');
  await expect(grip).toBeVisible();
  await expect(pass(page)).toHaveAccessibleName('Hold Fire');
  await expect(pass(page)).toBeEnabled();
  await expect(
    page.getByTestId('attack-twist-control').getByRole('radio'),
  ).toHaveCount(3);
  await page.getByTestId('twist-option-left').click();
  await expect(page.getByTestId('twist-option-left')).toHaveAttribute(
    'aria-checked',
    'true',
  );
  await page.getByTestId('twist-option-none').click();
  const { fire, targetId, id } = await aimWheelAtFirstTarget(page);
  expect(targetId).toBe(enemyId);
  const add = page.getByTestId('compact-add-shot');
  await expect(add).toBeEnabled();
  const secondId = await add.getAttribute('data-weapon-id');
  expect(secondId).toBeTruthy();
  expect(secondId).not.toBe(id);
  await add.click();
  await expect(fire).toHaveText('Fire 2');
  for (const width of [1440, 320, 375]) {
    await page.setViewportSize({ width, height: width === 1440 ? 900 : 568 });
    await checkPlayerBoard(page);
    await expect(grip).toBeInViewport({ ratio: 1 });
    const focus = page.getByTestId('attack-focused-target');
    await expect(focus).toHaveAttribute('data-target-id', enemyId);
    await expect(focus).toBeInViewport({ ratio: 1 });
    await expect(fire).toBeInViewport({ ratio: 1 });
    await expect(fire).toBeEnabled();
    await fire.click({ trial: true, timeout: 3000 });
    await expect(pass(page)).toHaveCount(0);
    const undo = page.getByRole('button', { name: 'Undo last shot' });
    await expect(undo).toBeInViewport({ ratio: 1 });
    await undo.click({ trial: true, timeout: 3000 });
    const turn = page.getByTestId('attack-twist-control');
    const undoBox = (await undo.boundingBox())!;
    const turnBox = (await turn.boundingBox())!;
    expect(
      turnBox.x + turnBox.width <= undoBox.x ||
        turnBox.y + turnBox.height <= undoBox.y,
    ).toBe(true);
    await expect(page.getByTestId('compact-shot-modifiers')).toBeVisible();
    await expect(page.getByTestId('cover-shot-preview-need')).toBeVisible();
    await expect(
      page.getByTestId(/^hex-combat-(badge|impact-badge)-/),
    ).toHaveCount(0);
    const name = page.getByTestId('compact-focus').locator('strong');
    await expect
      .poll(() => name.evaluate((node) => node.scrollWidth - node.clientWidth))
      .toBeLessThanOrEqual(0);
    await page.screenshot({
      path: info.outputPath(prefix + '-' + width + '.png'),
    });
  }
  return { fire, weaponIds: [id, secondId!] };
}

async function proveHostedFacingDraft(
  page: Page,
  info: TestInfo,
  prefix: string,
) {
  const trigger = page.getByTestId('facing-picker-trigger');
  const facing = page.getByTestId('facing-picker-selection');
  const heading = page.locator(
    '[data-waypoint-last="true"] [data-route-facing]',
  );
  const before = (await facing.textContent())!;
  const initial = (await heading.getAttribute('data-route-facing'))!;
  await trigger.tap();
  const turn = (name: string) =>
    page.getByRole('button', { name, exact: true });
  for (const label of ['Turn left', 'Turn right']) {
    const control = turn(label);
    await expect(control).toBeInViewport({ ratio: 1 });
    const box = (await control.boundingBox())!;
    expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
  }
  await turn('Turn right').tap();
  await expect(facing).not.toHaveText(before);
  await expect(heading).not.toHaveAttribute('data-route-facing', initial);
  await page.screenshot({ path: info.outputPath(prefix + '.png') });
  await turn('Turn left').tap();
  await expect(facing).toHaveText(before);
  await expect(heading).toHaveAttribute('data-route-facing', initial);
  await trigger.tap();
  await expect(page.getByTestId('movement-lock-in-btn')).toBeEnabled();
}

async function expectHostedMapTools(page: Page) {
  const tools = page.getByTestId('zoom-controls');
  await expect(tools).toHaveAttribute('data-desktop-controls-layout', 'strip');
  const buttons = tools.getByRole('button');
  await expect(buttons).toHaveCount(4);
  for (const button of await buttons.all()) {
    await expect(button).toBeInViewport({ ratio: 1 });
    expect((await button.boundingBox())!.width).toBeGreaterThanOrEqual(44);
    await button.click({ trial: true, timeout: 2500 });
  }
  await expect(page.getByTestId('networked-surface-side')).toBeHidden();
  await expect(page.getByTestId('concede-button')).toBeHidden();
  await expect(page.getByTestId('event-log-toggle')).toHaveText('');
  await expect(page.getByTestId('overlay-toggle-cover')).toBeInViewport({
    ratio: 1,
  });
  const view = page.viewportSize()!;
  await expect
    .poll(async () => page.getByTestId('networked-map-viewport').boundingBox())
    .toEqual({ x: 0, y: 0, ...view });
  await expect
    .poll(async () => page.getByTestId('hex-map-container').boundingBox())
    .toEqual({ x: 0, y: 0, ...view });
  // Check actual hit testing, including covered or clipped primary actions.
  await expect
    .configure({ soft: true })
    .poll(
      () =>
        page.evaluate(() => {
          const blocked: string[] = [];
          const root = document.querySelector(
            '[data-testid="hex-map-container"]',
          )!;
          if (root.scrollTop || root.scrollLeft) blocked.push('map scrolled');
          for (const label of document.querySelectorAll(
            '[data-testid="phase-name"],[data-testid="turn-indicator"]',
          )) {
            if (
              label.scrollWidth > label.clientWidth + 1 ||
              label.scrollHeight > label.clientHeight + 1
            ) {
              blocked.push('cut off ' + label.textContent);
            }
          }
          const targets = root.querySelectorAll(
            '[data-map-fit-inset] button,[data-map-fit-inset] select',
          );
          for (const node of targets) {
            const box = node.getBoundingClientRect();
            if (!box.width || !box.height) continue;
            const hit = document.elementFromPoint(
              box.left + box.width / 2,
              box.top + box.height / 2,
            );
            if (
              box.width < 44 ||
              box.height < 44 ||
              box.left < 0 ||
              box.top < 0 ||
              box.right > innerWidth ||
              box.bottom > innerHeight ||
              !node.contains(hit)
            ) {
              blocked.push(
                node.getAttribute('data-testid') ||
                  node.getAttribute('aria-label') ||
                  node.nodeName,
              );
            }
          }
          const insets = [
            ...root.querySelectorAll(
              '[data-map-fit-inset], [aria-label="Shooting results"]',
            ),
          ].map((e) => e.getBoundingClientRect());
          const pieces = [
            ...root.querySelectorAll(
              '[data-testid="tabletop-mech-base"], [data-testid="tabletop-label"] rect',
            ),
          ];
          if (!pieces.length) blocked.push('no units');
          for (const cell of root.querySelectorAll('[data-reachable="true"]')) {
            const bounds = cell.getBoundingClientRect();
            const x = bounds.left + bounds.width / 2;
            const y = bounds.top + bounds.height / 2;
            if (
              x < 0 ||
              x > innerWidth ||
              y < 0 ||
              y > innerHeight ||
              insets.some(
                (r) => x > r.left && x < r.right && y > r.top && y < r.bottom,
              )
            ) {
              blocked.push('reachable ' + cell.getAttribute('data-testid'));
            }
          }
          // A visible displacement threshold must not obscure the cost.
          const chips = [
            ...root.querySelectorAll(
              '[data-testid^="hex-movement-badge-"] rect',
            ),
          ].map((node) => node.getBoundingClientRect());
          for (const node of root.querySelectorAll(
            '[data-testid="movement-band-mark"] rect',
          )) {
            const badge = node.getBoundingClientRect();
            if (
              chips.some(
                (chip) =>
                  Math.min(chip.right, badge.right) -
                    Math.max(chip.left, badge.left) >
                    0.5 &&
                  Math.min(chip.bottom, badge.bottom) -
                    Math.max(chip.top, badge.top) >
                    0.5,
              )
            )
              blocked.push(
                innerWidth +
                  'px defense over cost ' +
                  node.parentElement?.getAttribute('data-hex'),
              );
          }
          for (const label of root.querySelectorAll(
            '[data-testid="tabletop-label"] > g > rect:first-of-type',
          )) {
            const r = label.getBoundingClientRect();
            if (
              chips.some(
                (c) =>
                  c.left < r.right &&
                  c.right > r.left &&
                  c.top < r.bottom &&
                  c.bottom > r.top,
              )
            )
              blocked.push(
                'name over cost ' +
                  label
                    .closest('[data-testid="tabletop-label"]')
                    ?.getAttribute('data-unit-id'),
              );
          }
          for (const piece of pieces) {
            const rect = piece.getBoundingClientRect();
            if (
              rect.left < 0 ||
              rect.right > innerWidth ||
              rect.top < 0 ||
              rect.bottom > innerHeight ||
              insets.some(
                (r) =>
                  rect.left < r.right &&
                  rect.right > r.left &&
                  rect.top < r.bottom &&
                  rect.bottom > r.top,
              )
            ) {
              blocked.push(
                piece
                  .closest('[data-testid="tabletop-label"]')
                  ?.getAttribute('aria-label') ||
                  piece.parentElement?.getAttribute('aria-label') ||
                  piece.getAttribute('data-testid') ||
                  'label',
              );
            }
          }
          if (
            document.documentElement.scrollWidth > innerWidth ||
            document.documentElement.scrollHeight > innerHeight
          )
            blocked.push('page overflow');
          return blocked;
        }),
      { timeout: 2000 },
    )
    .toEqual([]);
}

async function reviewHostedHistory(page: Page, info: TestInfo) {
  const toggle = page.getByTestId('event-log-toggle');
  const search = page.getByTestId('event-log-search');
  const list = page.getByTestId('event-log-content');
  const drawer = page.getByTestId('event-log-drawer');
  await battleMenu(page).click();
  await toggle.click();
  await expect(search).toBeFocused();
  const shots = list
    .getByTestId('event-text')
    .filter({ hasText: / (HIT|MISSED) \(/ });
  await expect(shots.first()).toBeVisible();
  const firstResult = (await shots.first().textContent())!;
  const weapon = firstResult.split(/ (?:HIT|MISSED) \(/)[0];
  expect(weapon).not.toMatch(/^(atlas-|marauder-|Attack$)/i);
  expect(firstResult).not.toContain('_');
  await page.screenshot({
    animations: 'disabled',
    path: info.outputPath('hosted-history-after-volley.png'),
  });
  // On short screens the title and search share a row.
  expect.soft((await list.boundingBox())!.height).toBeGreaterThanOrEqual(286);
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(drawer).toBeInViewport({ ratio: 1 });
  const desktop = (await drawer.boundingBox())!;
  expect(desktop.height).toBe(900);
  expect(desktop.width).toBeGreaterThanOrEqual(400);
  expect(desktop.width).toBeLessThan(720);
  await page.screenshot({
    animations: 'disabled',
    path: info.outputPath('hosted-history-desktop.png'),
  });
  await page.setViewportSize({ width: 320, height: 568 });
  await expect(drawer).toBeInViewport({ ratio: 1 });
  await expect
    .poll(() => drawer.evaluate((el) => el.scrollWidth - el.clientWidth))
    .toBe(0);
  const actors = list.getByTestId('event-actor');
  await expect(actors.first()).toBeVisible();
  expect(
    await actors.evaluateAll((nodes) =>
      nodes.every((el) => el.scrollWidth <= el.clientWidth),
    ),
  ).toBe(true);
  await search.fill(weapon);
  const current = list.locator('[aria-current="true"]');
  await expect(current).toContainText(weapon);
  await expect(current.locator('mark').first()).toHaveText(weapon);
  await expect
    .poll(() =>
      current.evaluate((row) => {
        const scroller = row.closest('[data-testid="event-log-content"]')!;
        const view = scroller.getBoundingClientRect();
        const match = row.getBoundingClientRect();
        const midpoint =
          (match.top + match.bottom - view.top - view.bottom) / 2;
        // The first and last results can be clamped at the ends of the log.
        if (midpoint < 0 && scroller.scrollTop < 1) return 0;
        if (
          midpoint > 0 &&
          scroller.scrollTop + scroller.clientHeight >=
            scroller.scrollHeight - 1
        )
          return 0;
        return Math.abs(midpoint);
      }),
    )
    .toBeLessThan(3);
  await expect(current).toBeInViewport({ ratio: 1 });
  await page.screenshot({
    animations: 'disabled',
    path: info.outputPath('hosted-history-search-320.png'),
  });
  await search.fill('rolled ');
  const count = page.getByTestId('event-log-search-count');
  await expect(count).toHaveText(/^1 of (?:[2-9]|\d{2,})$/);
  await page.getByTestId('event-log-search-next').click();
  await expect(count).toHaveText(/^2 of \d+/);
  const second = await current.getAttribute('data-row-id');
  await page.getByTestId('event-log-close').click();
  await expect(battleMenu(page)).toBeFocused();
  await battleMenu(page).click();
  await toggle.click();
  await expect(search).toBeFocused();
  await expect(count).toHaveText(/^2 of \d+/);
  await expect(current).toHaveAttribute('data-row-id', second!);
  await expect(current).toBeInViewport({ ratio: 1 });
  await page.keyboard.press('Escape');
  await expect(search).toHaveValue('');
  await expect(search).toBeFocused();
  await list.evaluate((el) => {
    el.scrollTop = el.scrollHeight;
  });
  const latest = drawer.getByRole('button', { name: 'Jump to latest' });
  await expect(latest).toBeVisible();
  await expect(latest).toHaveText('Latest');
  await expect(latest).toBeInViewport({ ratio: 1 });
  await expect(list.locator('mark')).toHaveCount(0);
  await page.screenshot({
    animations: 'disabled',
    path: info.outputPath('hosted-history-scrolled-320.png'),
  });
  await latest.click();
  await expect(page.getByTestId('event-log-list')).toBeFocused();
  await expect.poll(() => list.evaluate((el) => el.scrollTop)).toBe(0);
  await expect(latest).toHaveCount(0);
  await page.screenshot({
    animations: 'disabled',
    path: info.outputPath('hosted-history-320.png'),
  });
  await page.keyboard.press('Escape');
  await expect(drawer).toHaveCount(0);
  await expect(battleMenu(page)).toBeFocused();
  await reviewShots(page);
  await expect(
    page.getByLabel('Shooting results', { exact: true }),
  ).toContainText('1 of');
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
    timeout: 60_000,
    headers: { [RUN_ID_HEADER]: e2eRunId() },
    data: { ids },
  });
  expect(response.status(), await response.text()).toBe(200);
}

async function openContextPage(browser: Browser): Promise<Page> {
  const context = await browser.newContext({ hasTouch: true });
  return context.newPage();
}

async function connectLobby(page: Page, password: string): Promise<void> {
  await expect(page.getByRole('heading', { name: 'Unlock vault' })).toBeVisible(
    { timeout: 20_000 },
  );
  await page.getByPlaceholder('Vault password').fill(password);
  await Promise.all([
    page.waitForResponse(
      (response) =>
        response.url().includes('/api/multiplayer/auth/token') &&
        response.request().method() === 'POST' &&
        response.status() === 200,
      { timeout: 30_000 },
    ),
    page.getByRole('button', { name: 'Connect to lobby' }).click(),
  ]);
  await expect(page.locator('[data-slot-id="alpha-1"]')).toBeVisible({
    timeout: 30_000,
  });
}

function seat(page: Page, slotId: string) {
  return page.locator(`[data-slot-id="${slotId}"]`);
}

async function expectSeatOccupied(page: Page, slotId: string): Promise<void> {
  const row = seat(page, slotId);
  await expect(row).toBeVisible({ timeout: 20_000 });
  await expect(row).not.toContainText('Empty', { timeout: 20_000 });
  await expect(row).not.toContainText('—');
}

async function markReady(page: Page, slotId: string): Promise<void> {
  const row = seat(page, slotId);
  await row.getByRole('button', { name: 'Ready' }).click();
  await expect(row).toContainText('Ready', { timeout: 15_000 });
}

test.describe('multiplayer live vault-auth flow', () => {
  test('two browser contexts can host, join, launch, and advance a match with fog disabled', async ({
    browser,
    request,
  }, info) => {
    test.setTimeout(300_000);

    const failures: unknown[] = [];
    const createdIdentityIds: string[] = [];
    let matchId: string | null = null;
    let roomCode: string | null = null;
    let hostWireToken: string | null = null;

    const hostPage = await openContextPage(browser);
    const guestPage = await openContextPage(browser);
    const spectatorPage = await openContextPage(browser);
    // Observe only message kinds, never the contents of a signed join.
    const observerFrames: string[] = [];
    spectatorPage.on('websocket', (socket) => {
      if (!new URL(socket.url()).pathname.endsWith('/api/multiplayer/socket'))
        return;
      socket.on('framesent', ({ payload }) => {
        const message = JSON.parse(payload.toString()) as { kind: string };
        observerFrames.push(message.kind);
      });
    });
    // Players: count only intent frames, never their contents.
    const sentIntents = new Map<Page, number>();
    for (const page of [hostPage, guestPage]) {
      page.on('websocket', (socket) => {
        if (!new URL(socket.url()).pathname.endsWith('/api/multiplayer/socket'))
          return;
        socket.on('framesent', ({ payload }) => {
          const { kind } = JSON.parse(payload.toString()) as { kind: string };
          if (kind === 'Intent')
            sentIntents.set(page, (sentIntents.get(page) ?? 0) + 1);
        });
      });
    }
    // These stock IDs have local prints. A hosted unit reference alone does
    // not disclose equipment, even when the match is played without fog.
    const viewers = [hostPage, guestPage, spectatorPage];
    const requestedModels: string[] = [];
    for (const page of viewers) {
      page.on('request', (request) => {
        const path = new URL(request.url()).pathname;
        if (path.startsWith('/miniatures/') && path.endsWith('.glb'))
          requestedModels.push(path);
      });
    }

    try {
      const hostIdentity = await seedIdentity(
        request,
        'Vault Host E2E',
        HOST_PASSWORD,
      );
      createdIdentityIds.push(hostIdentity.id);

      await hostPage.goto('/multiplayer');
      await expect(hostPage).toHaveURL(/\/multiplayer$/);
      await hostPage.getByPlaceholder('Vault password').fill(HOST_PASSWORD);
      await hostPage.getByLabel('Display name').fill('Host Commander');
      await hostPage.getByLabel('Map radius').fill('4');
      await hostPage.getByLabel('Turn limit').fill('5');
      const fogCheckbox = hostPage.getByLabel('Double-blind (fog of war)');
      await expect(fogCheckbox).toBeDisabled();
      await expect(fogCheckbox).not.toBeChecked();
      await expect(fogCheckbox).toHaveAccessibleDescription(
        'Fog of war is unavailable in multiplayer in this release.',
      );
      await expect(
        hostPage.getByText(
          'Fog of war is unavailable in multiplayer in this release.',
          { exact: true },
        ),
      ).toBeVisible();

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
        // A cold server compiles the lobby and its match surface on this navigation.
        hostPage.waitForURL(/\/multiplayer\/lobby\/[A-Z0-9]+$/, {
          waitUntil: 'domcontentloaded',
          timeout: 90_000,
        }),
        hostPage.getByRole('button', { name: 'Create match' }).click(),
      ]);

      const hostToken = (await (
        await hostTokenResponse
      ).json()) as ITokenResponse;
      hostWireToken = hostToken.token;
      const created = (await (
        await createMatchResponse
      ).json()) as ICreateMatchResponse;
      matchId = created.matchId;
      roomCode = created.roomCode ?? created.meta.roomCode ?? null;
      expect(roomCode).toMatch(/^[A-Z0-9]{6}$/);
      expect(created.meta.config.fogOfWar).toBe(false);
      expect(created.meta.unitBootstrap).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            unitId: 'player-1-atlas-as7-d',
            unitRef: 'atlas-as7-d',
            side: 'player',
          }),
          expect.objectContaining({
            unitId: 'opponent-1-marauder-mad-3r',
            unitRef: 'marauder-mad-3r',
            side: 'opponent',
          }),
        ]),
      );

      await connectLobby(hostPage, HOST_PASSWORD);
      await expectSeatOccupied(hostPage, 'alpha-1');

      const guestIdentity = await seedIdentity(
        request,
        'Vault Guest E2E',
        GUEST_PASSWORD,
      );
      createdIdentityIds.push(guestIdentity.id);

      await guestPage.goto('/multiplayer');
      await expect(guestPage).toHaveURL(/\/multiplayer$/);
      await guestPage.getByPlaceholder('Vault password').fill(GUEST_PASSWORD);
      await guestPage.getByLabel('Room code').fill(roomCode ?? '');
      await Promise.all([
        guestPage.waitForURL(/\/multiplayer\/lobby\/[A-Z0-9]+$/, {
          timeout: 30_000,
        }),
        guestPage.getByRole('button', { name: 'Join match' }).click(),
      ]);
      await connectLobby(guestPage, GUEST_PASSWORD);

      await expectSeatOccupied(hostPage, 'bravo-1');
      await expectSeatOccupied(guestPage, 'alpha-1');
      await expectSeatOccupied(guestPage, 'bravo-1');

      const metaResponse = await request.get(
        `/api/multiplayer/matches/${encodeURIComponent(matchId ?? '')}`,
        { headers: { Authorization: `Bearer ${hostWireToken}` } },
      );
      expect(metaResponse.status(), await metaResponse.text()).toBe(200);
      const metaPayload = (await metaResponse.json()) as {
        readonly meta: {
          readonly config: { readonly fogOfWar?: boolean };
          readonly playerIds: readonly string[];
          readonly sideAssignments: readonly {
            readonly playerId: string;
            readonly side: 'player' | 'opponent';
          }[];
        };
      };
      expect(metaPayload.meta.config.fogOfWar).toBe(false);
      expect(metaPayload.meta.playerIds).toContain(hostToken.playerId);
      expect(metaPayload.meta.sideAssignments).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            playerId: hostToken.playerId,
            side: 'player',
          }),
        ]),
      );

      await markReady(hostPage, 'alpha-1');
      await markReady(guestPage, 'bravo-1');

      const launchButton = hostPage.getByRole('button', {
        name: 'Launch match',
      });
      await expect(launchButton).toBeEnabled({ timeout: 20_000 });
      await launchButton.click();

      await expect(hostPage.getByTestId('networked-game-surface')).toBeVisible({
        timeout: 30_000,
      });
      await expect(guestPage.getByTestId('networked-game-surface')).toBeVisible(
        { timeout: 30_000 },
      );
      await expect(
        hostPage.getByTestId('unit-token-player-1-atlas-as7-d'),
      ).toBeVisible({ timeout: 20_000 });
      await expect(
        guestPage.getByTestId('unit-token-opponent-1-marauder-mad-3r'),
      ).toBeVisible({ timeout: 20_000 });

      await expect(hostPage.getByTestId('phase-name')).toContainText(
        /Initiative/i,
      );
      const advance = battleAdvance(hostPage);
      await expect(advance).toBeEnabled({ timeout: 10_000 });
      await advance.click();
      const { winner, first } = await deferToOtherSeat(hostPage, guestPage);

      await expect(hostPage.getByTestId('phase-name')).toContainText(
        /Movement/i,
        { timeout: 20_000 },
      );
      await expect(guestPage.getByTestId('phase-name')).toContainText(
        /Movement/i,
        { timeout: 20_000 },
      );

      await expect(first.getByTestId('movement-band-walk')).toBeAttached();
      await expect(first.getByTestId('movement-band-run')).toBeAttached();
      await expect(winner.getByTestId('movement-bands')).toHaveCount(0);

      await first.setViewportSize({ width: 1440, height: 900 });
      await checkPlayerBoard(first);
      const actor = first === hostPage ? 'atlas' : 'marauder';
      await expect(first.getByTestId('compact-focus')).toContainText(
        new RegExp(actor, 'i'),
      );
      await expect(pass(first)).toBeEnabled();
      await expect(pass(winner)).toHaveCount(0);
      await first.screenshot({ path: info.outputPath('hosted-movement.png') });
      const menu = battleMenu(first);
      const log = first.getByTestId('event-log-toggle');
      await openBattleDetails(first, 'Match details');
      await expect(first.getByTestId('lobby-match-header')).toBeVisible();
      await expect(
        first.getByTestId('networked-surface-side').getByTestId('eject-button'),
      ).toBeVisible();
      await first.screenshot({ path: info.outputPath('hosted-menu.png') });
      await first.getByTestId('concede-button').click();
      await first.getByTestId('concede-button-cancel').click();
      await expect(battlePanel(first)).toHaveAttribute(
        'data-battle-panel',
        'details',
      );
      await closeBattlePanel(first);
      await expect(menu).toBeFocused();
      const layers = await mapTools(first, 'Terrain');
      const costs = layers.getByTestId('overlay-toggle-movement');
      const arcs = layers.getByTestId('overlay-toggle-arcs');
      const arcShape = first.getByTestId('firing-arc-overlay');
      await expect(arcShape).toHaveAttribute(
        'data-arc-presentation',
        'subdued',
      );
      await expect(costs).toHaveAttribute('aria-pressed', 'false');
      await costs.click();
      await expect(first.getByTestId('movement-overlay')).toBeAttached();
      await mapTools(first, 'Targeting');
      await arcs.click();
      await expect(arcShape).toHaveCount(0);
      await expect(arcs).toHaveAttribute('aria-pressed', 'false');
      await mapTools(first, 'Terrain');
      await expect(costs).toHaveAttribute('aria-pressed', 'true');
      await costs.click();
      await mapTools(first, 'Targeting');
      await arcs.click();
      await expect(arcShape).toBeAttached();
      await expect(first.getByTestId('movement-overlay')).toHaveCount(0);
      await closeBattlePanel(first);
      const sentBeforeDraft = sentIntents.get(first) ?? 0;
      for (const size of [
        { width: 390, height: 640 },
        { width: 375, height: 560 },
        { width: 320, height: 568 },
        { width: 740, height: 360 },
      ]) {
        await first.setViewportSize(size);
        await checkPlayerBoard(first);
        await expect(first.getByTestId('compact-focus')).toContainText(
          new RegExp(actor, 'i'),
        );
        const orders = first.getByTestId('compact-orders');
        await expect(orders).toBeInViewport({ ratio: 1 });
        await expect(first.getByTestId('facing-picker-trigger')).toBeInViewport(
          { ratio: 1 },
        );
        await first.screenshot({
          path: info.outputPath('hosted-movement-' + size.width + '.png'),
        });
        if (size.width === 390) continue;
        if (size.width === 375) {
          await menu.tap();
          await log.tap();
          await expect(first.getByTestId('event-log-search')).toBeFocused();
          await first.screenshot({
            path: info.outputPath('hosted-history-375.png'),
          });
          await first.keyboard.press('Escape');
          await expect(menu).toBeFocused();
          const targeting = first.getByTestId('compact-targeting');
          await targeting.tap();
          const sight = first.getByTestId('overlay-toggle-los');
          const area = first.getByTestId('los-area');
          if ((await sight.getAttribute('aria-pressed')) === 'false')
            await sight.tap();
          await targeting.tap();
          await expect(area).toBeVisible();
          const origin = await area.getAttribute('data-origin');
          const destination = await plotHostedWalk(first, 'touch');
          await expect(area).not.toHaveAttribute('data-origin', origin!);
          const tip = await area.getAttribute('data-origin');
          expect('hex-' + tip?.replace(',', '-')).toBe(destination);
          await expect(
            area.locator('[data-sight="clear"]').first(),
          ).toBeVisible();
          await first.screenshot({
            animations: 'disabled',
            path: info.outputPath('hosted-sight-375.png'),
          });
          await targeting.tap();
          await sight.tap();
          await targeting.tap();
          await expect(area).toHaveCount(0);
          await expect(first.getByTestId('movement-lock-in-btn')).toBeEnabled();
          await orders.tap();
        } else await plotHostedWalk(first, 'touch');
        await proveHostedFacingDraft(
          first,
          info,
          'hosted-facing-' + size.width,
        );
        await removeHostedLeg(first);
        if (await battlePanel(first).isVisible()) await closeBattlePanel(first);
        expect(sentIntents.get(first) ?? 0).toBe(sentBeforeDraft);
      }
      await first.getByTestId('projection-rotate-right').tap();
      await first.getByTestId('reset-view-btn').tap();
      await first.setViewportSize({ width: 1440, height: 900 });
      // A browser scroll-to-control must leave the map and controls in view.
      const stationary = await holdPosition(first);
      await stationary.evaluate((button) =>
        button.scrollIntoView({ block: 'start', inline: 'start' }),
      );
      await closeBattlePanel(first);
      await checkPlayerBoard(first);
      const openingBudget = await checkHostedMovementBudget(first, actor);
      expect(openingBudget.run.budget).toBeGreaterThan(
        openingBudget.walk.budget,
      );
      expect(sentIntents.get(first) ?? 0).toBe(sentBeforeDraft);
      // Umbrella 6.4's cold-reload clause: a hard reload mid-match
      // resumes the SAME session from the stored wire identity - the
      // rejoined view shows live authoritative state (the advanced
      // phase), not a lobby, a fresh match, or an auth failure.
      // Falsification: clear the guest's sessionStorage before the
      // reload and this times out at the phase assertion.
      await guestPage.reload({ waitUntil: 'domcontentloaded' });
      await expect(guestPage.getByTestId('phase-name')).toContainText(
        /Movement/i,
        { timeout: 30_000 },
      );
      await expect(
        guestPage.getByTestId('unit-token-opponent-1-marauder-mad-3r'),
      ).toBeVisible({ timeout: 20_000 });

      await expect(pass(first)).toBeEnabled({ timeout: 20_000 });
      // Both the deferring seat and the active mover rejoin, regardless
      // of who won initiative. Reconnect one at a time.
      await hostPage.reload({ waitUntil: 'domcontentloaded' });
      await expect(hostPage.getByTestId('phase-name')).toHaveText('Movement', {
        timeout: 30_000,
      });
      await expect(pass(first)).toBeEnabled({ timeout: 20_000 });
      await expect(pass(winner)).toHaveCount(0);
      await expect(first.getByTestId('movement-band-walk')).toBeAttached();
      await expect(first.getByTestId('movement-band-run')).toBeAttached();
      const resumedBudget = await checkHostedMovementBudget(first, actor);
      expect(resumedBudget).toEqual(openingBudget);
      // Join after both player identities are established. The spectator
      // sees the current stage and the pieces but gets no order controls.
      const watchPassword = 'SpectatorPassword123!';
      const watcher = await seedIdentity(
        request,
        'Vault Observer E2E',
        watchPassword,
      );
      createdIdentityIds.push(watcher.id);
      // They find the running match in the hub's match browser.
      await spectatorPage.goto('/multiplayer', {
        waitUntil: 'domcontentloaded',
        timeout: 60_000,
      });
      await spectatorPage
        .getByPlaceholder('Vault password')
        .fill(watchPassword);
      await spectatorPage.getByRole('button', { name: 'Mint token' }).click();
      await spectatorPage
        .locator(`a[href="/multiplayer/spectate/${matchId}"]`)
        .click();
      await expect(spectatorPage).toHaveURL(
        new RegExp(`/multiplayer/spectate/${matchId}$`),
        { timeout: 60_000 },
      );
      await spectatorPage
        .getByPlaceholder('Vault password')
        .fill(watchPassword);
      await spectatorPage.getByRole('button', { name: 'Watch match' }).click();
      await expect(
        spectatorPage.getByTestId('spectator-indicator'),
      ).toBeVisible({
        timeout: 30_000,
      });
      await expect(spectatorPage.getByTestId('phase-name')).toHaveText(
        'Movement',
      );
      await expect(pass(spectatorPage)).toHaveCount(0);
      await expect(spectatorPage.getByTestId('movement-bands')).toHaveCount(0);
      for (const page of viewers) {
        await expect(
          page.getByTestId('unit-token-player-1-atlas-as7-d'),
        ).toBeVisible();
        await expect(
          page.getByTestId('unit-token-opponent-1-marauder-mad-3r'),
        ).toBeVisible();
        await expect(page.locator('[data-miniature-asset]')).toHaveCount(0);
      }
      await expectHostedMapTools(spectatorPage);
      for (const [page, atlas, marauder] of [
        [hostPage, 'allied', 'opposing'],
        [guestPage, 'opposing', 'allied'],
        [spectatorPage, 'Player', 'Opponent'],
      ] as const) {
        for (const [unit, side] of [
          ['player-1-atlas-as7-d', atlas],
          ['opponent-1-marauder-mad-3r', marauder],
        ]) {
          const plate = page.locator(
            `[data-testid="tabletop-label"][data-unit-id="${unit}"]`,
          );
          const label = side === 'allied' ? plate.getByRole('button') : plate;
          await expect(label).toHaveAttribute(
            'aria-label',
            new RegExp(`, ${side}, facing `),
          );
        }
      }
      await spectatorPage.screenshot({
        path: info.outputPath('spectator-movement.png'),
      });
      await spectatorPage.setViewportSize({ width: 320, height: 568 });
      await expectHostedMapTools(spectatorPage);
      await expect(spectatorPage.getByTestId('turn-indicator')).toContainText(
        first === hostPage ? 'Player' : 'Opponent',
      );
      await spectatorPage.screenshot({
        path: info.outputPath('spectator-movement-320.png'),
      });
      const spectatorMenu = spectatorPage.getByTestId('networked-menu');
      await spectatorMenu.click();
      const exit = spectatorPage.getByRole('link', {
        name: 'Back to multiplayer hub',
      });
      await expect(exit).toHaveAttribute('href', '/multiplayer');
      await expect(exit).toBeInViewport({ ratio: 1 });
      await expect(spectatorPage.getByTestId('concede-button')).toHaveCount(0);
      await expect(spectatorPage.getByTestId('eject-button')).toHaveCount(0);
      await spectatorPage.keyboard.press('Escape');
      await expect(spectatorMenu).toBeFocused();
      await spectatorPage.getByTestId('event-log-toggle').click();
      await expect(spectatorPage.getByTestId('event-log-search')).toBeFocused();
      await spectatorPage.keyboard.press('Escape');
      await expect(spectatorPage.getByTestId('event-log-toggle')).toBeFocused();
      // A real stationary declaration is delivered to the other seat
      // after its lock. That late reveal must leave the other seat active.
      const hold = await holdPosition(first);
      await hold.click();
      await expect(pass(winner)).toBeEnabled();
      await expect(pass(first)).toHaveCount(0);
      await expect(winner.getByTestId('movement-band-walk')).toBeAttached();
      await expect(winner.getByTestId('movement-band-run')).toBeAttached();
      await expect(first.getByTestId('movement-bands')).toHaveCount(0);
      await winner.setViewportSize({ width: 1440, height: 900 });
      await checkHostedMovementBudget(
        winner,
        winner === hostPage ? 'atlas' : 'marauder',
      );
      await pass(winner).click();
      await expect(advance).toHaveText('Lock movement');
      await advancePhase(hostPage);

      for (const page of viewers) {
        await expect(page.getByTestId('phase-name')).toHaveText('Shooting');
      }
      await spectatorPage
        .getByTestId('unit-token-opponent-1-marauder-mad-3r')
        .click();
      await expect(
        spectatorPage.getByTestId('tabletop-label-target-marker'),
      ).toHaveCount(0);
      await expect(
        spectatorPage.getByTestId('declare-attack-button'),
      ).toHaveCount(0);
      await expect(
        spectatorPage.getByTestId('networked-action-bar'),
      ).toHaveCount(0);
      await expect(pass(winner)).toHaveCount(0);
      const enemyFor = (page: Page) =>
        page === guestPage
          ? 'player-1-atlas-as7-d'
          : 'opponent-1-marauder-mad-3r';
      await expect(
        winner.getByRole('combobox', { name: 'Target', exact: true }),
      ).toHaveCount(0);
      const beforeShots = sentIntents.get(first) ?? 0;
      const { fire, weaponIds } = await checkHostedTarget(
        first,
        enemyFor(first),
        info,
        'hosted-target',
      );
      expect(sentIntents.get(first) ?? 0).toBe(beforeShots);
      await fire.tap();
      await expect
        .poll(() => sentIntents.get(first) ?? 0)
        .toBe(beforeShots + 1);
      await first.setViewportSize({ width: 1440, height: 900 });
      await expect(pass(winner)).toBeEnabled();
      await expect(pass(first)).toHaveCount(0);
      // Both chassis names must fit, independent of who won initiative.
      const beforeUndo = sentIntents.get(winner) ?? 0;
      const { fire: secondFire } = await checkHostedTarget(
        winner,
        enemyFor(winner),
        info,
        'hosted-second-target',
      );
      await winner.setViewportSize({ width: 1440, height: 900 });
      await expect(secondFire).toBeEnabled();
      const undo = winner.getByRole('button', { name: 'Undo last shot' });
      await undo.click();
      await expect(secondFire).toHaveText('Fire 1');
      await expect(pass(winner)).toHaveCount(0);
      await undo.click();
      await expect(secondFire).toBeDisabled();
      await expect(pass(winner)).toHaveAccessibleName('Hold Fire');
      expect(sentIntents.get(winner) ?? 0).toBe(beforeUndo);
      await pass(winner).click();
      await expect
        .poll(() => sentIntents.get(winner) ?? 0)
        .toBe(beforeUndo + 1);
      for (const page of [hostPage, guestPage]) {
        await expect(battleAdvance(page)).toHaveText('Lock shooting');
        await expect(
          page.getByLabel('Shooting results', { exact: true }),
        ).toHaveCount(0);
      }
      await advancePhase(hostPage);
      for (const page of [hostPage, guestPage]) {
        await expect(await reviewShots(page)).toContainText('1 of');
        await expect(page.getByTestId('phase-name')).toHaveText(
          /^(Melee|Player wins|Opponent wins|Draw)$/,
        );
      }
      await checkPlayerBoard(first);
      await first.screenshot({ path: info.outputPath('hosted-result.png') });
      for (const size of [
        { width: 375, height: 560 },
        { width: 740, height: 360 },
      ]) {
        await first.setViewportSize(size);
        await checkPlayerBoard(first);
        await expect(
          first.getByRole('button', { name: /Review \d+ shots/ }),
        ).toHaveAttribute('aria-expanded', 'true');
        await expect(
          first.getByLabel('Shooting results', { exact: true }),
        ).toBeInViewport({
          ratio: 1,
        });
        await first.screenshot({
          path: info.outputPath('hosted-result-' + size.width + '.png'),
        });
      }
      // Whichever side shoots first has multiple weapons in range here.
      // The second side passes, so all reviewed shots are from the first.
      const review = first.getByLabel('Shooting results', { exact: true });
      const next = review.getByRole('button', { name: 'Next shot' });
      const previous = review.getByRole('button', { name: 'Previous shot' });
      const count = Number(
        (await review.innerText()).match(/\b1 of (\d+)\b/)?.[1],
      );
      expect(count).toBe(weaponIds.length);
      await expect(previous).toBeDisabled();
      const shotText = review.locator('p').first();
      await expect(review.getByTestId('shot-outcome')).toBeVisible();
      const attacker = first === hostPage ? 'Atlas' : 'Marauder';
      const expectResultTitle = async (view: Page | Locator, index: number) => {
        const title = view.getByTestId('shooting-review-position');
        await expect(title).toBeVisible();
        await expect(title).toHaveText(
          new RegExp('^(Shooting results · )?' + index + ' of ' + count + '$'),
        );
      };
      const readShot = async (index: number) => {
        await expectResultTitle(review, index);
        await expect(shotText.locator('strong').first()).toContainText(
          attacker,
        );
        await expect(shotText).toContainText(/rolled \d+, needed \d+\+/);
        const position = review.getByTestId('shooting-review-position');
        await expect(position).toHaveAttribute('data-shot-sequence', /^\d+$/);
        return {
          text: await shotText.textContent(),
          sequence: await position.getAttribute('data-shot-sequence'),
          weaponId: await position.getAttribute('data-weapon-id'),
        };
      };
      const results = [await readShot(1)];
      await next.focus();
      for (let index = 2; index <= count; index++) {
        await next.press('Enter');
        results.push(await readShot(index));
        await expectResultTitle(winner, 1);
      }
      await expect(next).toBeDisabled();
      await expect(previous).toBeFocused();
      // Identical mounts may roll the same dice and produce the same sentence.
      expect(new Set(results.map((result) => result.sequence)).size).toBe(
        count,
      );
      expect(new Set(results.map((result) => result.weaponId))).toEqual(
        new Set(weaponIds),
      );
      for (let index = count - 1; index > 0; index--) {
        await previous.press('Enter');
        expect(await readShot(index)).toEqual(results[index - 1]);
      }
      await expect(previous).toBeDisabled();
      await expect(next).toBeFocused();
      await reviewHostedHistory(first, info);
      const outcome = await first.getByTestId('phase-name').innerText();
      await expect(spectatorPage.getByTestId('phase-name')).toHaveText(outcome);
      await expect(winner.getByTestId('phase-name')).toHaveText(outcome);
      if (outcome !== 'Melee') {
        await expect(spectatorPage.getByTestId('turn-indicator')).toHaveText(
          'Complete',
        );
        // The turn counter still announces the final turn to screen readers.
        // No player has the next activation once the match is over.
        await expect(spectatorPage.getByTestId('turn-number')).toHaveText('1');
        await expect(
          spectatorPage.getByTestId('phase-banner'),
        ).not.toContainText(
          /Melee|Your Turn|(?:Player|Opponent)(?: Side)?'s Turn/i,
        );
      }
      await expectResultTitle(spectatorPage, 1);
      await expectHostedMapTools(spectatorPage);
      await spectatorPage.getByRole('button', { name: 'Next shot' }).click();
      await expectResultTitle(spectatorPage, 2);
      const observerShot = spectatorPage
        .getByLabel('Shooting results', { exact: true })
        .locator('p')
        .first();
      const rolled = results[1].text!.match(/rolled \d+, needed \d+\+/)![0];
      await expect(observerShot).toContainText(rolled);
      await expectResultTitle(winner, 1);
      await spectatorPage.screenshot({
        path: info.outputPath('spectator-results-320.png'),
      });
      const observerReview = spectatorPage.getByLabel('Shooting results', {
        exact: true,
      });
      const before = await observerReview.boundingBox();
      await observerReview
        .getByRole('button', { name: 'Hide shooting results' })
        .click();
      const show = observerReview.getByRole('button', {
        name: 'Show shooting results',
      });
      await expect(show).toBeFocused();
      await expect(show).toHaveAttribute('aria-expanded', 'false');
      await expect(observerReview.locator('p')).toHaveCount(0);
      const after = await observerReview.boundingBox();
      if (!before || !after) throw new Error('Shooting review is missing');
      expect(after.width * after.height).toBeLessThan(
        (before.width * before.height) / 3,
      );
      expect((await show.boundingBox())?.height).toBeGreaterThanOrEqual(44);
      await spectatorPage.screenshot({
        path: info.outputPath('spectator-hidden-320.png'),
      });
      await show.click();
      await expect(observerShot).toContainText(rolled);
      await expectResultTitle(winner, 1);
      await spectatorMenu.click();
      await exit.click();
      await expect(spectatorPage).toHaveURL(/\/multiplayer$/);
      await expect(
        spectatorPage.getByTestId('networked-game-surface'),
      ).toHaveCount(0);
      expect(observerFrames).toContain('SessionJoin');
      expect(observerFrames).not.toContain('Intent');

      // A lethal volley ends the match immediately. Otherwise end it during
      // melee so both seats always exercise the final, read-only board.
      if (outcome === 'Melee') {
        await openBattleDetails(guestPage, 'Match details');
        await guestPage.getByTestId('concede-button').click();
        await guestPage.getByTestId('concede-button-confirm').click();
      }
      for (const page of [hostPage, guestPage]) {
        await expect(page.getByTestId('phase-name')).toHaveText(
          outcome === 'Melee' ? 'Player wins' : outcome,
        );
        await expect(battlePhase(page)).toHaveAccessibleDescription(
          'Battle complete.',
        );
        await expect(battlePhase(page)).not.toContainText('left');
        await expect(battleAdvance(page)).toHaveCount(0);
        await expect(pass(page)).toHaveCount(0);
        await expect(page.getByTestId('compact-orders')).toHaveCount(0);
        await openBattleDetails(page, 'Match details');
        await expect(page.getByTestId('networked-surface-side')).toBeVisible();
        await expect(page.getByTestId('concede-button')).toHaveCount(0);
        await expect(page.getByTestId('eject-button')).toHaveCount(0);
        await closeBattlePanel(page);
        await checkPlayerBoard(page);
        await expect(await reviewShots(page)).toContainText('1 of 2');
      }
      await first.screenshot({
        path: info.outputPath('hosted-final-volley.png'),
      });
      for (const page of viewers)
        await expect(page.locator('[data-miniature-asset]')).toHaveCount(0);
      expect(requestedModels).toEqual([]);
    } catch (error) {
      // Record the playable state before the cleanup closes the match.
      for (const [index, page] of [hostPage, guestPage].entries()) {
        if (
          await page
            .getByTestId('networked-game-surface')
            .isVisible()
            .catch(() => false)
        ) {
          await page
            .screenshot({
              path: info.outputPath(
                index === 0
                  ? 'host-before-cleanup.png'
                  : 'guest-before-cleanup.png',
              ),
              timeout: 3_000,
            })
            .catch(() => undefined);
        }
      }
      failures.push(error);
    } finally {
      try {
        if (matchId && hostWireToken) {
          const deleteMatchResponse = await request.delete(
            `/api/multiplayer/matches/${encodeURIComponent(matchId)}`,
            {
              headers: { Authorization: `Bearer ${hostWireToken}` },
              timeout: 60_000,
            },
          );
          expect(
            [200, 404].includes(deleteMatchResponse.status()),
            await deleteMatchResponse.text(),
          ).toBe(true);
        }
      } catch (error) {
        failures.push(error);
      }
      const cleanup = await Promise.allSettled([
        deleteIdentities(request, createdIdentityIds),
        ...viewers.map((page) => page.context().close()),
      ]);
      for (const result of cleanup)
        if (result.status === 'rejected') failures.push(result.reason);
    }
    if (failures.length === 1) throw failures[0];
    if (failures.length > 1)
      throw new AggregateError(failures, 'Battle and cleanup failures');
  });
});
