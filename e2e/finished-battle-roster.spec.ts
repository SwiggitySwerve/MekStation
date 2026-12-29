/** @spec docs/features/playing-a-battle.md#the-battle-screen */
import {
  expect,
  test,
  type Locator,
  type Page,
  type TestInfo,
} from '@playwright/test';

import {
  showForce,
  expectBattleRoster,
  expectReadableRoster,
} from './helpers/battleRail';
import {
  completePhase,
  deleteIdentities,
  launchOneVersusOne,
} from './helpers/gmTwoPlayerMatchFlow';
import { holdPosition } from './helpers/gmTwoPlayerTurns';
import { expectNoOverlap } from './helpers/layout';
import { expectClearBoard as expectClearMap } from './helpers/mobileBattle';
import { openBattleObjective } from './helpers/sharedBattle';
import {
  battlePanel,
  battlePhase,
  closeBattlePanel,
  expectBattleRoot,
  expectCompactShot,
  expectLongWinner,
  expectQuestionInset,
  openBattleDetails,
  showEventLogToggle,
} from './helpers/sharedBattle';
import { expectReadableWeapons } from './helpers/weaponLayout';

const DESKTOP = { width: 1440, height: 900 };

/** The full chassis and model must fit beside the tabs, including Full Names. */
async function expectSheetIdentity(panel: Locator, unit: string) {
  const name = panel.getByTestId('record-sheet-unit-name');
  await expect(name).toHaveText(unit);
  await expect(name).toBeInViewport({ ratio: 1 });
  const clipped = await name.evaluate((label) =>
    Math.max(
      label.scrollWidth - label.clientWidth,
      label.scrollHeight - label.clientHeight,
    ),
  );
  expect(clipped, `${unit} in the sheet heading`).toBeLessThanOrEqual(1);
  await expect(
    panel.getByTestId('record-sheet-side-badge').locator('> span'),
  ).toBeInViewport({ ratio: 1 });
}

/** The round, trophy and winner share one line on a short board. */
async function expectResultLine(page: Page) {
  await expectFullResultName(page);
  const status = battlePhase(page);
  const round = status.getByTestId('turn-number');
  const inset = await round.evaluate(
    (node) =>
      node.getBoundingClientRect().left -
      node.closest('[data-battle-window]')!.getBoundingClientRect().left,
  );
  if ((await status.getAttribute('aria-expanded')) !== 'true')
    expect(inset, 'Inset before the round number').toBeGreaterThanOrEqual(8);
  await expect(round.getByText('Round', { exact: true })).toBeHidden();
  const name = status.getByTestId('phase-name');
  const trophy = status.locator('[data-icon-name="trophy"]');
  const centers = await Promise.all(
    [round, trophy, name].map(async (item) => {
      const rect = (await item.boundingBox())!;
      return rect.y + rect.height / 2;
    }),
  );
  expect(
    Math.max(...centers) - Math.min(...centers),
    'Round and winner on one line',
  ).toBeLessThanOrEqual(1);
}

async function expectFullResultName(page: Page) {
  const winner = battlePhase(page).getByTestId('phase-name');
  await expect(winner).toBeVisible();
  const overflow = await winner.evaluate((el) => {
    const bar = el.closest('button')!.getBoundingClientRect();
    const name = el.getBoundingClientRect();
    return Math.max(
      el.scrollWidth - el.clientWidth,
      bar.top - name.top,
      name.bottom - bar.bottom,
    );
  });
  expect(
    overflow,
    'Winner at ' + page.viewportSize()!.width,
  ).toBeLessThanOrEqual(1);
}

async function fullUnitNames(page: Page) {
  const labels = page.getByTestId('tabletop-label');
  await expect(labels).toHaveCount(2);
  await expect(
    page.locator('[data-testid="tabletop-label"][data-detail="full"]'),
    'Full names at ' + page.viewportSize()!.width,
  ).toHaveCount(2);
  return labels.locator(':scope > g > rect:first-of-type');
}

async function expectClearUnitNames(page: Page, overlay?: Locator) {
  const names = await fullUnitNames(page);
  await expect(async () => {
    await expectNoOverlap(
      [
        { label: 'Result', locator: page.getByTestId('match-result') },
        ...(overlay ? [{ label: 'Open panel', locator: overlay }] : []),
        ...[0, 1].map((i) => ({
          label: 'Unit ' + i,
          locator: names.nth(i),
        })),
      ],
      'Map names',
    );
  }).toPass({ timeout: 2000 });
}

// A resize can paint a clear frame before the map refits and the name tags
// move. Wait for the whole layout to settle before checking clearance.
async function expectClearBoard(
  page: Page,
  panel: Locator,
  resultVisible = true,
) {
  const result = page.getByTestId('match-result');
  const models = page.getByTestId('tabletop-mech');
  const names = await fullUnitNames(page);
  await expect(models).toHaveCount(2);
  await expect(names).toHaveCount(2);
  await expect(result).toBeVisible({ visible: resultVisible });
  const overlays = [
    { label: 'Open panel', locator: panel },
    ...(resultVisible ? [{ label: 'Result', locator: result }] : []),
  ];
  const targets = [...overlays.map(({ locator }) => locator), models, names];
  let last = '';
  let stable = 0;
  await expect
    .poll(
      async () => {
        const boxes = await Promise.all(
          targets.map((locator) =>
            locator.evaluateAll((nodes) =>
              nodes.map((node) => node.getBoundingClientRect().toJSON()),
            ),
          ),
        );
        const current = JSON.stringify(boxes);
        stable = current === last ? stable + 1 : 0;
        last = current;
        return stable;
      },
      { intervals: [100], timeout: 5000 },
    )
    .toBeGreaterThanOrEqual(3);

  for (const [label, items] of [
    ['Unit', models],
    ['Name', names],
  ] as const) {
    await expectNoOverlap(
      [
        ...overlays,
        { label: label + ' 1', locator: items.first() },
        { label: label + ' 2', locator: items.last() },
      ],
      'Finished board at ' + page.viewportSize()!.width,
    );
  }
}

async function expectClearRoster(
  page: Page,
  panel: Locator,
  resultVisible = true,
) {
  await expectClearBoard(page, panel, resultVisible);
  await expectNoOverlap(
    [
      { label: 'Alpha', locator: panel.getByTestId('rail-force-allied') },
      { label: 'Bravo', locator: panel.getByTestId('rail-force-opposing') },
    ],
    'Roster side counts',
  );
  await expect(panel.getByTestId('battle-goal-full')).toHaveCount(0);
  const goal = await openBattleObjective(page);
  await goal.scrollIntoViewIfNeeded();
  await expect(goal).toBeInViewport({ ratio: 1 });
  await battlePhase(page).click();
  await expect(panel).toHaveAttribute('data-battle-panel', 'roster');
}

async function checkRoster(
  page: Page,
  unit: string,
  outcome: 'DRAW' | 'VICTORY' | 'DEFEAT',
  info: TestInfo,
  phoneViewport?: { width: number; height: number },
) {
  const { width } = phoneViewport ?? DESKTOP;
  if (phoneViewport) await page.setViewportSize(phoneViewport);
  const root = await expectBattleRoot(page, !phoneViewport);
  const result = page.getByTestId('match-result');
  await expect(result.getByRole('heading')).toHaveText(outcome);
  if (outcome === 'DRAW')
    await expect(battlePhase(page)).toContainText('Round 5');
  const replay = result.getByRole('link', { name: 'Watch Replay' });
  await expect(replay).toBeInViewport({ ratio: 1 });
  const panel = battlePanel(page);
  const ally = panel.getByTestId('rail-force-allied-list').getByRole('button');
  const name = panel.getByTestId('record-sheet-unit-name');
  if (await panel.isVisible()) await closeBattlePanel(page);
  const activate = phoneViewport ? 'tap' : 'click';
  await expectClearUnitNames(page);
  await expect(battlePhase(page)).toHaveAccessibleName(
    /^Round \d+ .+ Inspect Units Turn Order$/,
  );
  await battlePhase(page)[activate]();
  await expect(ally).toHaveAccessibleName(new RegExp(unit));
  await expectReadableRoster(page);
  await expectClearRoster(page, panel);
  await expectLongWinner(page, 'Opponent wins');
  if (phoneViewport) await expectClearMap(page, 'Finished roster');
  await expect(panel).not.toContainText('Steady');
  await expect(panel).not.toContainText('Battle complete.');
  const unitId = (await ally.getAttribute('data-testid'))!.slice(
    'rail-unit-'.length,
  );
  const marker = await ally.evaluate(
    (el) => getComputedStyle(el, '::before').backgroundColor,
  );
  const side = await ally.getAttribute('data-side');
  await expect(ally.locator('[data-icon-name="notebook"]')).toBeVisible();
  for (const id of ['allied', 'opposing']) {
    const heading = panel.getByTestId('rail-force-' + id);
    const morale = heading.getByRole('meter');
    if (!(await morale.count())) continue;
    await expect(morale).not.toHaveAccessibleName(/Steady/i);
    const meter = (await morale.boundingBox())!;
    const row = (await heading.boundingBox())!;
    expect(meter.x).toBeGreaterThanOrEqual(row.x);
    expect(meter.x + meter.width).toBeLessThanOrEqual(row.x + row.width);
    expect(meter.y).toBeGreaterThan(row.y + row.height / 2);
    expect(meter.y + meter.height).toBeLessThanOrEqual(row.y + row.height);
  }
  const glyph = page
    .locator(`[data-testid="tabletop-label"][data-unit-id="${unitId}"]`)
    .getByTestId(/^tabletop-label-side-/);
  const mapColor = await glyph.evaluate((el) => getComputedStyle(el).fill);
  expect(marker).toEqual(mapColor);
  expect(
    await ally
      .getByTestId('rail-unit-' + unitId + '-label')
      .evaluate((el) => parseFloat(getComputedStyle(el).fontSize)),
  ).toBeGreaterThanOrEqual(13);
  await page.screenshot({
    path: info.outputPath(`roster-${unit}-${width}.png`),
  });
  await ally[activate]({ timeout: 5000 });
  await expect(root).toHaveAttribute('data-focus-unit', unitId);
  if (phoneViewport) await page.getByTestId('compact-focus').tap();
  const inspect = page.getByTestId('compact-unit');
  await expect(inspect).toHaveAccessibleName(new RegExp('^Inspect ' + unit));
  await inspect[activate]();
  await expectSheetIdentity(panel, unit);
  const tabs = panel.getByRole('tablist', { name: 'Unit sections' });
  const armorTab = tabs.getByRole('tab', { name: 'Armor' });
  const detailsTab = tabs.getByRole('tab', { name: 'Details' });
  await expect(armorTab).toHaveAttribute('aria-selected', 'true');
  await expectLongWinner(page, 'Opponent wins');
  await detailsTab[activate]();
  await expectSheetIdentity(panel, unit);
  await expect(
    panel.getByTestId('pilot-wounds'),
    'Wounds at ' + width,
  ).toBeInViewport({ ratio: 1, timeout: 1000 });
  await expect(
    panel.getByTestId('pilot-name'),
    'Pilot label at ' + width,
  ).toBeInViewport({ ratio: 1, timeout: 1000 });
  if (phoneViewport) await expectClearMap(page, 'Finished pilot');
  await page.screenshot({
    path: info.outputPath(`sheet-${unit}-${width}.png`),
  });
  await tabs.getByRole('tab', { name: 'Weapons' })[activate]();
  await expectSheetIdentity(panel, unit);
  await expectReadableWeapons(panel);
  await expectLongWinner(page, 'Opponent wins');
  if (!phoneViewport) {
    const viewer = page
      .getByTestId('compact-unit-controls')
      .getByText(/^You · /);
    await expect(viewer).toBeVisible();
    await expectNoOverlap(
      [
        { label: 'Viewer side', locator: viewer },
        { label: 'Record', locator: panel },
      ],
      'Viewing a finished weapon sheet',
    );
  }
  if (phoneViewport) await expectClearMap(page, 'Finished weapons');
  if (unit === 'BattleMaster BLR-1G') {
    // Both Machine Guns used to paint over LA on the finished sheet.
    const guns = panel
      .getByTestId(/^weapon-row-/)
      .filter({ hasText: 'Machine Gun' });
    await expect(guns).toHaveCount(2);
    await expect(guns.locator('[data-location="left_arm"]')).toHaveCount(2);
    await guns.first().scrollIntoViewIfNeeded();
    await expect(guns.first()).toBeInViewport({ ratio: 1 });
    await expect(panel.getByTestId('compact-panel-close')).toBeInViewport({
      ratio: 1,
    });
    await page.screenshot({
      path: info.outputPath(`weapons-${unit}-${width}.png`),
    });
    await expect(name).toBeInViewport({ ratio: 1 });
  }
  const badge = panel.getByTestId('record-sheet-side-badge');
  await expect(badge).toHaveAttribute('data-side', side!);
  await expect(badge).toHaveCSS('color', marker);
  await expect(badge).toHaveText(side === 'player' ? 'Alpha' : 'Bravo');
  await expectNoOverlap(
    [
      { label: 'Unit details', locator: panel },
      { label: 'Match result', locator: result },
    ],
    'Unit details at ' + width,
  );
  await expect(replay).toBeInViewport({ ratio: 1 });
  if (phoneViewport) {
    await armorTab[activate]();
    await expectClearMap(page, 'Finished armor');
    await expect(panel.getByTestId('location-armor-head')).toBeInViewport({
      ratio: 1,
    });
    await expect(replay).toBeInViewport({ ratio: 1 });
    await replay.tap({ trial: true });
    await expect(panel.getByTestId('compact-panel-close')).toBeInViewport({
      ratio: 1,
      timeout: 2000,
    });
    const heading = panel.locator('header').first();
    await expect(detailsTab).toBeInViewport({ ratio: 1, timeout: 2000 });
    await expect(heading).toContainText(unit);
    await expect(heading.locator('[data-side="opponent"]')).toHaveText('Bravo');
    await expect(heading.locator('[data-side="opponent"]')).toHaveCSS(
      'color',
      marker,
    );
    const armor = panel.locator('[data-armor-table]');
    const locations = armor.getByRole('rowheader');
    await expect(locations).toHaveCount(8);
    if (width !== 390) {
      // The compact sheet reports exactly the fully visible locations.
      const visible = await locations.evaluateAll((rows) => {
        const bottom = rows[0]
          .closest('[data-battle-scroll]')!
          .getBoundingClientRect().bottom;
        return rows.filter(
          (row) => row.getBoundingClientRect().bottom <= bottom,
        ).length;
      });
      expect(visible).toBeGreaterThanOrEqual(2);
      await expect(heading).toContainText(`1–${visible} of 8 ↓`);
      await expect(locations.nth(visible - 1)).toBeInViewport({ ratio: 1 });
    }
    await page.screenshot({
      path: info.outputPath(`armor-${unit}-${width}.png`),
    });
    const headings = armor.getByRole('columnheader');
    expect(
      await headings.evaluateAll((nodes) =>
        nodes
          .filter((el) => el.scrollWidth > el.clientWidth + 1)
          .map((el) => el.textContent),
      ),
    ).toEqual([]);
    if (width !== 390) {
      const last = locations.last();
      // Scroll the actual sheet by the distance to the last location.
      await locations.first().hover();
      const end = (await last.boundingBox())!;
      const frame = (await panel
        .locator('[data-battle-scroll]')
        .first()
        .boundingBox())!;
      await page.mouse.wheel(
        0,
        Math.ceil(end.y + end.height - frame.y - frame.height + 5),
      );
      await expect(last).toBeInViewport({ ratio: 1 });
      await expect(heading).toContainText(/–8 of 8/);
      await expect(headings.first()).toBeInViewport({ ratio: 1 });
      await page.screenshot({
        path: info.outputPath(`last-rows-${unit}-${width}.png`),
      });
    }
    await detailsTab.tap();
    await expect(name).toBeInViewport({ ratio: 1 });
    await expect(panel.getByTestId('pilot-name')).toBeInViewport({ ratio: 1 });
    await expect(armorTab).toBeVisible();
    await panel.getByTestId('compact-panel-close').tap();
    await expect(panel).toBeHidden();
  } else {
    await closeBattlePanel(page);
  }

  // Check every row's centre and Tab order, then toggle focus off with Enter.
  await expectBattleRoster(page);
  await panel.evaluate((node) => node.scrollTo(0, 0));
  await expectNoOverlap(
    [
      { label: 'Turn Order', locator: panel.getByTestId('rail-token-strip') },
      { label: 'Match result', locator: result },
    ],
    'Finished battle at ' + width,
  );
  await expect(replay).toBeInViewport({ ratio: 1 });
  await replay.click({ trial: true, timeout: 5000 });
  await ally.press('Enter');
  await expect(panel).toBeHidden();
  await expect(root).not.toHaveAttribute('data-focus-unit');
  await expect(replay).toBeInViewport({ ratio: 1 });
  await replay.click({ trial: true, timeout: 5000 });
}

// Play two public shots and the loss into the browser mirrors only. The hosted
// match ends by concession so no roll or damage seed can make the test flaky.
async function finishWithVolley(page: Page, units: Map<string, string>) {
  await page.routeWebSocket(
    (url) => url.pathname === '/api/multiplayer/socket',
    (route) => {
      const server = route.connectToServer();
      let lastDelivery = Infinity;
      route.onMessage((data) => {
        const frame = JSON.parse(data.toString());
        // Keep acknowledgements for extra fixture deliveries in this browser.
        if (
          frame.kind === 'DeliveryAck' &&
          frame.deliverySequence > lastDelivery
        )
          return;
        server.send(data);
      });
      server.onMessage((data) => {
        const frame = JSON.parse(data.toString());
        if (frame.kind !== 'Event' || frame.event.type !== 'game_ended') {
          route.send(data);
          return;
        }
        lastDelivery = frame.deliverySequence;
        const { gameId, turn, timestamp } = frame.event;
        const atlas = units.get('Atlas')!;
        const marauder = units.get('Marauder')!;
        const phase = 'weapon_attack';
        const events = [
          // Enter shooting with existing torso damage. Losing the head alone
          // can leave this unit in the top band for total armor remaining.
          {
            type: 'damage_applied',
            phase: 'movement',
            actorId: marauder,
            payload: {
              unitId: marauder,
              location: 'center_torso',
              damage: 8,
              armorRemaining: 27,
              structureRemaining: 23,
              locationDestroyed: false,
            },
          },
          {
            type: 'phase_changed',
            payload: { fromPhase: 'movement', toPhase: phase },
          },
          {
            type: 'attack_resolved',
            actorId: marauder,
            payload: {
              attackerId: marauder,
              targetId: atlas,
              weaponId: 'PPC',
              roll: 4,
              toHitNumber: 7,
              hit: false,
            },
          },
          {
            type: 'attack_resolved',
            actorId: atlas,
            payload: {
              attackerId: atlas,
              targetId: marauder,
              weaponId: 'AC/20',
              roll: 10,
              toHitNumber: 6,
              hit: true,
              location: 'head',
              damage: 20,
            },
          },
          {
            type: 'damage_applied',
            actorId: marauder,
            payload: {
              sourceUnitId: atlas,
              unitId: marauder,
              location: 'head',
              damage: 20,
              armorRemaining: 0,
              structureRemaining: 0,
              locationDestroyed: true,
            },
          },
          {
            type: 'unit_destroyed',
            actorId: marauder,
            payload: {
              unitId: marauder,
              cause: 'head_destroyed',
              killerUnitId: atlas,
            },
          },
          {
            type: 'game_ended',
            payload: { winner: 'player', reason: 'destruction', turns: turn },
          },
        ];
        for (const [offset, event] of events.entries()) {
          route.send(
            JSON.stringify({
              ...frame,
              deliverySequence: lastDelivery + offset,
              event: {
                id: crypto.randomUUID(),
                gameId,
                turn,
                timestamp,
                phase,
                ...event,
              },
            }),
          );
        }
      });
    },
  );
}

async function checkLoss(page: Page, friendly: boolean, info: TestInfo) {
  const width = page.viewportSize()!.width;
  const result = page.getByTestId('match-result');
  await expect(result.getByRole('heading')).toHaveText(
    friendly ? 'DEFEAT' : 'VICTORY',
  );
  for (const keyboard of [false, true]) {
    const { panel } = await expectBattleRoster(page);
    const side = friendly ? 'allied' : 'opposing';
    await showForce(panel, side);
    const unit = panel.getByRole('button', { name: /Marauder.*Eliminated/ });
    await expect(unit).toHaveAttribute('data-status', 'destroyed');
    await expect(unit).toBeEnabled();
    await expectReadableRoster(page);
    await expect(unit.getByText('Wreck', { exact: true })).toBeInViewport({
      ratio: 1,
    });
    await expect(unit.getByTestId(/-label-stem$/)).toHaveCSS(
      'text-decoration-line',
      'none',
    );
    await expect(unit.locator('[data-icon-name="notebook"]')).toBeVisible();
    await expectClearRoster(page, panel);
    await showForce(panel, side);
    if (width !== DESKTOP.width)
      await expectClearMap(page, 'Eliminated unit roster');
    if (width >= 450 && page.viewportSize()!.height < 400) {
      await panel.evaluate((node) => node.scrollTo(0, 0));
      await result
        .getByRole('link', { name: 'Watch Replay' })
        .tap({ trial: true });
    }
    if (keyboard) await unit.press('Enter');
    else {
      await page.screenshot({
        path: info.outputPath(`eliminated-${friendly}-${width}.png`),
      });
      if (width === DESKTOP.width) await unit.click();
      else await unit.tap();
    }
    await expect(panel).toHaveAttribute('data-battle-panel', 'unit');
    if (width !== DESKTOP.width)
      await expectClearMap(page, 'Eliminated unit sheet');
    if (friendly) {
      await expectSheetIdentity(panel, 'Marauder MAD-3R');
      if (width >= 460 && width <= 568 && !keyboard)
        await expectClearUnitNames(page, panel);
      await expect(panel.getByTestId('record-sheet-destroyed')).toBeInViewport({
        ratio: 1,
      });
      await expect(
        panel.locator('header').getByText('Head Lost'),
      ).toBeInViewport({ ratio: 1 });
      const head = panel.getByTestId('location-row-head');
      await expect(head.locator(':scope > div')).toHaveCSS('opacity', '1');
      for (const value of ['Head', '0/9', '0/3']) {
        await expect(head.getByText(value, { exact: true })).toHaveCSS(
          'text-decoration-line',
          'none',
        );
      }
      for (const cell of await head.getByRole('cell').all()) {
        await expect(cell).toHaveCSS('text-decoration-line', 'none');
      }
      await expect(panel.getByTestId('location-armor-head')).toBeVisible();
      await expect(panel.getByTestId('location-armor-center_torso')).toHaveText(
        '27/35',
      );
      await expect(panel.getByTestId('location-armor-head')).toHaveText('0/9');
      await expect(panel.getByTestId('location-structure-head')).toHaveText(
        '0/3',
      );
    } else {
      await expect(panel.getByTestId('inspector-unit-name')).toContainText(
        'Marauder',
      );
      await expect(
        panel.getByText('Overall Armor', { exact: true }),
      ).toHaveCount(0);
      await expect(panel.getByText('Rough intel')).toHaveCount(0);
      await expect(panel.getByTestId('inspector-damage-band')).toHaveCount(0);
      await expect(
        panel.locator('header').getByTestId('inspector-status-flags'),
      ).toHaveText('Destroyed');
      await expect(panel.getByText('Head Lost')).toHaveCount(0);
      await expect(panel.getByTestId('location-armor-head')).toHaveCount(0);
      await expect(panel.getByTestId('inspector-armor')).toHaveCount(0);
    }
    await expectNoOverlap(
      [
        { label: 'Loss', locator: panel },
        { label: 'Result', locator: result },
      ],
      'Destroyed unit at ' + width,
    );
    if (width !== DESKTOP.width)
      await result
        .getByRole('link', { name: 'Watch Replay' })
        .tap({ trial: true });
    if (!keyboard)
      await page.screenshot({
        path: info.outputPath(`loss-${friendly}-${width}.png`),
      });
    await closeBattlePanel(page);
  }
}

async function expectReadableShot(
  shots: Locator,
  width: number,
  first: boolean,
) {
  const pager = shots.getByRole('group', { name: 'Shot navigation' });
  const outcome = first
    ? pager.getByTestId('shot-outcome')
    : pager.getByText('Target destroyed');
  await expect(outcome).toBeInViewport({ ratio: 1 });
  await expectCompactShot(shots);
  const summary = shots.getByTestId('shot-summary');
  await summary.tap();
  const description = shots.getByTestId('shot-description');
  await expect(description).toBeInViewport({ ratio: 1 });
  const reading = shots.getByTestId('shot-reading');
  await expect(reading).toBeVisible();
  await expect(reading).toContainText(/\d+ \/ \d+\+/);
  await expect(description.getByRole('term').first()).toBeInViewport({
    ratio: 1,
  });
  expect((await description.boundingBox())!.width).toBeGreaterThanOrEqual(
    (await pager.boundingBox())!.width - 1,
  );
  await expectClearMap(shots.page(), 'Expanded shot facts');
  // Allow a short report to fit on one line. When the text scrolls, show
  // at least two full lines, allowing for integer clientHeight rounding.
  const { visible, required } = await description.evaluate((element) => {
    const line = parseFloat(getComputedStyle(element).lineHeight);
    return {
      visible: element.clientHeight,
      required: Math.min(element.scrollHeight, Math.round(2 * line)),
    };
  });
  expect(visible, 'Attack height at ' + width).toBeGreaterThanOrEqual(required);
  const brokenWords = await outcome.evaluate((element) => {
    const words: string[] = [];
    const range = document.createRange();
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const node = walker.currentNode;
      for (const match of (node.textContent ?? '').matchAll(/\S+/g)) {
        range.setStart(node, match.index);
        range.setEnd(node, match.index + match[0].length);
        if (range.getClientRects().length > 1) words.push(match[0]);
      }
    }
    return words;
  });
  expect(brokenWords, 'Broken outcome words at ' + width).toEqual([]);
  await expectNoOverlap(
    [
      { label: 'Result', locator: outcome },
      { label: 'Attack', locator: description },
      {
        label: 'Next',
        locator: pager.getByRole('button', { name: 'Next Shot' }),
      },
    ],
    'Full shot outcome at ' + width,
  );
  await summary.tap();
  await expect(description).toBeHidden();
}

async function checkFinishedVolley(host: Page, guest: Page, info: TestInfo) {
  await checkLoss(host, false, info);
  await host.setViewportSize({ width: 320, height: 568 });
  await checkLoss(host, false, info);
  await checkLoss(guest, true, info);
  for (const width of [460, 450, 568, 520, 390, 320]) {
    await guest.setViewportSize({
      width,
      height: width === 390 ? 844 : width === 320 ? 568 : 320,
    });
    const review = guest.getByRole('button', { name: 'Review 2 shots' });
    await expect(review.locator('[data-icon-name=list]')).toBeVisible();
    await review.tap();
    await expect(
      guest
        .getByRole('button', { name: 'Close Shots' })
        .locator('[data-icon-name="close"]'),
    ).toBeVisible();
    const shots = guest.getByRole('region', { name: 'Shooting Results' });
    await expectFullResultName(guest);
    for (const first of [true, false]) {
      await expect(shots).toContainText(
        first ? /1 of 2.*missed/i : /2 of 2.*destroyed/i,
      );
      const result = guest.getByTestId('match-result');
      await expectClearUnitNames(guest, shots);
      await expectReadableShot(shots, width, first);
      const marker = guest
        .getByTestId('reviewed-shot-marker')
        .locator('[data-shot-badge]');
      await expect(marker).toBeInViewport({ ratio: 1 });
      await expect(async () => {
        await expectNoOverlap(
          [
            { label: 'Roll', locator: marker },
            { label: 'Result', locator: result },
            { label: 'Shot', locator: shots },
          ],
          'Roll at ' + width,
        );
      }).toPass({ timeout: 1000 });
      await guest.screenshot({
        path: info.outputPath(`volley-${first}-${width}.png`),
      });
      await result
        .getByRole('link', { name: 'Watch Replay' })
        .tap({ trial: true });
      const description = shots.getByTestId('shot-description');
      const summary = shots.getByTestId('shot-summary');
      await summary.tap();
      await expect(description).toBeVisible();
      if (
        await description.evaluate(
          (el) =>
            el.scrollHeight > el.clientHeight + 1 &&
            CSS.supports('container-type: scroll-state'),
        )
      ) {
        const cue = () =>
          description.evaluate((el) => getComputedStyle(el, '::after').content);
        await expect.poll(cue).toContain('↓');
        await description.evaluate((el) => {
          el.scrollTop = el.scrollHeight;
        });
        await expect.poll(cue).toContain('↑');
      }
      await shots
        .getByRole('button', { name: first ? 'Next Shot' : 'Previous Shot' })
        .tap({ timeout: 3500 });
      await expect(description).toHaveJSProperty('scrollTop', 0);
      await expect(description).toBeVisible();
      await summary.tap();
    }
    await expect(shots).toContainText(/1 of 2/);
    await guest.getByRole('button', { name: 'Close Shots' }).tap();
    await expect(shots).toBeHidden();
    await expect(review).toBeFocused();
    await expect(
      guest.getByRole('link', { name: 'Watch Replay' }),
    ).toBeInViewport({ ratio: 1 });
    await checkLoss(guest, true, info);
  }

  // With no room for the two columns, the open panel must own the space.
  await guest.setViewportSize({ width: 400, height: 320 });
  const replay = guest.getByRole('link', { name: 'Watch Replay' });
  const result = guest.getByTestId('match-result');
  await replay.tap({ trial: true });
  const { panel } = await expectBattleRoster(guest);
  await expect(result).toBeHidden();
  await expect(battlePhase(guest)).toHaveAccessibleName(
    /^Round \d+ .+ Back to Result Turn Order$/,
    {
      timeout: 1000,
    },
  );
  await expectClearRoster(guest, panel, false);
  await expectClearMap(guest, 'Narrow roster');
  await guest.screenshot({ path: info.outputPath('narrow-roster.png') });
  await battlePhase(guest).tap();
  await replay.tap({ trial: true });
  await expectBattleRoster(guest);
  await panel.getByRole('button', { name: /Marauder.*Eliminated/ }).tap();
  await panel.getByRole('tab', { name: 'Armor' }).tap();
  await expect(result).toBeHidden();
  await expectSheetIdentity(panel, 'Marauder MAD-3R');
  await expectResultLine(guest);
  await expectClearMap(guest, 'Narrow armor');
  await expect(panel.getByTestId('location-armor-head')).toBeInViewport({
    ratio: 1,
  });
  await guest.screenshot({ path: info.outputPath('narrow-armor.png') });
  await panel.getByTestId('compact-panel-close').tap();
  await replay.tap({ trial: true });
  const review = guest.getByRole('button', { name: 'Review 2 shots' });
  await review.tap();
  await expect(result).toBeHidden();
  const receipt = guest.getByRole('region', { name: 'Shooting Results' });
  await expectResultLine(guest);
  await expectClearMap(guest, 'Narrow shot');
  await expectReadableShot(receipt, 400, true);
  await guest.getByRole('button', { name: 'Next Shot' }).tap();
  await expectReadableShot(receipt, 400, false);
  await expect(receipt).toContainText('2 of 2');
  await expectClearBoard(guest, receipt, false);
  const marker = guest
    .getByTestId('reviewed-shot-marker')
    .locator('[data-shot-badge]');
  await expect(marker).toBeInViewport({ ratio: 1 });
  await expectNoOverlap(
    [
      { label: 'Shot', locator: receipt },
      { label: 'Roll', locator: marker },
      {
        label: 'Winner',
        locator: guest.locator('[data-battle-window="round"]'),
      },
    ],
    'Narrow shot',
  );
  await guest.screenshot({ path: info.outputPath('narrow-shot.png') });
  await guest.getByRole('button', { name: 'Close Shots' }).tap();
  await replay.tap({ trial: true });
  await expectClearUnitNames(guest);
  const models = guest.getByTestId('tabletop-mech');
  await expect(models).toHaveCount(2);
  await expectNoOverlap(
    [
      { label: 'Result', locator: result },
      { label: 'Unit 1', locator: models.first() },
      { label: 'Unit 2', locator: models.last() },
    ],
    'Narrow result',
  );
  await guest.screenshot({ path: info.outputPath('narrow-result.png') });
}

for (const [ending, hostOutcome, guestOutcome] of [
  ['finished volley', 'VICTORY', 'DEFEAT'],
  ['draw', 'DRAW', 'DRAW'],
  ['host concedes', 'DEFEAT', 'VICTORY'],
  ['guest concedes', 'VICTORY', 'DEFEAT'],
] as const)
  test(`Turn Order and Watch Replay stay usable after a hosted battle: ${ending} @game @multiplayer`, async ({
    browser,
    request,
  }, info) => {
    test.setTimeout(180_000);
    const host = await browser.newPage({
      viewport: DESKTOP,
      hasTouch: ending === 'finished volley',
    });
    const guest = await browser.newPage({ viewport: DESKTOP, hasTouch: true });
    let ids: readonly string[] = [];
    try {
      const units = new Map<string, string>();
      if (ending === 'finished volley')
        await Promise.all(
          [host, guest].map((page) => finishWithVolley(page, units)),
        );
      const guestUnit =
        ending === 'host concedes' ? 'BattleMaster BLR-1G' : 'Marauder MAD-3R';
      const { identityIds, match } = await launchOneVersusOne({
        request,
        hostPage: host,
        guestPage: guest,
        hostName: 'Dana',
        guestName: 'Cal',
        hostPassword: 'HostPassword123!',
        guestPassword: 'GuestPassword123!',
        units:
          ending === 'host concedes' ? { 'Bravo 1': guestUnit } : undefined,
        turnLimit: '5',
      });
      ids = identityIds;
      if (ending === 'finished volley') {
        for (const name of ['Atlas', 'Marauder']) {
          const label = host
            .getByTestId('tabletop-label')
            .filter({ hasText: name });
          units.set(name, (await label.getAttribute('data-unit-id'))!);
        }
      }
      if (ending === 'draw') {
        // Up to six phases per round. Both players pass every activation.
        for (let step = 0; step < 5 * 6; step++) {
          if (await host.getByTestId('match-result').isVisible()) break;
          await completePhase(host, guest);
        }
      } else {
        const conceding = ending === 'host concedes' ? host : guest;
        if (ending === 'guest concedes')
          await guest.setViewportSize({ width: 320, height: 568 });
        await openBattleDetails(conceding, 'Match Details');
        await conceding.getByTestId('concede-button').click();
        if (ending === 'guest concedes') {
          const question = guest.getByRole('group', { name: 'Concede Match?' });
          await expect(question).toBeInViewport({ ratio: 1 });
          await expectQuestionInset(question);
          // Three 16px lines, two 4px insets, one 4px title gap and a
          // 44px answer row leave room for a rewind notice above the map.
          expect((await question.boundingBox())!.height).toBeLessThanOrEqual(
            104,
          );
          await expectClearMap(guest, 'Guest concession');
        }
        await conceding.getByTestId('concede-button-confirm').click();
        if (ending === 'guest concedes') await guest.setViewportSize(DESKTOP);
      }
      if (ending === 'finished volley')
        return await checkFinishedVolley(host, guest, info);
      await checkRoster(host, 'Atlas AS7-D', hostOutcome, info);
      for (const viewport of [
        undefined,
        { width: 390, height: 844 },
        { width: 568, height: 320 },
        { width: 520, height: 320 },
        { width: 460, height: 320 },
      ]) {
        await checkRoster(guest, guestUnit, guestOutcome, info, viewport);
      }
      await guest.getByRole('link', { name: 'Watch Replay' }).tap();
      await expect(guest).toHaveURL(`/replay-library?replay=${match.matchId}`);
    } finally {
      await Promise.all([host.close(), guest.close()]);
      await deleteIdentities(request, ids);
    }
  });

async function expectClearDetails(page: Page) {
  await expectClearBoard(page, battlePanel(page));
  const { width, height } = page.viewportSize()!;
  const foldsTools = width > height && width < 480 && height < 360;
  const focus = page.getByTestId('compact-focus');
  await expect(focus).toBeVisible({ visible: !foldsTools });
  await expectNoOverlap(
    [
      { label: 'Details', locator: battlePanel(page) },
      ...(foldsTools ? [] : [{ label: 'Forces', locator: focus }]),
      // A phone has the camera tools in its menu, at every stage.
      (await page.locator('[data-phone-battle]').isVisible())
        ? { label: 'Menu', locator: page.getByTestId('compact-menu') }
        : {
            label: 'Zoom and reset',
            locator: page.getByTestId('compact-lens'),
          },
    ],
    'Finished board controls',
  );
  const rotations = page.getByRole('button', {
    name: /^Rotate tabletop camera/,
  });
  if (foldsTools) {
    await expect(rotations).toHaveCount(0);
    return;
  }
  await expect(rotations).toHaveCount(2);
  const names = await fullUnitNames(page);
  for (const items of [names, page.getByTestId(/^unit-token-/)]) {
    await expect(items).toHaveCount(2);
    await expectNoOverlap(
      [
        { label: 'Rotate left', locator: rotations.first() },
        { label: 'Rotate right', locator: rotations.last() },
        { label: 'First unit', locator: items.first() },
        { label: 'Second unit', locator: items.last() },
      ],
      'Finished camera controls',
    );
  }
}

for (const device of ['phone', 'desktop'])
  test(`${device} Match Details keeps both units clear after Hold Position and concession @game @multiplayer`, async ({
    browser,
    request,
  }) => {
    test.setTimeout(120_000);
    const options = {
      viewport: DESKTOP,
      hasTouch: device === 'phone',
      isMobile: device === 'phone',
    };
    const host = await browser.newPage(options);
    const guest = await browser.newPage(options);
    let ids: readonly string[] = [];
    try {
      const { identityIds } = await launchOneVersusOne({
        request,
        hostPage: host,
        guestPage: guest,
        hostName: 'Dana',
        guestName: 'Cal',
        hostPassword: 'HostPassword123!',
        guestPassword: 'GuestPassword123!',
        mapRadius: device === 'phone' ? 5 : 8,
        first: 'guest',
      });
      ids = identityIds;
      if (device === 'phone') {
        for (const page of [host, guest])
          await page.setViewportSize({ width: 390, height: 844 });
        // Rejoin during Movement with the phone’s initial camera.
        await guest.reload();
      }
      await (await holdPosition(guest)).click();
      await holdPosition(host);
      for (const page of [host, guest]) {
        await (await showEventLogToggle(page)).click();
        await page.getByTestId('event-log-close').click();
      }
      await openBattleDetails(guest, 'Match Details');
      await guest.getByTestId('concede-button').click();
      await guest.getByTestId('concede-button-confirm').click();
      await expect(guest.getByTestId('match-result')).toContainText('DEFEAT');
      await expect(battlePanel(guest)).toBeHidden();
      if (device === 'phone') {
        for (const [width, height] of [
          [320, 568],
          [568, 320],
          [390, 844],
        ]) {
          await guest.setViewportSize({ width, height });
          await expect(guest.getByTestId('match-result')).toBeVisible();
          await expectClearMap(guest, 'Guest after concession');
        }
      }
      await expectClearUnitNames(guest);
      await expectFullResultName(guest);
      for (const player of [guest, host]) {
        await openBattleDetails(player, 'Match Details');
        await expectClearDetails(player);
        if (device === 'phone') {
          for (const [width, height] of [
            [320, 568],
            [320, 480],
            [390, 480],
            [449, 360],
            [568, 320],
            [375, 667],
            [480, 844],
            [540, 844],
            [844, 390],
            [390, 844],
            [390, 320],
            [400, 320],
          ]) {
            await player.setViewportSize({ width, height });
            await expectClearDetails(player);
            await expectClearMap(player, 'Finished Match Details');
            await expectFullResultName(player);
            await expectLongWinner(player, 'Opponent wins');
            await expect(player.getByTestId('compact-round-bar')).toHaveCSS(
              'height',
              '44px',
            );
            if (
              (width === 390 && height === 320) ||
              width === 400 ||
              width === 449
            ) {
              const role = player === host ? 'host' : 'guest';
              await player.screenshot({
                path: test.info().outputPath(`winner-${role}-${width}.png`),
              });
            }
            // The first action row must fit without scrolling. A panel can
            // leave the map clear while clipping the bottom of its buttons.
            const panel = battlePanel(player);
            const actions =
              player === host
                ? panel.getByRole('button', {
                    name: /^(Rewind Battle|Correct a Value)/,
                  })
                : panel.getByTestId('lobby-match-header').locator('a, summary');
            await expect(actions).toHaveCount(2);
            for (const action of await actions.all()) {
              await expect(action).toBeInViewport({ ratio: 1 });
              const box = await action.boundingBox();
              expect(box?.width).toBeGreaterThanOrEqual(44);
              expect(box?.height).toBeGreaterThanOrEqual(44);
            }
          }
        }
        await closeBattlePanel(player);
        await expect(player.getByTestId('compact-focus')).toBeVisible();
        await expect(
          player.getByRole('button', { name: /^Rotate tabletop camera/ }),
        ).toHaveCount(2);
        await expectClearUnitNames(player);
        if (device === 'phone' && player === guest) {
          const inbox = player.locator('[data-message-toggle]');
          await expect(inbox).toBeVisible();
          const { panel } = await expectBattleRoster(player);
          await showForce(panel, 'allied');
          await expectResultLine(player);
          const portraitSizes = [
            [320, 480],
            [375, 667],
            [390, 844],
          ];
          for (const [width, height] of [[390, 320], ...portraitSizes]) {
            await player.setViewportSize({ width, height });
            await expectLongWinner(player, 'Opponent wins');
            await expectClearMap(player, 'Roster with an unread message');
          }
          await player.setViewportSize({ width: 440, height: 430 });
          await expect(panel).toHaveCSS('max-height', '90px');
          await player.setViewportSize({ width: 400, height: 320 });
          await panel.getByRole('button', { name: /Marauder/ }).tap();
          await player.getByTestId('compact-focus').tap();
          await player.getByTestId('compact-unit').tap();
          await expectSheetIdentity(panel, 'Marauder MAD-3R');
          await expect(inbox).toBeVisible();
          await player.screenshot({
            path: test.info().outputPath('winner-armor-inbox-400.png'),
          });
          await expectResultLine(player);
          await expectClearMap(player, 'Armor with an unread message');
          await inbox.tap({ trial: true });
          for (const [width, height] of portraitSizes) {
            await player.setViewportSize({ width, height });
            await expectLongWinner(player, 'Opponent wins');
            await expectClearMap(player, 'Armor with an unread message');
          }
          await player.setViewportSize({ width: 390, height: 320 });
          await expectSheetIdentity(panel, 'Marauder MAD-3R');
          await expectLongWinner(player, 'Foxtrot wins');
          await expectLongWinner(player, 'Opponent wins');
          await expectClearMap(player, 'Armor with an unread message');
          await player.screenshot({
            path: test.info().outputPath('winner-armor-inbox-390.png'),
          });
          await panel.getByRole('tab', { name: 'Weapons' }).tap();
          for (const width of [390, 400]) {
            await player.setViewportSize({ width, height: 320 });
            await expectResultLine(player);
            await expectSheetIdentity(panel, 'Marauder MAD-3R');
            await expectLongWinner(player, 'Foxtrot wins');
            await expectLongWinner(player, 'Opponent wins');
            await expectReadableWeapons(panel);
            await expect(
              panel.getByRole('button', { name: 'Full Names' }),
            ).toBeInViewport({ ratio: 1 });
            await expect(
              panel.getByTestId(/^weapon-row-/).first(),
            ).toBeInViewport({ ratio: 1 });
            await expectClearMap(player, 'Weapons with an unread message');
            await player.screenshot({
              path: test.info().outputPath(`winner-weapons-inbox-${width}.png`),
            });
          }
        }
      }
    } finally {
      await Promise.all([host.close(), guest.close()]);
      await deleteIdentities(request, ids);
    }
  });
