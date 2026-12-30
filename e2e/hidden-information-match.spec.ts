/**
 * A hosted match with hidden information, by two players and a watcher in
 * their own browsers, and one a game master runs. Each player chooses a unit
 * in the lobby. What each browser receives is read off its socket and its
 * requests: nothing may name an enemy design before a unit of that side has
 * found it.
 *
 * @tags @game @multiplayer
 */
import {
  expect,
  test,
  type APIRequestContext,
  type Browser,
  type Page,
  type TestInfo,
} from '@playwright/test';

import { measurePage } from '../scripts/qc/ui-score/measurePage';
import { chooseBattleValue } from './helpers/battleChoices';
import { concede } from './helpers/coopMission';
import { chooseUnit, createMatch } from './helpers/createMatch';
import {
  advancePhase,
  deferToOtherSeat,
  passActivations,
} from './helpers/gmTwoPlayerTurns';
import { plotGroundRoute } from './helpers/interactiveQuickSkirmish';
import { openBattleObjective } from './helpers/sharedBattle';
import {
  openBattleDetails,
  openOrders,
  showEventLogToggle,
} from './helpers/sharedBattle';

const PASSWORD = 'HiddenMatch123!';
const HEADERS = {
  'x-playwright-e2e-run-id': process.env.PLAYWRIGHT_E2E_RUN_ID ?? '',
};
const MINE = 'player-1';
const THEIRS = 'opponent-1';

interface ISeat {
  readonly page: Page;
  /** Everything the match socket sent this browser, in order. */
  readonly received: string[];
  /** Every answer about matches this browser got to a request. */
  readonly answers: string[];
}

async function openSeat(browser: Browser): Promise<ISeat> {
  const context = await browser.newContext({
    hasTouch: true,
    viewport: { width: 1440, height: 900 },
  });
  const page = await context.newPage();
  const received: string[] = [];
  page.on('websocket', (socket) => {
    if (new URL(socket.url()).pathname.endsWith('/api/multiplayer/socket'))
      socket.on('framereceived', ({ payload }) =>
        received.push(payload.toString()),
      );
  });
  const answers: string[] = [];
  page.on('response', (response) => {
    if (/\/api\/(multiplayer|matches)\b/.test(response.url()))
      response.text().then(
        (text) => answers.push(`${response.url()} ${text}`),
        // A page that moves on drops its answers.
        () => undefined,
      );
  });
  return { page, received, answers };
}

/** Takes one screenshot per name into this test's output folder. */
function shotInto(info: TestInfo) {
  return (page: Page, name: string) =>
    page.screenshot({
      animations: 'disabled',
      path: info.outputPath(`${name}.png`),
    });
}

/** Removes the identities a test seeded; its cleanup, so no status check. */
async function removeIdentities(
  request: APIRequestContext,
  ids: readonly string[],
): Promise<void> {
  if (ids.length > 0)
    await request.delete('/api/e2e/vault-identity', {
      headers: HEADERS,
      data: { ids },
    });
}

async function identity(
  request: APIRequestContext,
  displayName: string,
): Promise<string> {
  const response = await request.post('/api/e2e/vault-identity', {
    headers: HEADERS,
    data: { displayName, password: PASSWORD },
  });
  expect(response.status(), await response.text()).toBe(201);
  return ((await response.json()) as { readonly id: string }).id;
}

async function ready(page: Page, slot: string): Promise<void> {
  await page.getByRole('button', { name: 'Ready', exact: true }).click();
  await expect(
    page.locator(`[data-slot-id="${slot}"]`).getByText('Ready', {
      exact: true,
    }),
  ).toBeVisible({ timeout: 15_000 });
}

/** Plots the walk that ends nearest the middle row, toward the enemy. */
async function walkForward(page: Page): Promise<void> {
  const cells = page.locator(
    '[data-reachable="true"][data-movement-option-costs*="walk:"]',
  );
  await expect(cells.first()).toBeAttached({ timeout: 15_000 });
  const nearest = await cells.evaluateAll((nodes) =>
    nodes
      .filter((node) =>
        /walk:reachable/.test(
          node.getAttribute('data-movement-option-states') ?? '',
        ),
      )
      .map((node) => node.getAttribute('data-testid') ?? '')
      .sort(
        (a, b) =>
          Math.abs(Number(/-?\d+$/.exec(a.replace(/^hex-/, ''))?.[0])) -
          Math.abs(Number(/-?\d+$/.exec(b.replace(/^hex-/, ''))?.[0])),
      )
      .at(0),
  );
  await plotGroundRoute(page, 'mouse', nearest);
  const walk = (await openOrders(page)).getByTestId('budget-option-walk');
  await walk.click();
  await expect(walk).toHaveAttribute('aria-pressed', 'true');
  await page.getByTestId('movement-lock-in-btn').click();
}

/** Everything about the match this browser was told, by whatever way. */
const told = ({ received, answers }: ISeat): string =>
  [...received, ...answers].join('\n');

/** The frames of the battle itself, without the lobby around it. */
const battle = ({ received }: ISeat): string =>
  received.filter((text) => text.includes('fog_view_updated')).join('\n');

/** The page as a phone and as a desktop show it; it stays at desktop size. */
async function pictures(
  info: TestInfo,
  page: Page,
  name: string,
): Promise<void> {
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    if (name === 'declare-result') {
      // The single details list scrolls on a phone. Check that the host
      // can reach the correction even while a proposal is open.
      const correction = page.getByTestId('networked-gm-correction');
      await correction.scrollIntoViewIfNeeded();
      await correction
        .getByRole('button', { name: 'Correct a Value' })
        .click({ trial: true });
      await expect(correction).toBeInViewport({
        ratio: 1,
      });
      // A phone keeps the camera tools inside the menu at the round bar.
      await page
        .getByTestId(width === 390 ? 'compact-menu' : 'reset-view-btn')
        .click({ trial: true });
    }
    if (name === 'both-notices' || name === 'told-after-reload') {
      await info.attach(`${name}-${width}-measurements`, {
        body: JSON.stringify(await page.evaluate(measurePage)),
        contentType: 'application/json',
      });
    }
    await page.screenshot({
      animations: 'disabled',
      path: info.outputPath(`${name}-${width}.png`),
    });
  }
}

interface IBattleMessage {
  readonly event?: {
    readonly payload?: {
      readonly events?: readonly {
        readonly type: string;
        readonly payload: unknown;
      }[];
    };
  };
}

/** What this browser was told of corrections, in order. */
const corrections = ({ received }: ISeat): readonly unknown[] =>
  received
    .filter((text) => text.includes('fog_view_updated'))
    .flatMap(
      (text) =>
        (JSON.parse(text) as IBattleMessage).event?.payload?.events ?? [],
    )
    .filter(({ type }) => type === 'gm_correction_applied')
    .map(({ payload }) => payload);

/** Creates the match and returns its room code; the picture is optional. */
async function hostMatch(
  page: Page,
  displayName: string,
  beforeCreate?: () => Promise<void>,
  hidden = true,
): Promise<string> {
  await page.goto('/multiplayer');
  await page.getByLabel('Vault Password').fill(PASSWORD);
  await page.getByLabel('Display name').fill(displayName);
  await page.getByLabel('Map radius').fill('8');
  await page.getByLabel('Turn limit').fill('5');
  await page
    .getByLabel('Hidden Information')
    .selectOption(hidden ? 'identified' : '');
  await beforeCreate?.();
  // In an open match the host chooses the units before the lobby.
  if (hidden) await page.getByRole('button', { name: 'Create Match' }).click();
  else await createMatch(page);
  await page.waitForURL(/\/multiplayer\/lobby\/[A-Z0-9]+$/, {
    timeout: 90_000,
  });
  return new URL(page.url()).pathname.split('/').at(-1)!;
}

async function joinMatch(page: Page, roomCode: string): Promise<void> {
  await page.goto('/multiplayer');
  await page.getByLabel('Vault Password').fill(PASSWORD);
  await page.getByLabel('Room code').fill(roomCode);
  await page.getByRole('button', { name: 'Join match' }).click();
  await page.waitForURL(/\/multiplayer\/lobby\/[A-Z0-9]+$/, {
    timeout: 30_000,
  });
}

const unit = (page: Page, id: string) => page.getByTestId(`unit-token-${id}`);

/** Waits for the short notice of what the own side found. Call it before the
 * step that finds it: the notice goes by itself. */
const foundNotice = (page: Page, text: string): Promise<void> =>
  page
    .getByTestId('found-notice')
    .filter({ hasText: text })
    .waitFor({ timeout: 60_000 });

/** From the next load on, the page's line loses its orders when told to. */
async function breakableLine(page: Page): Promise<{ losesOrders: boolean }> {
  const line = { losesOrders: false };
  await page.routeWebSocket(
    (url) => url.pathname.endsWith('/api/multiplayer/socket'),
    (route) => {
      const server = route.connectToServer();
      route.onMessage((message) => {
        const { kind } = JSON.parse(message.toString()) as { kind: string };
        if (!(line.losesOrders && kind === 'Intent')) server.send(message);
      });
    },
  );
  return line;
}

/**
 * A game master hosts, Bravo and then Alpha join, and the duel is launched.
 * Each identity is added to `identities` as soon as it exists.
 */
async function launchHiddenDuel(
  request: APIRequestContext,
  master: ISeat,
  alpha: ISeat,
  bravo: ISeat,
  identities: string[],
): Promise<void> {
  identities.push(await identity(request, 'Game Master'));
  const roomCode = await hostMatch(master.page, 'Game Master');
  // The first seat is the host's until they leave it.
  identities.push(await identity(request, 'Player Bravo'));
  await joinMatch(bravo.page, roomCode);
  await chooseUnit(bravo.page, 'Bravo 1', 'BattleMaster BLR-1G');
  await ready(bravo.page, 'bravo-1');
  await master.page.getByRole('button', { name: 'Leave Seat' }).click();
  identities.push(await identity(request, 'Player Alpha'));
  await joinMatch(alpha.page, roomCode);
  await chooseUnit(alpha.page, 'Alpha 1', 'Warhammer WHM-6R');
  await ready(alpha.page, 'alpha-1');
  await master.page.getByRole('button', { name: 'Launch match' }).click();
  await expect(unit(alpha.page, MINE)).toBeVisible({ timeout: 30_000 });
  await expect(unit(bravo.page, THEIRS)).toBeVisible({ timeout: 30_000 });
}

test('each side and a watcher learn of the enemy only by finding it', async ({
  browser,
  request,
}, info) => {
  test.setTimeout(240_000);
  const host = await openSeat(browser);
  const guest = await openSeat(browser);
  const watcher = await openSeat(browser);
  const identities: string[] = [];
  const shot = shotInto(info);
  const both = async (page: Page, name: string) => {
    await shot(page, `${name}-1440`);
    await page.setViewportSize({ width: 390, height: 844 });
    await shot(page, `${name}-390`);
    await page.setViewportSize({ width: 1440, height: 900 });
  };
  try {
    identities.push(await identity(request, 'Hidden Host'));
    const roomCode = await hostMatch(host.page, 'Hidden Host', async () => {
      await shot(host.page, 'create-match-1440');
      await host.page.setViewportSize({ width: 390, height: 844 });
      await host.page.getByLabel('Hidden Information').scrollIntoViewIfNeeded();
      await shot(host.page, 'create-match-390');
      await host.page.setViewportSize({ width: 1440, height: 900 });
    });

    identities.push(await identity(request, 'Hidden Guest'));
    await joinMatch(guest.page, roomCode);
    await expect(
      guest.page.getByRole('button', { name: 'Ready', exact: true }),
    ).toBeDisabled();
    await both(guest.page, 'lobby-before');
    await guest.page
      .getByRole('button', { name: 'Bravo 1 Unit: Choose Unit' })
      .click();
    await both(guest.page, 'lobby-picker');
    await guest.page.keyboard.press('Escape');
    await chooseUnit(host.page, 'Alpha 1', 'Warhammer WHM-6R');
    await chooseUnit(guest.page, 'Bravo 1', 'BattleMaster BLR-1G');
    await ready(host.page, 'alpha-1');
    await ready(guest.page, 'bravo-1');
    // Nothing on the enemy's seat tells of a unit.
    for (const [seat, enemy] of [
      [host, 'bravo-1'],
      [guest, 'alpha-1'],
    ] as const)
      await expect(
        seat.page.locator(`[data-slot-id="${enemy}"]`),
      ).not.toContainText(/unit|chosen/i);
    // Both see who leads and where the running record is kept.
    for (const { page } of [host, guest]) {
      const roles = page.getByTestId('match-roles');
      await expect(roles).toContainText('The App');
      await expect(roles).toContainText('Only the Rules');
      await expect(roles).toContainText('Nobody');
      await expect(roles).toContainText(
        'The battle and its secrets exist only on Hidden Host’s computer.',
      );
    }
    await both(host.page, 'lobby-host');
    await both(guest.page, 'lobby-guest');

    // A reload brings back the own choice and nobody else's.
    await guest.page.reload();
    await expect(
      guest.page.getByRole('button', {
        name: 'Bravo 1 Unit: BattleMaster BLR-1G',
      }),
    ).toBeVisible({ timeout: 30_000 });
    expect(told(host)).toMatch(/warhammer/i);
    expect(told(host)).not.toMatch(/battlemaster/i);
    expect(told(guest)).toMatch(/battlemaster/i);
    expect(told(guest)).not.toMatch(/warhammer/i);
    await host.page.getByRole('button', { name: 'Launch match' }).click();

    await expect(unit(host.page, MINE)).toBeVisible({ timeout: 30_000 });
    await expect(unit(guest.page, THEIRS)).toBeVisible({ timeout: 30_000 });
    await expect(unit(host.page, THEIRS)).toHaveCount(0);
    await expect(unit(guest.page, MINE)).toHaveCount(0);
    await shot(host.page, 'start-1440');

    identities.push(await identity(request, 'Hidden Watcher'));
    await watcher.page.goto('/multiplayer');
    await watcher.page.getByLabel('Vault Password').fill(PASSWORD);
    await watcher.page.getByRole('button', { name: 'Sign In' }).click();
    await watcher.page
      .getByRole('link', { name: 'Watch Hidden Host vs Hidden Guest' })
      .first()
      .click();
    await expect(watcher.page.getByTestId('spectator-indicator')).toBeVisible({
      timeout: 30_000,
    });
    for (const id of [MINE, THEIRS])
      await expect(unit(watcher.page, id)).toHaveCount(0);

    // Nobody has met: nothing names what the other side brought.
    expect(battle(guest)).toMatch(/battlemaster/i);
    expect(told(guest)).not.toMatch(/warhammer/i);
    expect(battle(host)).toMatch(/warhammer/i);
    expect(battle(host)).not.toMatch(/opponent-1/i);
    expect(told(host)).not.toMatch(/battlemaster/i);
    expect(told(watcher)).not.toMatch(
      /warhammer|battlemaster|opponent-1|player-1/i,
    );

    await advancePhase(host.page, guest.page);
    const { winner, first } = await deferToOtherSeat(host.page, guest.page);
    // Fourteen hexes apart, and sensors reach ten.
    const contact = foundNotice(guest.page, 'New Contact');
    for (const page of [first, winner]) await walkForward(page);
    await contact;
    for (const { page } of [host, guest, watcher])
      for (const id of [MINE, THEIRS])
        await expect(unit(page, id)).toBeVisible({ timeout: 15_000 });

    // A contact: something is there, and no more.
    expect(told(guest)).not.toMatch(/warhammer/i);
    expect(told(host)).not.toMatch(/battlemaster/i);
    await unit(guest.page, MINE).click();
    await shot(guest.page, 'contact-1440');

    // The phase ends with the unit in sight: its design is known now.
    const identified = foundNotice(guest.page, 'Identified: Warhammer');
    await passActivations(host.page, guest.page);
    await advancePhase(host.page, guest.page);
    await identified;
    await expect
      .poll(() => battle(guest), { timeout: 15_000 })
      .toMatch(/warhammer/i);
    await shot(guest.page, 'identified-1440');
    await shot(watcher.page, 'watcher-1440');
    for (const [seat, name] of [
      [guest, 'identified-390'],
      [watcher, 'watcher-390'],
    ] as const) {
      await seat.page.setViewportSize({ width: 390, height: 844 });
      await shot(seat.page, name);
    }

    // A reload gives the same picture back.
    await guest.page.reload();
    await expect(unit(guest.page, MINE)).toBeVisible({ timeout: 30_000 });

    // The log says what the side found, after a reload and after the battle too.
    await guest.page.setViewportSize({ width: 1440, height: 900 });
    const found = guest.page
      .getByTestId('event-log-content')
      .getByRole('listitem')
      .filter({ hasText: /Found/ });
    // The newest first.
    const steps = [/Rough Condition/, /Position/];
    await (await showEventLogToggle(guest.page)).click();
    await expect(found).toHaveText(steps);
    await both(guest.page, 'found-logged');
    await openBattleDetails(host.page, 'Match Details');
    await concede(host.page);
    await expect.poll(() => battle(guest)).toMatch(/"record":/);
    await guest.page.reload();
    await (await showEventLogToggle(guest.page)).click();
    await expect(found).toHaveText(steps);
    await both(guest.page, 'found-after-the-battle');
  } finally {
    await Promise.all(
      [host, guest, watcher].map(({ page }) => page.context().close()),
    );
    await removeIdentities(request, identities);
  }
});

test('a host without a seat runs the battle and reveals a unit by hand', async ({
  browser,
  request,
}, info) => {
  test.setTimeout(180_000);
  const master = await openSeat(browser);
  const guest = await openSeat(browser);
  const identities: string[] = [];
  const shot = shotInto(info);
  try {
    identities.push(await identity(request, 'Game Master'));
    const roomCode = await hostMatch(master.page, 'Game Master');
    identities.push(await identity(request, 'Hidden Player'));
    await joinMatch(guest.page, roomCode);
    await chooseUnit(guest.page, 'Bravo 1', 'BattleMaster BLR-1G');
    await ready(guest.page, 'bravo-1');

    await master.page.getByRole('button', { name: 'Leave Seat' }).click();
    await master.page.getByRole('button', { name: /^Set AI: Alpha/ }).click();
    for (const { page } of [master, guest]) {
      const roles = page.getByTestId('match-roles');
      await expect(roles).toContainText(
        page === master.page
          ? 'You are the game master.'
          : 'Game Master runs the battle.',
      );
      await expect(page.getByTestId('match-setup')).toContainText(
        'The rules decide the result.',
      );
      await expect(roles).toContainText(
        page === master.page
          ? 'You and the Rules'
          : 'The Rules and Game Master',
      );
      await expect(roles).toContainText(
        'The battle exists only on Game Master’s computer.',
      );
      await expect(roles).not.toContainText('secrets');
    }
    await chooseUnit(master.page, 'Alpha 1', 'Warhammer WHM-6R');
    expect(told(master)).not.toMatch(/battlemaster/i);
    await pictures(info, master.page, 'game-master-lobby');
    await master.page.getByRole('button', { name: 'Launch match' }).click();

    for (const id of [MINE, THEIRS])
      await expect(unit(master.page, id)).toBeVisible({ timeout: 30_000 });
    await expect(unit(guest.page, THEIRS)).toBeVisible({ timeout: 30_000 });
    await expect(unit(guest.page, MINE)).toHaveCount(0);
    expect(battle(guest)).not.toMatch(/player-1/i);
    expect(told(guest)).not.toMatch(/warhammer/i);

    await master.page
      .getByRole('button', { name: /Reveal or Correct/ })
      .click();
    const row = master.page.getByTestId(`reveal-opponent-${MINE}`);
    await expect(row).toContainText('Not Found');
    await row.locator('summary').click();
    await shot(master.page, 'reveal-1440');
    await master.page.setViewportSize({ width: 390, height: 844 });
    await shot(master.page, 'reveal-390');
    await master.page.setViewportSize({ width: 1440, height: 900 });
    await row.getByRole('button', { name: 'Rough Condition' }).click();

    await expect(row).toContainText('Rough Condition', { timeout: 15_000 });
    await expect(row).toContainText('Seen on Round');
    await expect(unit(guest.page, MINE)).toBeVisible({ timeout: 15_000 });
    expect(battle(guest)).toMatch(/warhammer/i);
    await guest.page.getByRole('button', { name: 'Reset map view' }).click();
    // The map says whose word the place is.
    const mark = guest.page.getByTestId(`told-contact-${MINE}`);
    await expect(mark).toBeVisible();
    await expect(unit(master.page, MINE)).toBeVisible();
    await expect(master.page.getByTestId(`told-contact-${MINE}`)).toHaveCount(
      0,
    );
    await shot(guest.page, 'revealed-1440');
    await guest.page.setViewportSize({ width: 390, height: 844 });
    await expect(mark).toBeVisible();
    await shot(guest.page, 'revealed-390');
    await guest.page.setViewportSize({ width: 1440, height: 900 });

    // After a reload the game master still runs the battle and sees it all.
    const line = await breakableLine(master.page);
    await master.page.reload();
    for (const id of [MINE, THEIRS])
      await expect(unit(master.page, id)).toBeVisible({ timeout: 30_000 });
    await expect(
      master.page.getByRole('button', { name: /Reveal or Correct/ }),
    ).toBeVisible();

    // A reload does not swallow a reveal, and one answered stays answered.
    const notice = guest.page.getByTestId('reveal-notice');
    await expect(notice).toContainText('Warhammer');
    await guest.page.reload();
    await expect(notice).toContainText('Warhammer', { timeout: 30_000 });
    await pictures(info, guest.page, 'told-after-reload');
    await notice.getByRole('button', { name: 'Close reveal' }).click();
    const guestLine = await breakableLine(guest.page);
    await guest.page.reload();
    await expect(unit(guest.page, MINE)).toBeVisible({ timeout: 30_000 });
    await expect(notice).toHaveCount(0);

    // The line loses the next order, and the page with it.
    await master.page
      .getByRole('button', { name: /Reveal or Correct/ })
      .click();
    await row.locator('summary').click();
    line.losesOrders = true;
    await row.getByRole('button', { name: 'Everything' }).click();
    await master.page.waitForTimeout(1_000);
    await expect(notice).toHaveCount(0);
    line.losesOrders = false;
    await master.page.reload();
    const lastOrder = master.page.getByTestId('intent-notice-toast');
    await expect(lastOrder).toContainText(
      'Order accepted. Reveal Unit (1 of 2)',
      { timeout: 30_000 },
    );
    await master.page
      .getByRole('button', { name: /Show \d+ unread message/ })
      .click();
    await expect(lastOrder).toBeVisible();
    await lastOrder.getByRole('button', { name: 'Dismiss notice' }).click();
    await expect(lastOrder).toContainText(
      'Reveal Unit failed. Retry in GM Tools if needed.',
      { timeout: 30_000 },
    );
    await expect(notice).toHaveCount(0);
    await pictures(info, master.page, 'last-order');
    await lastOrder.getByRole('button', { name: 'Dismiss notice' }).click();
    await master.page.reload();
    await expect(unit(master.page, MINE)).toBeVisible({ timeout: 30_000 });
    await expect(lastOrder).toHaveCount(0);

    // A fresh click is required. Only now does the player learn of it.
    await master.page
      .getByRole('button', { name: /Reveal or Correct/ })
      .click();
    await row.locator('summary').click();
    await row.getByRole('button', { name: 'Everything' }).click();
    await expect(notice).toContainText('Warhammer');

    // A player who lost their line has both to read, one below the other.
    guestLine.losesOrders = true;
    await guest.page.getByRole('button', { name: 'Roll Initiative' }).click();
    await guest.page.waitForTimeout(1_000);
    guestLine.losesOrders = false;
    await guest.page.reload();
    const guestOrder = guest.page.getByTestId('intent-notice-toast');
    await expect(guestOrder).toContainText(
      'End Phase failed. Retry if still needed.',
      {
        timeout: 30_000,
      },
    );
    await expect(notice).toContainText('Warhammer');
    await guest.page
      .getByRole('button', { name: /Show \d+ unread message/ })
      .click();
    await expect(guestOrder).toBeVisible();
    await expect(notice).toBeVisible();
    for (const width of [390, 1440]) {
      await guest.page.setViewportSize({ width, height: 844 });
      const above = (await guestOrder.boundingBox())!;
      const below = (await notice.boundingBox())!;
      expect(below.y).toBeGreaterThanOrEqual(above.y + above.height);
    }
    await pictures(info, guest.page, 'both-notices');
  } finally {
    await Promise.all(
      [master, guest].map(({ page }) => page.context().close()),
    );
    await removeIdentities(request, identities);
  }
});

test('three sides hide from each other, and the game master tells one', async ({
  browser,
  request,
}, info) => {
  test.setTimeout(240_000);
  const master = await openSeat(browser);
  const alpha = await openSeat(browser);
  const bravo = await openSeat(browser);
  const charlie = await openSeat(browser);
  const players = [
    { seat: alpha, slot: 'Alpha 1', id: MINE, design: 'Warhammer WHM-6R' },
    { seat: bravo, slot: 'Bravo 1', id: THEIRS, design: 'BattleMaster BLR-1G' },
    {
      seat: charlie,
      slot: 'Charlie 1',
      id: 'side-3-1',
      design: 'Archer ARC-2R',
    },
  ];
  const nameOf = ({ design }: (typeof players)[number]) =>
    new RegExp(design.split(' ')[0]!, 'i');
  const identities: string[] = [];
  const both = (page: Page, name: string) => pictures(info, page, name);
  try {
    identities.push(await identity(request, 'Game Master'));
    const roomCode = await hostMatch(master.page, 'Game Master', async () => {
      await master.page.getByLabel('Team Size').selectOption('ffa-3');
      await both(master.page, 'three-create');
    });
    // The first seat is the host's until they leave it.
    for (const { seat, slot } of [players[1]!, players[2]!, players[0]!]) {
      if (slot === 'Alpha 1')
        await master.page.getByRole('button', { name: 'Leave Seat' }).click();
      identities.push(await identity(request, `Player ${slot}`));
      await joinMatch(seat.page, roomCode);
      // Seats go to whoever connects first, so the next one waits.
      await expect(
        seat.page.getByRole('button', { name: `${slot} Unit: ` }),
      ).toBeVisible({ timeout: 30_000 });
    }
    for (const { seat, slot, design } of players) {
      await chooseUnit(seat.page, slot, design);
      await ready(seat.page, slot.toLowerCase().replace(' ', '-'));
    }
    await master.page.getByRole('button', { name: 'Launch match' }).click();

    for (const { seat, id } of players) {
      await expect(unit(seat.page, id)).toBeVisible({ timeout: 30_000 });
      await expect(unit(master.page, id)).toBeVisible({ timeout: 30_000 });
      await expect(
        seat.page.locator('[data-testid^="unit-token-"]'),
      ).toHaveCount(1);
    }
    for (const player of players)
      for (const other of players)
        if (other !== player) {
          expect(told(player.seat)).not.toMatch(nameOf(other));
          expect(battle(player.seat)).not.toContain(other.id);
        }
    await both(charlie.page, 'three-start');

    // Charlie is told of Alpha's unit. Bravo is not, nor is Alpha.
    await master.page
      .getByRole('button', { name: /Reveal or Correct/ })
      .click();
    const row = master.page.getByTestId(`reveal-side-3-${MINE}`);
    await row.locator('summary').click();
    await both(master.page, 'three-reveal');
    await row.getByRole('button', { name: 'Rough Condition' }).click();
    await expect(unit(charlie.page, MINE)).toBeVisible({ timeout: 15_000 });
    expect(battle(charlie)).toMatch(/warhammer/i);
    expect(told(bravo)).not.toMatch(/warhammer/i);
    expect(battle(bravo)).not.toContain(MINE);
    await expect(
      master.page.getByTestId(`reveal-opponent-${MINE}`),
    ).toContainText('Not Found');
    const notice = charlie.page.getByTestId('reveal-notice');
    await expect(notice).toContainText('GM revealed Warhammer.');
    await expect(bravo.page.getByTestId('reveal-notice')).toHaveCount(0);
    await both(charlie.page, 'three-told');
    await notice.getByRole('button', { name: 'Show on Map' }).click();
    await expect(notice).toHaveCount(0);
    await both(charlie.page, 'three-shown');
    await (await showEventLogToggle(charlie.page)).click();
    await expect(
      charlie.page
        .getByTestId('event-log-content')
        .getByRole('listitem')
        .filter({ hasText: '(GM)' }),
    ).toContainText('Rough Condition');
    await both(charlie.page, 'three-logged');
  } finally {
    await Promise.all(
      [master, alpha, bravo, charlie].map(({ page }) => page.context().close()),
    );
    await removeIdentities(request, identities);
  }
});

test('a host who only watches corrects a value, and each side reads what it may know', async ({
  browser,
  request,
}, info) => {
  test.setTimeout(240_000);
  const master = await openSeat(browser);
  const alpha = await openSeat(browser);
  const bravo = await openSeat(browser);
  const seats = [master, alpha, bravo];
  const identities: string[] = [];
  const both = (page: Page, name: string) => pictures(info, page, name);
  const form = master.page.getByTestId('networked-gm-correction');
  const status = form.getByTestId('gm-correction-status');
  /** The host can leave the same topic open while the other seats move. */
  const openForm = async () => {
    if (!(await form.isVisible())) {
      await master.page
        .getByRole('button', { name: /Reveal or Correct/ })
        .click();
    }
    const edit = form.getByRole('button', {
      name: 'Correct a Value',
      exact: true,
    });
    if (await edit.isVisible()) await edit.click();
    await expect(form.getByLabel('Correction', { exact: true })).toBeVisible();
  };
  const correctHeat = async (id: string, heat: number) => {
    await chooseBattleValue(form.getByLabel('Unit', { exact: true }), id);
    await form.getByLabel('Heat', { exact: true }).fill(String(heat));
    await form.getByTestId('gm-correction-apply').click();
  };
  /** The newest correction in a player's log; an icon says that it is heat. */
  const logged = async (page: Page) => {
    await (await showEventLogToggle(page)).click();
    return page
      .getByTestId('event-log-content')
      .getByRole('listitem')
      .filter({ hasText: '(GM)' })
      .first();
  };
  try {
    await launchHiddenDuel(request, master, alpha, bravo, identities);

    await openForm();
    const kind = form.getByLabel('Correction', { exact: true });
    await chooseBattleValue(kind, { label: 'Initiative' });
    await expect(form).toContainText('Every side is told this at once.');
    await chooseBattleValue(kind, { label: 'Heat or Ammo' });

    // Out of sight: the other side is not told that anything happened.
    // The values are low, because a hot unit could not walk afterwards.
    await correctHeat(THEIRS, 3);
    await expect
      .poll(() => corrections(bravo), { timeout: 15_000 })
      .toEqual([{ family: 'heat', unitId: THEIRS, heat: 3 }]);
    await expect(status).toHaveText(
      'Corrected. Each side is told only what it may know.',
    );
    await both(master.page, 'correct');
    await correctHeat(MINE, 4);
    await expect
      .poll(() => corrections(alpha), { timeout: 15_000 })
      .toEqual([{ family: 'heat', unitId: MINE, heat: 4 }]);
    expect(corrections(bravo)).toHaveLength(1);
    expect(battle(alpha)).not.toContain(THEIRS);
    expect(battle(bravo)).not.toContain(MINE);

    await advancePhase(alpha.page, bravo.page);
    const { winner, first } = await deferToOtherSeat(alpha.page, bravo.page);
    for (const page of [first, winner]) await walkForward(page);
    await expect(unit(alpha.page, THEIRS)).toBeVisible({ timeout: 15_000 });
    await expect(unit(bravo.page, MINE)).toBeVisible({ timeout: 15_000 });

    await openForm();
    await chooseBattleValue(kind, { label: 'Heat or Ammo' });

    // Return to the host tools to reveal the unit, then reopen the editor.
    await form.getByRole('button', { name: 'Back to Match Details' }).click();
    await expect(
      form.getByRole('button', { name: 'Correct a Value' }),
    ).toBeFocused();
    // Bravo is told everything of Alpha's unit; Alpha only sees Bravo's.
    const row = master.page.getByTestId(`reveal-opponent-${MINE}`);
    await row.locator('summary').click();
    await row.getByRole('button', { name: 'Everything' }).click();
    await expect(row).toContainText('Bravo knows everything about this unit.', {
      timeout: 15_000,
    });
    await openForm();
    await chooseBattleValue(kind, { label: 'Heat or Ammo' });
    await correctHeat(MINE, 23);
    for (const seat of [alpha, bravo])
      await expect
        .poll(() => corrections(seat).at(-1), { timeout: 15_000 })
        .toEqual({ family: 'heat', unitId: MINE, heat: 23 });
    await correctHeat(THEIRS, 24);
    await expect
      .poll(() => corrections(bravo).at(-1), { timeout: 15_000 })
      .toEqual({ family: 'heat', unitId: THEIRS, heat: 24 });
    await expect
      .poll(() => corrections(alpha).at(-1), { timeout: 15_000 })
      .toEqual({ family: 'heat', unitId: THEIRS });
    expect(battle(alpha)).not.toMatch(/"heat":24\b/);

    await expect(await logged(bravo.page)).toContainText(
      'BattleMaster Heat 24 (GM)',
    );
    await expect(await logged(alpha.page)).toContainText('Heat corrected (GM)');
    await both(alpha.page, 'corrected-for-the-other-side');

    // Taking a side's last unit away ends the battle, and hides nothing more.
    await chooseBattleValue(kind, { label: 'Rescue a Unit' });
    await chooseBattleValue(form.getByLabel('Unit', { exact: true }), THEIRS);
    await expect(form).toContainText(
      'This ends the battle: no other side has a unit left. Everybody then sees everything that was hidden.',
    );
    await both(master.page, 'rescue');
    await form.getByTestId('gm-correction-apply').click();
    await expect(form).toHaveCount(0, { timeout: 15_000 });
    await expect
      .poll(() => battle(alpha), { timeout: 15_000 })
      .toMatch(/"heat":24\b/);
    for (const [seat, name] of [
      [master, 'ended-master'],
      [alpha, 'ended-player'],
    ] as const)
      await both(seat.page, name);
  } finally {
    await Promise.all(seats.map(({ page }) => page.context().close()));
    await removeIdentities(request, identities);
  }
});

test('a host who only watches goes back, and each side sees what it had seen then', async ({
  browser,
  request,
}, info) => {
  test.setTimeout(240_000);
  const master = await openSeat(browser);
  const alpha = await openSeat(browser);
  const bravo = await openSeat(browser);
  const seats = [master, alpha, bravo];
  const identities: string[] = [];
  const both = (page: Page, name: string) => pictures(info, page, name);
  const dialog = master.page.getByRole('dialog', {
    name: 'Rewind This Battle?',
  });
  const point = dialog.getByLabel('Go Back To', { exact: true });
  /** A new phase closes the panel. */
  const openRewind = async () => {
    await master.page
      .getByRole('button', { name: /Reveal or Correct/ })
      .click();
    await master.page.getByRole('button', { name: 'Rewind Battle…' }).click();
    await expect(dialog.getByTestId('gm-rewind-confirm')).toBeEnabled({
      timeout: 15_000,
    });
  };
  try {
    await launchHiddenDuel(request, master, alpha, bravo, identities);

    await advancePhase(alpha.page, bravo.page);
    const { winner, first } = await deferToOtherSeat(alpha.page, bravo.page);

    // Nobody has found anybody, so there is nothing to warn of.
    await openRewind();
    await expect(dialog.getByTestId('gm-rewind-learned')).toHaveCount(0);
    const before = await point.inputValue();
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await master.page.keyboard.press('Escape');

    for (const page of [first, winner]) await walkForward(page);
    await expect(unit(alpha.page, THEIRS)).toBeVisible({ timeout: 15_000 });
    await expect(unit(bravo.page, MINE)).toBeVisible({ timeout: 15_000 });

    await openRewind();
    await point.selectOption(before);
    const warning = dialog.getByTestId('gm-rewind-learned');
    await expect(warning).toContainText('AlphaFound 1 unit: BattleMaster.');
    await expect(warning).toContainText('BravoFound 1 unit: Warhammer.');
    await both(master.page, 'rewind-warning');
    const confirm = dialog.getByTestId('gm-rewind-confirm');
    await master.page.setViewportSize({ width: 390, height: 844 });
    await expect(confirm).toBeInViewport({ ratio: 1 });
    await master.page.setViewportSize({ width: 1440, height: 900 });
    await confirm.click();
    const receipt = master.page.getByRole('dialog', { name: 'Battle Rewound' });
    await expect(receipt).toContainText('The battle was taken back.', {
      timeout: 30_000,
    });
    await receipt.getByRole('button', { name: 'Close' }).click();

    for (const { page } of [alpha, bravo])
      await expect(
        page.getByText('The game master went back to Round 1, Initiative.'),
      ).toBeVisible({ timeout: 15_000 });
    await both(alpha.page, 'rewind-told');
    await expect(unit(alpha.page, THEIRS)).toHaveCount(0);
    await expect(unit(bravo.page, MINE)).toHaveCount(0);
    await expect(unit(alpha.page, MINE)).toBeVisible();
    for (const id of [MINE, THEIRS])
      await expect(unit(master.page, id)).toBeVisible();

    // The battle goes on from there, and finding each other counts again.
    const again = await deferToOtherSeat(alpha.page, bravo.page);
    for (const page of [again.first, again.winner]) await walkForward(page);
    await expect(unit(alpha.page, THEIRS)).toBeVisible({ timeout: 15_000 });
    await expect(unit(bravo.page, MINE)).toBeVisible({ timeout: 15_000 });
  } finally {
    await Promise.all(seats.map(({ page }) => page.context().close()));
    await removeIdentities(request, identities);
  }
});

test('a host who only watches an open battle goes back, and everybody is told', async ({
  browser,
  request,
}, info) => {
  test.setTimeout(240_000);
  const master = await openSeat(browser);
  const alpha = await openSeat(browser);
  const bravo = await openSeat(browser);
  const seats = [master, alpha, bravo];
  const identities: string[] = [];
  const dialog = master.page.getByRole('dialog', {
    name: 'Rewind This Battle?',
  });
  const point = dialog.getByLabel('Go Back To', { exact: true });
  const confirm = dialog.getByTestId('gm-rewind-confirm');
  const back = master.page.getByRole('button', { name: 'Rewind Battle…' });
  /** A new phase closes the panel. */
  const openPanel = () =>
    master.page.getByRole('button', { name: /Correct or Rewind/ }).click();
  try {
    identities.push(await identity(request, 'Game Master'));
    const roomCode = await hostMatch(
      master.page,
      'Game Master',
      undefined,
      false,
    );
    identities.push(await identity(request, 'Player Bravo'));
    await joinMatch(bravo.page, roomCode);
    await ready(bravo.page, 'bravo-1');
    await master.page.getByRole('button', { name: 'Leave Seat' }).click();
    identities.push(await identity(request, 'Player Alpha'));
    await joinMatch(alpha.page, roomCode);
    await ready(alpha.page, 'alpha-1');
    await master.page.getByRole('button', { name: 'Launch match' }).click();
    for (const { page } of seats)
      for (const name of ['Atlas', 'Marauder'])
        await expect(page.getByText(name, { exact: true }).first()).toBeVisible(
          { timeout: 30_000 },
        );

    await advancePhase(alpha.page, bravo.page);
    const { winner, first } = await deferToOtherSeat(alpha.page, bravo.page);
    await openPanel();
    await back.click();
    await expect(confirm).toBeEnabled({ timeout: 15_000 });
    const before = await point.inputValue();
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await master.page.keyboard.press('Escape');
    for (const page of [first, winner]) await walkForward(page);

    await openPanel();
    await expect(back).toBeVisible();
    await pictures(info, master.page, 'open-rewind-button');
    await back.click();
    await expect(confirm).toBeEnabled({ timeout: 15_000 });
    await point.selectOption(before);
    await expect(confirm).toBeEnabled({ timeout: 15_000 });
    await expect(dialog.getByTestId('gm-rewind-learned')).toHaveCount(0);
    await pictures(info, master.page, 'open-rewind-dialog');
    await confirm.click();
    const receipt = master.page.getByRole('dialog', { name: 'Battle Rewound' });
    await expect(receipt).toContainText('The battle was taken back.', {
      timeout: 30_000,
    });
    await receipt.getByRole('button', { name: 'Close' }).click();

    for (const { page } of [alpha, bravo])
      await expect(
        page.getByText('The game master went back to Round 1, Initiative.'),
      ).toBeVisible({ timeout: 15_000 });
    await pictures(info, alpha.page, 'open-rewind-told');

    // The battle goes on from there.
    const again = await deferToOtherSeat(alpha.page, bravo.page);
    for (const page of [again.first, again.winner]) await walkForward(page);
  } finally {
    await Promise.all(seats.map(({ page }) => page.context().close()));
    await removeIdentities(request, identities);
  }
});

test('a playing host proposes a result and the other side can decline or agree', async ({
  browser,
  request,
}, info) => {
  const host = await openSeat(browser);
  const guest = await openSeat(browser);
  const identities: string[] = [];
  try {
    identities.push(await identity(request, 'Proposing Host'));
    const roomCode = await hostMatch(host.page, 'Proposing Host', async () => {
      await host.page.locator('#cm-objective').selectOption('custom');
      await host.page
        .getByLabel('Objective Description')
        .fill('Hold the gate.');
    });
    await host.page.getByRole('button', { name: /^Set AI: Bravo/ }).click();
    const launch = host.page.getByRole('button', { name: 'Launch Match' });
    await expect(launch).toBeDisabled();
    await expect(launch).toHaveAccessibleDescription(
      /custom objective needs a player on each side.*leave your seat to become game master/i,
    );
    await pictures(info, host.page, 'custom-against-ai');
    await host.page.getByRole('button', { name: 'Remove AI' }).click();
    await expect(
      host.page.getByRole('button', { name: /^Set AI: Bravo/ }),
    ).toBeVisible();
    identities.push(await identity(request, 'Answering Guest'));
    await joinMatch(guest.page, roomCode);
    await chooseUnit(host.page, 'Alpha 1', 'Warhammer WHM-6R');
    await chooseUnit(guest.page, 'Bravo 1', 'BattleMaster BLR-1G');
    await ready(host.page, 'alpha-1');
    await ready(guest.page, 'bravo-1');
    await host.page.getByRole('button', { name: 'Launch match' }).click();
    await expect(unit(host.page, MINE)).toBeVisible({ timeout: 30000 });
    await openBattleDetails(host.page, 'Match Details');
    await expect(host.page.getByTestId('ruling')).toHaveCount(0);
    await host.page.getByTestId('declare-result').locator('summary').click();
    await pictures(info, host.page, 'declare-result');
    const propose = async () => {
      const control = host.page.getByTestId('declare-result');
      if ((await control.getAttribute('open')) === null)
        await control.locator('summary').click();
      await host.page.getByTestId('declare-result-player').click();
      await host.page.getByTestId('declare-result-player-confirm').click();
      await expect(guest.page.getByTestId('result-proposal')).toContainText(
        'Your opponent proposes that you lose. Accepting ends the battle.',
      );
    };
    await propose();
    await pictures(info, guest.page, 'answer-result');
    const goal = await openBattleObjective(guest.page);
    await goal.scrollIntoViewIfNeeded();
    await expect(goal).toBeInViewport({ ratio: 1 });
    await expect(goal).toHaveText(/\S/);
    expect(
      await goal.evaluate((node) => node.scrollWidth <= node.clientWidth),
    ).toBe(true);
    await guest.page.keyboard.press('Escape');
    await guest.page
      .getByRole('button', { name: 'Decline', exact: true })
      .click();
    await expect(host.page.getByTestId('result-proposal')).toHaveCount(0);
    expect(told(host)).not.toMatch(/battlemaster/i);
    await propose();
    await guest.page
      .getByRole('button', { name: 'Accept Defeat', exact: true })
      .click();
    await expect.poll(() => battle(host)).toMatch(/"record":/);
  } finally {
    await Promise.all([host, guest].map(({ page }) => page.context().close()));
    await removeIdentities(request, identities);
  }
});
