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

import { createMatch } from './helpers/createMatch';
import {
  e2eRunId,
  RUN_ID_HEADER,
  seedIdentity,
} from './helpers/gmTwoPlayerMatchFlow';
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
import { expectNoOverlap } from './helpers/layout';
import { expectClearBoard, showPad } from './helpers/mobileBattle';
import {
  aimWheelAtFirstTarget,
  battleAdvance,
  battleMenu,
  battlePanel,
  battlePhase,
  expectCompactShot,
  expectLongWinner,
  closeBattlePanel,
  mapTools,
  moveStep,
  openBattleDetails,
  openOrders,
  reviewShots,
} from './helpers/sharedBattle';

const HOST_PASSWORD = 'HostPassword123!';
const GUEST_PASSWORD = 'GuestPassword123!';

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

/** Measure the rendered size directly. Subtracting the corners of a
 * transformed quad can turn a 44px side into 43.999985px in Chromium. */
async function expectBoardControl(control: Locator) {
  await expect(control).toBeInViewport({ ratio: 1 });
  const side = await control.evaluate((el) => {
    const { width, height } = el.getBoundingClientRect();
    return Math.min(width, height);
  });
  expect(Number(side.toFixed(3)), control.toString()).toBeGreaterThanOrEqual(
    44,
  );
}

/** Players and watchers share the skirmish controls. */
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
  const phone = await page.locator('[data-phone-battle]').isVisible();
  const reviewing = page.getByRole('region', {
    name: 'Shooting Results',
    exact: true,
  });
  const checkControl = async (control: string) => {
    const button = page.getByTestId(control);
    await expectBoardControl(button);
    await button.click({ trial: true, timeout: 2500 });
  };
  if (phone) {
    await expectClearBoard(page, 'Hosted board');
    await expect(page.getByTestId('compact-map')).toBeHidden();
    await expect(page.getByTestId('reset-view-btn')).toBeHidden();
    // Checking the open result must leave the selected shot unchanged.
    if (await reviewing.isVisible()) return;
    await battleMenu(page).click();
    await expectClearBoard(page, 'Hosted tools');
  }
  for (const id of ['compact-map', 'compact-terrain', 'compact-targeting'])
    await checkControl(id);
  if (phone) await mapTools(page, 'View');
  for (const id of ['reset-view-btn', 'zoom-in-btn', 'zoom-out-btn'])
    await checkControl(id);
  if (phone) await closeBattlePanel(page);
}

async function checkHostedTarget(
  page: Page,
  enemyId: string,
  info: TestInfo,
  prefix: string,
) {
  await page.setViewportSize({ width: 1440, height: 900 });
  const wheel = page.getByTestId('attack-weapon-palette');
  await expect(page.getByTestId('lock-facing')).toBeVisible();
  await expect(wheel).toHaveCount(0);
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
  const { fire, targetId, ids } = await aimWheelAtFirstTarget(page);
  expect(targetId).toBe(enemyId);
  expect(ids.length).toBeGreaterThan(1);
  for (const width of [1440, 320, 375]) {
    await page.setViewportSize({ width, height: width === 1440 ? 900 : 568 });
    await checkPlayerBoard(page);
    await expect(wheel).toBeInViewport({ ratio: 1 });
    const focus = page.getByTestId('attack-focused-target');
    await expect(focus).toHaveAttribute('data-target-id', enemyId);
    await expect(focus).toBeInViewport({ ratio: 1 });
    await focus.click({ trial: true });
    await expect(fire).toBeInViewport({ ratio: 1 });
    await expect(fire).toBeEnabled();
    await fire.click({ trial: true, timeout: 3000 });
    await expect(pass(page)).toHaveCount(0);
    const undo = page.getByRole('button', { name: 'Undo last order' });
    await expect(undo).toBeInViewport({ ratio: 1 });
    await undo.click({ trial: true, timeout: 3000 });
    const turn = page.getByTestId('attack-twist-control');
    const modifiers = page.getByTestId('compact-shot-modifiers');
    // The torso is locked: one press on Edit facing brings its control back.
    await expect(turn).toBeHidden();
    if (width === 1440) {
      const edit = page.getByRole('button', { name: 'Edit facing' });
      await edit.click({ trial: true, timeout: 3000 });
      const undoBox = (await undo.boundingBox())!;
      const editBox = (await edit.boundingBox())!;
      expect(editBox.x + editBox.width).toBeLessThanOrEqual(undoBox.x);
    }
    await expect(modifiers).toBeHidden();
    await page.getByTestId('shot-details').click();
    await expect(modifiers).toBeVisible();
    await closeBattlePanel(page);
    await expect(fire).toHaveText(String(ids.length));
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
  return { fire, weaponIds: ids };
}

async function proveHostedFacingDraft(
  page: Page,
  info: TestInfo,
  prefix: string,
) {
  const facing = page.getByTestId('facing-picker-selection');
  const heading = page.locator(
    '[data-waypoint-last="true"] [data-route-facing]',
  );
  const before = (await facing.textContent())!;
  const initial = (await heading.getAttribute('data-route-facing'))!;
  await showPad(page);
  const turn = (name: string) =>
    page.getByRole('button', { name, exact: true });
  for (const label of ['Turn left', 'Turn right']) {
    const control = turn(label);
    await expectBoardControl(control);
  }
  await turn('Turn right').tap();
  await expect(facing).not.toHaveText(before);
  await expect(heading).not.toHaveAttribute('data-route-facing', initial);
  await page.screenshot({ path: info.outputPath(prefix + '.png') });
  await turn('Turn left').tap();
  await expect(facing).toHaveText(before);
  await expect(heading).toHaveAttribute('data-route-facing', initial);
  await expect(
    (await openOrders(page)).getByTestId('budget-option-run'),
  ).toBeVisible();
  await expect(page.getByTestId('movement-lock-in-btn')).toBeEnabled();
}

/** A short random volley must also exercise the long-report scroll limit. */
async function expectScrollableShot(page: Page) {
  const metrics = await page.getByTestId('shot-description').evaluate((el) => {
    const extra = document.createTextNode(
      ' 5 to Right Arm, 5 to Left Torso, 5 to Right Leg, 5 stopped by cover.'.repeat(
        3,
      ),
    );
    const start = el.scrollTop;
    try {
      el.append(extra);
      el.scrollTop = el.scrollHeight;
      return {
        lines: el.clientHeight / parseFloat(getComputedStyle(el).lineHeight),
        scrolled: el.scrollTop,
        remaining: el.scrollHeight - el.clientHeight - el.scrollTop,
        overflow: getComputedStyle(el).overflowY,
      };
    } finally {
      extra.remove();
      el.scrollTop = start;
    }
  });
  expect(metrics.lines).toBe(3);
  expect(metrics.overflow).toBe('auto');
  expect(metrics.scrolled).toBeGreaterThan(0);
  expect(Math.abs(metrics.remaining)).toBeLessThanOrEqual(1);
}

/** A watcher has the map controls of a player and nothing to order. */
async function expectWatcherBoard(page: Page) {
  await checkPlayerBoard(page);
  await expect(page.getByTestId('spectator-indicator')).toBeInViewport({
    ratio: 1,
  });
  await expect(pass(page)).toHaveCount(0);
  await expect(battleAdvance(page)).toHaveCount(0);
  await expect(page.getByTestId('compact-orders')).toHaveCount(0);
  await expect(moveStep(page)).toHaveCount(0);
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
            '[data-testid="phase-name"]',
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
              '[data-map-fit-inset], [aria-label="Shooting Results"]',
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
  // On touch the keyboard would cover the log, so the search waits for a tap.
  await expect(page.getByTestId('event-log-close')).toBeFocused();
  const shots = list.locator(
    '[data-testid="event-row"]:is([data-event-icon="attack"], [data-event-icon="miss"])',
  );
  await expect(shots.first()).toBeVisible();
  // The full sentence: who fires, the weapon, the outcome.
  const sentence = (await shots.first().getAttribute('title'))!;
  expect(sentence).toMatch(/ (hit|missed)\b.* \(rolled \d+/);
  const weapon = (await shots.first().getAttribute('data-event-text'))!;
  expect(sentence).toContain(`${weapon} `);
  expect(weapon).not.toMatch(/^(warhammer-|battlemaster-|Attack$)/i);
  expect(sentence).not.toContain('_');
  await page.screenshot({
    animations: 'disabled',
    path: info.outputPath('hosted-history-after-volley.png'),
  });
  await expect
    .soft(drawer.getByTestId('event-log-turn'))
    .toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await expect(search).toHaveCount(0);
  await expectClearBoard(page, 'Hosted history in landscape');
  expect((await list.boundingBox())!.height).toBeGreaterThanOrEqual(88);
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
  await expectClearBoard(page, 'Hosted history in portrait');
  await expect
    .poll(() => drawer.evaluate((el) => el.scrollWidth - el.clientWidth))
    .toBe(0);
  const rows = list.getByTestId('event-row');
  await expect(rows.first()).toBeVisible();
  expect(
    await rows.evaluateAll((nodes) =>
      nodes.every((el) => el.scrollWidth <= el.clientWidth),
    ),
  ).toBe(true);
  await drawer.getByTestId('event-log-search-open').tap();
  await expect(search).toBeFocused();
  await search.fill(weapon);
  await expectClearBoard(page, 'Hosted history search');
  const current = list.locator('[aria-current="true"]');
  await expect(current).toContainText(weapon);
  await expect(current.locator('mark').first()).toHaveText(weapon);
  await expect
    .poll(() =>
      current.evaluate((row) => {
        const scroller = row.closest('[data-testid="event-log-content"]')!;
        const view = scroller.getBoundingClientRect();
        const match = row.getBoundingClientRect();
        const whole = (rect: DOMRect) =>
          rect.top >= view.top && rect.bottom <= view.bottom;
        if (!whole(match)) return false;
        const neighbors = [
          row.previousElementSibling,
          row.nextElementSibling,
        ].flatMap((item) => (item ? [item.getBoundingClientRect()] : []));
        const smaller = Math.min(...neighbors.map((rect) => rect.height));
        const spare = scroller.clientHeight - match.height;
        // When only two entries fit, centering cuts through both neighbors.
        if (smaller > spare / 2 && smaller <= spare) {
          return neighbors.some(whole);
        }
        const midpoint =
          (match.top + match.bottom - view.top - view.bottom) / 2;
        // The first and last results can be clamped at the ends of the log.
        if (midpoint < 0 && scroller.scrollTop < 1) return true;
        if (
          midpoint > 0 &&
          scroller.scrollTop + scroller.clientHeight >=
            scroller.scrollHeight - 1
        )
          return true;
        return Math.abs(midpoint) < 3;
      }),
    )
    .toBe(true);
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
  await expect(count).toHaveText(/^2 of \d+/);
  await expect(current).toHaveAttribute('data-row-id', second!);
  await expect(current).toBeInViewport({ ratio: 1 });
  await search.click();
  await page.keyboard.press('Escape');
  await expect(search).toHaveValue('');
  await expect(search).toBeFocused();
  await expect(list.locator('mark')).toHaveCount(0);
  // The phone keeps the map in sight and scrolls through every entry.
  // A fall or injury can add more entries to this live match.
  const history = list.getByTestId('event-log-list');
  const entries = history.getByRole('listitem');
  const total = Number(await entries.first().getAttribute('aria-setsize'));
  expect(total).toBeGreaterThanOrEqual(6);
  await history.press('Home');
  await expect(history.locator('[aria-posinset="1"]')).toBeInViewport({
    ratio: 1,
  });
  await expect(
    drawer.locator('[data-wheel-rim][data-scrolling]'),
  ).toBeVisible();
  for (let index = 1; index <= total; index++) {
    const row = history
      .locator(`[aria-posinset="${index}"]`)
      .getByTestId('event-row');
    await row.scrollIntoViewIfNeeded();
    await expect(row).toBeInViewport({ ratio: 1 });
  }
  await history.press('Home');
  await page.screenshot({
    animations: 'disabled',
    path: info.outputPath('hosted-history-320.png'),
  });
  // Even the shortest outcome must exercise paging. Check the oldest
  // entry itself, then return to the newest without losing the search.
  await page.setViewportSize({ width: 320, height: 360 });
  await expect
    .poll(() => list.evaluate((el) => el.scrollHeight - el.clientHeight))
    .toBeGreaterThan(0);
  await history.press('End');
  const oldest = history.locator(`[aria-posinset="${total}"]`);
  // The browser rounds scrollHeight to whole pixels. Check both lines
  // and the exact scroll limit, independent of fractional row padding.
  await expect(
    oldest.getByRole('heading', { name: 'Deployment' }),
  ).toBeInViewport({ ratio: 1 });
  await expect(
    oldest.getByText('Forces deployed', { exact: true }),
  ).toBeInViewport({ ratio: 1 });
  await expect
    .poll(() =>
      list.evaluate((el) => el.scrollHeight - el.clientHeight - el.scrollTop),
    )
    .toBe(0);
  await expectClearBoard(
    page,
    'Oldest hosted entry with search and jump to latest',
  );
  const rotation = page.getByTestId('isometric-rotation-controls');
  await expect(rotation).toBeHidden();
  await page.screenshot({
    animations: 'disabled',
    path: info.outputPath('hosted-history-end.png'),
  });
  await expect(search).toBeInViewport({ ratio: 1 });
  const latest = drawer.getByRole('button', { name: 'Jump to latest' });
  await expect.soft(latest).toHaveText('');
  await latest.tap();
  await expect(history).toBeFocused();
  await expect(history.locator('[aria-posinset="1"]')).toBeInViewport({
    ratio: 1,
  });
  await page.setViewportSize({ width: 320, height: 568 });
  await page.keyboard.press('Escape');
  await expect(drawer).toHaveCount(0);
  await expect(battleMenu(page)).toBeFocused();
  await expect(rotation).toBeVisible();
  await reviewShots(page);
  await expect(
    page.getByLabel('Shooting Results', { exact: true }),
  ).toContainText('1 of');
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

function seat(page: Page, slotId: string) {
  return page.locator(`[data-slot-id="${slotId}"]`);
}

async function expectSeatOccupied(page: Page, slotId: string): Promise<void> {
  const row = seat(page, slotId);
  await expect(row).toBeVisible({ timeout: 20_000 });
  await expect(row).not.toContainText('Open Seat', { timeout: 20_000 });
  await expect(row).not.toContainText('—');
}

async function markReady(page: Page, slotId: string): Promise<void> {
  const row = seat(page, slotId);
  await page.getByRole('button', { name: 'Ready', exact: true }).click();
  await expect(row.getByText('Ready', { exact: true })).toBeVisible({
    timeout: 15_000,
  });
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
      await hostPage.getByLabel('Vault Password').fill(HOST_PASSWORD);
      await hostPage.getByLabel('Display name').fill('Host Commander');
      await hostPage.getByLabel('Map radius').fill('4');
      await hostPage.getByLabel('Turn limit').fill('5');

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
        createMatch(hostPage, {
          'Alpha 1': 'Warhammer WHM-6R',
          'Bravo 1': 'BattleMaster BLR-1G',
        }),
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
            unitId: 'player-1-warhammer-whm-6r',
            unitRef: 'warhammer-whm-6r',
            name: 'Warhammer WHM-6R',
            side: 'player',
          }),
          expect.objectContaining({
            unitId: 'opponent-1-battlemaster-blr-1g',
            unitRef: 'battlemaster-blr-1g',
            name: 'BattleMaster BLR-1G',
            side: 'opponent',
          }),
        ]),
      );

      await expectSeatOccupied(hostPage, 'alpha-1');

      const guestIdentity = await seedIdentity(
        request,
        'Vault Guest E2E',
        GUEST_PASSWORD,
      );
      createdIdentityIds.push(guestIdentity.id);

      await guestPage.goto('/multiplayer');
      await expect(guestPage).toHaveURL(/\/multiplayer$/);
      await guestPage.getByLabel('Vault Password').fill(GUEST_PASSWORD);
      await guestPage.getByLabel('Room code').fill(roomCode ?? '');
      await Promise.all([
        guestPage.waitForURL(/\/multiplayer\/lobby\/[A-Z0-9]+$/, {
          timeout: 30_000,
        }),
        guestPage.getByRole('button', { name: 'Join match' }).click(),
      ]);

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
        hostPage.getByTestId('unit-token-player-1-warhammer-whm-6r'),
      ).toBeVisible({ timeout: 20_000 });
      await expect(
        guestPage.getByTestId('unit-token-opponent-1-battlemaster-blr-1g'),
      ).toBeVisible({ timeout: 20_000 });

      await expect(hostPage.getByTestId('phase-name')).toContainText(
        /Initiative/i,
      );
      const advance = battleAdvance(hostPage);
      await expect(advance).toBeEnabled({ timeout: 10_000 });
      await advance.click();
      const { winner, first } = await deferToOtherSeat(hostPage, guestPage);

      // Keep the acting side and phase in place while the live region
      // announces who moves first.
      const notice = winner.getByTestId('phase-change-announcer');
      await expect(notice).toBeVisible();
      await expect(notice).toHaveRole('status');
      await expect(notice).toContainText('moves first');
      const round = winner.locator('[data-battle-window="round"]');
      const widths = () =>
        round.evaluate((bar) => [
          bar.getBoundingClientRect().width,
          bar
            .querySelector('[data-testid="compact-status"]')!
            .getBoundingClientRect().width,
        ]);
      const during = await widths();
      const actorLabel = round.locator('[data-side]').filter({
        has: winner.getByTestId('sp-advance-phase-button'),
      });
      const messageList = round
        .locator('[data-battle-scroll] > [data-map-label-inset]')
        .filter({ has: notice });
      const phase = round.getByTestId('phase-name');
      await expect(messageList).toHaveCSS('opacity', '0');
      await expect(actorLabel).toHaveCSS('opacity', '1');
      await expect(phase).toContainText(/Movement/i);
      expect(
        await phase.evaluate((el) =>
          el.checkVisibility({ checkOpacity: true }),
        ),
      ).toBe(true);
      await expect(notice).toBeHidden();
      await expect(actorLabel).toHaveCSS('opacity', '1');
      expect(await widths()).toEqual(during);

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
      const actor = first === hostPage ? 'warhammer' : 'battlemaster';
      await expect(first.getByTestId('compact-focus')).toContainText(
        new RegExp(actor, 'i'),
      );
      await expect(pass(first)).toBeEnabled();
      await expect(pass(winner)).toHaveCount(0);
      await first.screenshot({ path: info.outputPath('hosted-movement.png') });
      const menu = battleMenu(first);
      const log = first.getByTestId('event-log-toggle');
      await openBattleDetails(first, 'Match Details');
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
          await expect(first.getByTestId('event-log-close')).toBeFocused();
          await first.screenshot({
            path: info.outputPath('hosted-history-375.png'),
          });
          await first.keyboard.press('Escape');
          await expect(menu).toBeFocused();
          await mapTools(first, 'Targeting');
          const sight = first.getByTestId('overlay-toggle-los');
          const area = first.getByTestId('los-area');
          if ((await sight.getAttribute('aria-pressed')) === 'false')
            await sight.tap();
          await closeBattlePanel(first);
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
          await mapTools(first, 'Targeting');
          await sight.tap();
          await closeBattlePanel(first);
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
      await mapTools(first, 'View');
      await first.getByTestId('reset-view-btn').tap();
      await closeBattlePanel(first);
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
        guestPage.getByTestId('unit-token-opponent-1-battlemaster-blr-1g'),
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
      await spectatorPage.getByLabel('Vault Password').fill(watchPassword);
      await spectatorPage.getByRole('button', { name: 'Sign In' }).click();
      await spectatorPage
        .locator(`a[href="/multiplayer/spectate/${matchId}"]`)
        .click();
      await expect(spectatorPage).toHaveURL(
        new RegExp(`/multiplayer/spectate/${matchId}$`),
        { timeout: 60_000 },
      );
      // The sign-in of the Multiplayer page still holds: no second password.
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
          page.getByTestId('unit-token-player-1-warhammer-whm-6r'),
        ).toBeVisible();
        await expect(
          page.getByTestId('unit-token-opponent-1-battlemaster-blr-1g'),
        ).toBeVisible();
        await expect(page.locator('[data-miniature-asset]')).toHaveCount(0);
      }
      await expectWatcherBoard(spectatorPage);
      for (const [page, warhammer, battlemaster] of [
        [hostPage, 'allied', 'opposing'],
        [guestPage, 'opposing', 'allied'],
        [spectatorPage, 'Player', 'Opponent'],
      ] as const) {
        for (const [unit, side] of [
          ['player-1-warhammer-whm-6r', warhammer],
          ['opponent-1-battlemaster-blr-1g', battlemaster],
        ]) {
          const plate = page.locator(
            `[data-testid="tabletop-label"][data-unit-id="${unit}"]`,
          );
          // A watcher's camera may follow either side.
          const label = side === 'opposing' ? plate : plate.getByRole('button');
          await expect(label).toHaveAttribute(
            'aria-label',
            new RegExp(`, ${side}, facing `),
          );
        }
      }
      await spectatorPage.screenshot({
        path: info.outputPath('spectator-movement.png'),
      });
      const exit = spectatorPage.getByRole('link', {
        name: 'Back to Multiplayer',
      });
      await spectatorPage.setViewportSize({ width: 1440, height: 900 });
      await openBattleDetails(spectatorPage, 'Match Details');
      await expect(exit).toBeInViewport({ ratio: 1 });
      await spectatorPage.screenshot({
        path: info.outputPath('spectator-details-1440.png'),
      });
      await closeBattlePanel(spectatorPage);
      await spectatorPage.setViewportSize({ width: 320, height: 568 });
      await expectWatcherBoard(spectatorPage);
      await expect(battlePhase(spectatorPage)).toHaveAccessibleDescription(
        new RegExp(
          `^${first === hostPage ? 'Player' : 'Opponent'} goes first\\. `,
        ),
      );
      await spectatorPage.screenshot({
        path: info.outputPath('spectator-movement-320.png'),
      });
      const spectatorMenu = battleMenu(spectatorPage);
      await openBattleDetails(spectatorPage, 'Match Details');
      await expect(exit).toHaveAttribute('href', '/multiplayer');
      await expect(exit).toBeInViewport({ ratio: 1 });
      await expectClearBoard(spectatorPage, 'Spectator Match Details');
      await spectatorPage.screenshot({
        path: info.outputPath('spectator-details-320.png'),
      });
      await expect(spectatorPage.getByTestId('concede-button')).toHaveCount(0);
      await expect(spectatorPage.getByTestId('eject-button')).toHaveCount(0);
      await spectatorPage.keyboard.press('Escape');
      await expect(spectatorMenu).toBeFocused();
      await spectatorMenu.click();
      await spectatorPage.getByTestId('event-log-toggle').click();
      await expect(spectatorPage.getByTestId('event-log-close')).toBeFocused();
      await spectatorPage.keyboard.press('Escape');
      await expect(spectatorMenu).toBeFocused();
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
        winner === hostPage ? 'warhammer' : 'battlemaster',
      );
      await pass(winner).click();
      await expect(advance).toHaveText('Lock Movement');
      await advancePhase(hostPage);

      for (const page of viewers) {
        await expect(page.getByTestId('phase-name')).toHaveText('Shooting');
      }
      // The marker over the acting unit never rests, so tap the other one.
      const idleUnit =
        first === hostPage
          ? 'opponent-1-battlemaster-blr-1g'
          : 'player-1-warhammer-whm-6r';
      await spectatorPage.getByTestId(`unit-token-${idleUnit}`).click();
      await expect(
        spectatorPage.getByTestId('tabletop-label-target-marker'),
      ).toHaveCount(0);
      await expect(spectatorPage.getByTestId('compact-targets')).toHaveCount(0);
      await expect(spectatorPage.getByTestId('volley-fire-button')).toHaveCount(
        0,
      );
      // The tap reads the unit, as it does for a player who may not shoot.
      await expect(
        spectatorPage.getByTestId('tactical-unit-inspector'),
      ).toBeVisible();
      await closeBattlePanel(spectatorPage);
      await expect(pass(winner)).toHaveCount(0);
      const enemyFor = (page: Page) =>
        page === guestPage
          ? 'player-1-warhammer-whm-6r'
          : 'opponent-1-battlemaster-blr-1g';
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
      // The enemy and all its weapons were one order.
      const undo = winner.getByRole('button', { name: 'Undo last order' });
      await undo.click();
      await expect(secondFire).toBeDisabled();
      await expect(pass(winner)).toHaveAccessibleName('Hold Fire');
      expect(sentIntents.get(winner) ?? 0).toBe(beforeUndo);
      await pass(winner).click();
      await expect
        .poll(() => sentIntents.get(winner) ?? 0)
        .toBe(beforeUndo + 1);
      for (const page of [hostPage, guestPage]) {
        await expect(battleAdvance(page)).toHaveText('Lock Shooting');
        await expect(
          page.getByLabel('Shooting Results', { exact: true }),
        ).toHaveCount(0);
      }
      await advancePhase(hostPage);
      for (const page of [hostPage, guestPage]) {
        await expect(await reviewShots(page)).toContainText('1 of');
        await expect(page.getByTestId('phase-name')).toHaveText(
          /^(Melee|You won|You lost|Draw)$/,
        );
      }
      await checkPlayerBoard(first);
      await first.screenshot({ path: info.outputPath('hosted-result.png') });
      const outcome = await first.getByTestId('phase-name').innerText();
      // A lethal volley opens the finished board immediately. The same
      // close control owns the count in either case.
      const shotToggle = first.getByRole('button', {
        name: 'Close Shots',
        exact: true,
      });
      await expect(shotToggle).toHaveAttribute(
        'aria-description',
        `${weaponIds.length} shots`,
      );
      for (const size of [
        { width: 375, height: 560 },
        { width: 740, height: 360 },
      ]) {
        await first.setViewportSize(size);
        await checkPlayerBoard(first);
        await expect(shotToggle).toHaveAttribute('aria-expanded', 'true');
        await expect(
          first.getByLabel('Shooting Results', { exact: true }),
        ).toBeInViewport({
          ratio: 1,
        });
        await first.screenshot({
          path: info.outputPath('hosted-result-' + size.width + '.png'),
        });
      }
      // Whichever side shoots first has multiple weapons in range here.
      // The second side passes, so all reviewed shots are from the first.
      const review = first.getByLabel('Shooting Results', { exact: true });
      const next = review.getByRole('button', { name: 'Next Shot' });
      const previous = review.getByRole('button', { name: 'Previous Shot' });
      const count = Number(
        (await review.innerText()).match(/\b1 of (\d+)\b/)?.[1],
      );
      expect(count).toBe(weaponIds.length);
      await expect(previous).toBeDisabled();
      const shotText = review.locator('p').first();
      await expect(review.getByTestId('shot-outcome')).toBeVisible();
      const attacker = first === hostPage ? 'Warhammer' : 'BattleMaster';
      const expectResultTitle = async (view: Page | Locator, index: number) => {
        const title = view.getByTestId('shooting-review-position');
        await expect(title).toBeVisible();
        await expect(title).toHaveText(
          new RegExp('^(Shooting Results · )?' + index + ' of ' + count + '$'),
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
      // Only the first player fired. A survivor keeps playing until the
      // guest concedes below. A spectator never sees a personal result.
      const victor =
        outcome === 'Melee'
          ? hostPage
          : outcome === 'Draw'
            ? null
            : outcome === 'You won'
              ? first
              : winner;
      const resultFor = (page: Page) =>
        !victor ? 'Draw' : page === victor ? 'You won' : 'You lost';
      const namedWinner = !victor
        ? 'Draw'
        : victor === hostPage
          ? 'Alpha wins'
          : 'Bravo wins';
      await expect(spectatorPage.getByTestId('phase-name')).toHaveText(
        outcome === 'Melee' ? outcome : namedWinner,
      );
      await expect(winner.getByTestId('phase-name')).toHaveText(
        outcome === 'Melee' ? outcome : resultFor(winner),
      );
      if (outcome !== 'Melee') {
        // No player has the next activation once the match is over.
        await expect(battlePhase(spectatorPage)).toHaveAccessibleDescription(
          'Battle complete.',
        );
        await expect(battlePhase(spectatorPage)).toContainText('Round 1');
        await expect(battlePhase(spectatorPage)).not.toContainText('left');
      }
      await expectWatcherBoard(spectatorPage);
      const watcherReview = await reviewShots(spectatorPage);
      await expectResultTitle(spectatorPage, 1);
      const camera = spectatorPage.getByTestId('map-viewport-sizer');
      const initialView = await camera.getAttribute('viewBox');
      const expectLiveShotClear = async () => {
        await expect(camera).toHaveAttribute('viewBox', initialView!);
        await expect(watcherReview).toBeInViewport({ ratio: 1 });
        await expect(spectatorPage.getByTestId('shot-summary')).toHaveCSS(
          'height',
          '44px',
        );
        await expect(async () => {
          for (const id of [
            'unit-token-player-1-warhammer-whm-6r',
            'unit-token-opponent-1-battlemaster-blr-1g',
            'reviewed-shot-marker',
            'compact-status',
            'isometric-rotation-controls',
          ]) {
            await expectNoOverlap(
              [
                { label: 'Live shots', locator: watcherReview },
                { label: id, locator: spectatorPage.getByTestId(id) },
              ],
              'Spectator at 320px',
            );
          }
        }).toPass({ timeout: 2000 });
      };
      if (outcome === 'Melee') await expectLiveShotClear();
      await spectatorPage.getByRole('button', { name: 'Next Shot' }).click();
      await expectResultTitle(spectatorPage, 2);
      const observerShot = spectatorPage
        .getByLabel('Shooting Results', { exact: true })
        .locator('p')
        .first();
      const rolled = results[1].text!.match(/rolled \d+, needed \d+\+/)![0];
      await expect(observerShot).toContainText(rolled);
      await expectResultTitle(winner, 1);
      const shotButton = spectatorPage.getByTestId('shot-summary');
      await expect(shotButton.getByTestId('shot-reading')).toContainText(
        /\d+ \/ \d+\+/,
      );
      if (outcome === 'Melee') {
        await expectLiveShotClear();
        await shotButton.click();
        await expectScrollableShot(spectatorPage);
        await expectLiveShotClear();
        await expectClearBoard(spectatorPage, 'Expanded spectator report');
        await shotButton.click();
        await expectLiveShotClear();
      }
      await expectClearBoard(spectatorPage, 'Spectator shooting results');
      await spectatorPage.screenshot({
        path: info.outputPath('spectator-results-320.png'),
      });
      await openBattleDetails(spectatorPage, 'Match Details');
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
        await openBattleDetails(guestPage, 'Match Details');
        await guestPage.getByTestId('concede-button').click();
        await guestPage.getByTestId('concede-button-confirm').click();
      }
      for (const page of [hostPage, guestPage]) {
        await expect(page.getByTestId('phase-name')).toHaveText(
          resultFor(page),
        );
        await expect(battlePhase(page)).toHaveAttribute('title', namedWinner);
        await expect(battlePhase(page)).toHaveAccessibleDescription(
          'Battle complete.',
        );
        await expect(battlePhase(page)).not.toContainText('left');
        await expect(battleAdvance(page)).toHaveCount(0);
        await expect(pass(page)).toHaveCount(0);
        await expect(page.getByTestId('compact-orders')).toHaveCount(0);
        await expect(moveStep(page)).toHaveCount(0);
        await openBattleDetails(page, 'Match Details');
        await expect(page.getByTestId('networked-surface-side')).toBeVisible();
        await expect(page.getByTestId('concede-button')).toHaveCount(0);
        await expect(page.getByTestId('eject-button')).toHaveCount(0);
        await closeBattlePanel(page);
        await checkPlayerBoard(page);
        await expect(await reviewShots(page)).toContainText(
          `1 of ${weaponIds.length}`,
        );
      }
      await first.screenshot({
        path: info.outputPath('hosted-final-volley.png'),
      });
      // The server hangs up on the finished battle. Both players keep its
      // board, result, replay and shots, with no order left to give.
      const hangUp = await request.delete(
        `/api/multiplayer/matches/${encodeURIComponent(matchId ?? '')}`,
        {
          headers: { Authorization: `Bearer ${hostWireToken}` },
          timeout: 60_000,
        },
      );
      expect(hangUp.status(), await hangUp.text()).toBe(200);
      for (const [name, page] of [
        ['host', hostPage],
        ['guest', guestPage],
      ] as const) {
        await expect(
          page.getByTestId('networked-game-surface'),
        ).toHaveAttribute('data-match-closed', 'true');
        const shots = page.getByRole('region', {
          name: 'Shooting Results',
          exact: true,
        });
        await expect(shots).toBeVisible();
        for (const size of [
          { width: 320, height: 480 },
          { width: 390, height: 480 },
          { width: 320, height: 568 },
          { width: 390, height: 844 },
          { width: 390, height: 320 },
          { width: 450, height: 320 },
          { width: 568, height: 320 },
          { width: 1440, height: 900 },
        ]) {
          await page.setViewportSize(size);
          await expect(page.getByTestId('match-closed-panel')).toHaveCount(0);
          await checkPlayerBoard(page);
          const phase = page.getByTestId('phase-name');
          await expect(phase).toHaveText(resultFor(page));
          await expect(battlePhase(page)).toHaveAttribute('title', namedWinner);
          await expect
            .poll(() => phase.evaluate((el) => el.scrollWidth - el.clientWidth))
            .toBeLessThanOrEqual(1);
          await expect(battlePhase(page)).toHaveAccessibleDescription(
            'Battle complete.',
          );
          const result = page.getByTestId('match-result');
          await expect(result).toContainText(/VICTORY|DEFEAT|DRAW/);
          const narrowReview = size.width === 390 && size.height === 320;
          if (narrowReview) await expect(result).toBeHidden();
          else
            await expect(
              result.getByRole('link', { name: 'Watch Replay' }),
            ).toHaveAttribute('href', /\/replay-library\?replay=/);
          await expect(battleAdvance(page)).toHaveCount(0);
          await expect(pass(page)).toHaveCount(0);
          await expect(page.getByTestId('compact-orders')).toHaveCount(0);
          await expect(moveStep(page)).toHaveCount(0);
          await expect(shots).toContainText(`1 of ${weaponIds.length}`);
          await expectCompactShot(shots);
          await expectLongWinner(page, 'Opponent wins');
          if (size.height <= 480) {
            const roll = page
              .getByTestId('reviewed-shot-marker')
              .locator('[data-shot-badge]');
            await expect(roll).toBeInViewport({ ratio: 1 });
            const clearRoll = () =>
              expect(async () =>
                expectNoOverlap(
                  [
                    {
                      label: 'Winner',
                      locator: page.locator('[data-battle-window="round"]'),
                    },
                    { label: 'Roll', locator: roll },
                    { label: 'Shots', locator: shots },
                  ],
                  'Final shots at ' + size.width,
                ),
              ).toPass({ timeout: 1500 });
            await clearRoll();
            const summary = shots.getByTestId('shot-summary');
            await summary.click();
            const description = shots.getByTestId('shot-description');
            await expect(description).toBeInViewport({ ratio: 1 });
            await clearRoll();
            await expectClearBoard(page, 'Expanded final shot');
            const lines = await description.evaluate(
              (el) =>
                el.clientHeight / parseFloat(getComputedStyle(el).lineHeight),
            );
            expect(lines).toBeCloseTo(Math.round(lines), 1);
            await summary.click();
            await expect(description).toBeHidden();
            await clearRoll();
          }
          if (narrowReview || size.height === 480) {
            await expectClearBoard(page, 'Finished shots on a short phone');
            await page.screenshot({
              path: info.outputPath(
                `${name}-short-shots-${size.width}x${size.height}.png`,
              ),
            });
            continue;
          }
          await page.screenshot({
            path: info.outputPath(`${name}-closed-shots-${size.width}.png`),
          });
          if (size.width === 320 || size.width === 390 || size.width === 1440) {
            const summary = shots.getByTestId('shot-summary');
            await summary.click();
            await expect(shots.getByTestId('shot-description')).toBeInViewport({
              ratio: 1,
            });
            if (size.width < 850) await expectClearBoard(page, 'Shot details');
            if (size.width >= 390) {
              const details = shots.getByTestId('shot-description');
              expect(
                await details.evaluate(
                  (el) => el.scrollHeight - el.clientHeight,
                ),
              ).toBeLessThanOrEqual(1);
            }
            await page.screenshot({
              path: info.outputPath(`${name}-shot-expanded-${size.width}.png`),
            });
            await summary.click();
          }
          await page.getByRole('button', { name: 'Close Shots' }).click();
          await expect(shots).toBeHidden();
          if (size.width < 850) await expectClearBoard(page, 'Finished board');
          await page.screenshot({
            path: info.outputPath(`${name}-closed-${size.width}.png`),
          });
          await reviewShots(page);
        }
        await openBattleDetails(page, 'Match Details');
        await expect(page.getByTestId('concede-button')).toHaveCount(0);
        await expect(page.getByTestId('eject-button')).toHaveCount(0);
        await expect(
          page.getByRole('link', { name: 'Back to Multiplayer' }),
        ).toBeVisible();
        // A finished volley keeps the shot count, inbox and replay controls
        // alongside Details. Check both sides of the whole-row breakpoints.
        for (const [width, height] of [
          [320, 480],
          [360, 640],
          [480, 320],
          [568, 320],
          [640, 320],
          [844, 320],
        ]) {
          await page.setViewportSize({ width, height });
          await expect(battlePanel(page)).toBeInViewport({ ratio: 1 });
          await expect(page.getByTestId('compact-round-bar')).toHaveCSS(
            'height',
            '44px',
          );
          await expectClearBoard(page, 'Match Details after a volley');
          await page.screenshot({
            path: info.outputPath(`${name}-volley-details-${width}.png`),
          });
        }
        await closeBattlePanel(page);
      }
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
