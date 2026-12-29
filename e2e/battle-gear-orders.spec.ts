/**
 * The orders and weapons a unit's own gear gives it, on a phone and a desktop:
 * hand weapons, the supercharger, TAG, the anti-missile system, PPC capacitors,
 * the Blue Shield, ECM, shutting down, dodging and turning a turret. Also the
 * steps back on the directional pad.
 */
import { expect, test, type Page, type TestInfo } from '@playwright/test';

import { makeAdvanceFixturePhase } from './helpers/advanceFixturePhase';
import {
  beginPlayerMovement,
  preparePhysicalLayout,
  startInteractiveQuickSkirmish,
} from './helpers/interactiveQuickSkirmish';
import { expectNoOverlap } from './helpers/layout';
import {
  confirmFacing,
  compareTargets,
  expectClearBoard,
  showPad,
  showUnitActions,
} from './helpers/mobileBattle';
import { openBattleObjective } from './helpers/sharedBattle';
import { openOrders, closeBattlePanel, mapTools } from './helpers/sharedBattle';

test.use({ hasTouch: true });
test.setTimeout(150_000);
test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
});

const PHONE = { width: 390, height: 844 };
const DESKTOP = { width: 1440, height: 900 };
const SMALL_PHONES = [
  { width: 320, height: 480 },
  { width: 480, height: 320 },
  { width: 560, height: 360 },
  { width: 320, height: 568 },
  { width: 568, height: 320 },
  // A third melee row appears in landscape. Flight settings can grow
  // before the lower corner has room for a wide close button.
  { width: 624, height: 320 },
  { width: 568, height: 360 },
  { width: 480, height: 390 },
];

/** Put a catalog design in the player's force. Quick games list only a few. */
const field = (sourceUnitId: string, name: string) => (page: Page) =>
  page.evaluate(
    ({ sourceUnitId, name }) => {
      const store = window.__ZUSTAND_STORES__!.quickGame;
      const { game } = store.getState();
      if (!game) throw new Error('No quick game to change');
      store.setState({
        game: {
          ...game,
          playerForce: {
            ...game.playerForce,
            units: game.playerForce.units.map((unit) => ({
              ...unit,
              sourceUnitId,
              name,
            })),
          },
        },
      });
    },
    { sourceUnitId, name },
  );

async function startMovement(page: Page, id: string, name: string) {
  await page.setViewportSize(DESKTOP);
  await startInteractiveQuickSkirmish(
    page,
    [/Atlas AS7-D/i],
    42,
    field(id, name),
  );
  await beginPlayerMovement(page);
}

/** Hold every unit in place and stop at the player's shooting turn. */
async function holdUntilShooting(page: Page) {
  const advance = await page.evaluateHandle(makeAdvanceFixturePhase);
  await page.evaluate((next) => {
    next();
    const { gameplay } = window.__ZUSTAND_STORES__!;
    const host = gameplay.getState().interactiveSession!;
    const player = host.getSession().units.find((u) => u.side === 'player')!.id;
    for (const _unit of host.getSession().units) {
      const actor = host.getActiveUnitId();
      if (!actor || actor === player) break;
      host.passActivation(actor);
    }
    if (host.getActiveUnitId() !== player)
      throw new Error('Expected the player to shoot');
    gameplay.setState({ session: host.getSession() });
    gameplay.getState().selectUnit(player);
  }, advance);
  await advance.dispose();
}

/** The weapons against the enemy, whether or not one of them reaches it. */
async function openWeapons(page: Page) {
  await confirmFacing(page);
  // The fixture skips the step that lets a tap on the board choose a target.
  await page.evaluate(() => {
    const gameplay = window.__ZUSTAND_STORES__!.gameplay.getState();
    gameplay.focusAttackTarget(
      gameplay.session!.units.find((unit) => unit.side === 'opponent')!.id,
    );
  });
  await expect(page.getByTestId('weapon-types')).toBeVisible();
}

/** Look at the same open control on both screens. */
async function onBothScreens(
  page: Page,
  info: TestInfo,
  name: string,
  check: () => Promise<void>,
) {
  for (const size of [DESKTOP, PHONE]) {
    await page.setViewportSize(size);
    await expect(
      page.getByTestId(size === PHONE ? 'compact-battle' : 'desktop-battle'),
    ).toBeVisible();
    await check();
    await page.screenshot({
      path: info.outputPath(`${name}-${size.width}.png`),
      animations: 'disabled',
    });
  }
}

/** Equipment uses the same order controls in the phone menu and on desktop. */
const gearOrders = (page: Page) =>
  page
    .getByTestId('compact-system-orders')
    .locator('[data-command-id^="facing."]');

/** Press one order on the board and confirm it. */
async function giveOrder(
  page: Page,
  info: TestInfo,
  label: string,
  confirm = `Confirm ${label}`,
) {
  const order = gearOrders(page).and(
    page.getByRole('button', { name: label, exact: true }),
  );
  await onBothScreens(page, info, label.replace(/\W+/g, '-'), async () => {
    await showUnitActions(page);
    await order.scrollIntoViewIfNeeded();
    await expect(order).toBeInViewport({ ratio: 1 });
    await expect(order).toBeEnabled();
  });
  await order.click();
  await page.getByRole('button', { name: confirm, exact: true }).click();
  if (await page.locator('[data-battle-panel="equipment"]').isVisible())
    await closeBattlePanel(page);
}

/** The dumps open from one button beside the unit. */
async function openAmmoDumps(page: Page) {
  const orders = await showUnitActions(page);
  const shelf = orders.locator('summary[aria-label="Dump Ammunition"]');
  await shelf.scrollIntoViewIfNeeded();
  await expect(shelf).toBeInViewport({ ratio: 1 });
  const box = (await shelf.boundingBox())!;
  expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
  if ((await shelf.locator('..').getAttribute('open')) === null)
    await shelf.click();
}

/** Each gear trial has one adjacent Awesome. Its attacks open with Orders. */
async function openMeleeOrders(page: Page) {
  const panel = await openOrders(page);
  const target = panel.getByRole('radio', { name: /Awesome/ });
  await expect(target).toBeChecked();
  return { panel, target };
}

/** The map key takes no room on the board on any screen, in any phase. */
const expectKeyOffBoard = (page: Page) =>
  expect(page.getByTestId('map-paint-key')).toBeHidden();

/** It is one icon among the map's View tools and opens on a line below them. */
async function expectKeyInMapTools(page: Page) {
  await expectKeyOffBoard(page);
  const tools = await mapTools(page, 'View');
  const key = tools.getByRole('button', { name: 'Map Key', exact: true });
  await expect(key).toBeInViewport({ ratio: 1 });
  await expect(key).toHaveText('');
  await expect(key).toHaveAttribute('title', 'Map Key');
  const body = tools.locator('[data-key-body]');
  await expect(body).toBeHidden();
  await key.click();
  await expect(key).toHaveAttribute('aria-expanded', 'true');
  await body.scrollIntoViewIfNeeded();
  await expect(body).toBeInViewport({ ratio: 1 });
  const [button, list] = [
    (await key.boundingBox())!,
    (await body.boundingBox())!,
  ];
  expect(Math.min(button.width, button.height)).toBeGreaterThanOrEqual(44);
  expect(list.y).toBeGreaterThanOrEqual(button.y + button.height);
  await key.click();
  await expect(body).toBeHidden();
  await closeBattlePanel(page);
}

const playerUnit = (page: Page) =>
  page.evaluate(() => {
    const { session } = window.__ZUSTAND_STORES__!.gameplay.getState();
    const id = session!.units.find((unit) => unit.side === 'player')!.id;
    return session!.currentState.units[id];
  });

test('a Centurion is offered its hatchet, a punch with both arms, and Dodge once its pilot is trained @game', async ({
  page,
}, info) => {
  await page.setViewportSize(DESKTOP);
  await preparePhysicalLayout(
    page,
    'walk',
    field('centurion-cn9-ylw-yen-lo-wang', 'Centurion CN9-YLW'),
  );
  // One target and the first attack should fit together without scrolling.
  for (const size of [...SMALL_PHONES, PHONE]) {
    await page.setViewportSize(size);
    const { panel, target } = await openMeleeOrders(page);
    await expectClearBoard(page, 'Melee target and attack');
    await expect(target).toBeInViewport({ ratio: 1 });
    const targetName = target.getByText(/^Awesome/);
    await expect
      .poll(() =>
        targetName.evaluate((name) => {
          const range = document.createRange();
          range.selectNodeContents(name);
          return range.getClientRects().length;
        }),
      )
      .toBe(1);
    const punches = panel
      .getByTestId('physical-attack-preview-toggle-punch-bothArms')
      .first();
    // Check the full best-chance row before scrolling to both arm rolls.
    const best = panel.locator('[data-eligible=true] button').first();
    await expect(best).toBeInViewport({ ratio: 1 });
    await expect(best.getByText('Fall on miss')).toBeInViewport({ ratio: 1 });
    const attack = best.locator('span').first();
    await expect(attack).toHaveText(/Kick/);
    expect(
      await attack.evaluate((node) => {
        const range = document.createRange();
        const text = node.firstChild!;
        range.setStart(text, 0);
        range.setEnd(text, 4);
        return range.getClientRects().length;
      }),
    ).toBe(1);
    await punches.scrollIntoViewIfNeeded();
    await expect(punches).toBeInViewport({ ratio: 1, timeout: 2500 });
    // On two lines, each arm's damage belongs next to its own target roll.
    const rows = (title: string) =>
      punches
        .locator(`[title="${title}"] b`)
        .evaluateAll((figures) =>
          figures.map((figure) => Math.round(figure.getBoundingClientRect().y)),
        );
    const rolls = await rows('Roll Needed');
    expect(rolls).toHaveLength(2);
    expect(await rows('Damage')).toEqual(rolls);
    // A clipped row is a scroll cue. Only the corner can commit.
    await expect(
      panel.getByTestId('physical-forecast-confirm-button'),
    ).toHaveCount(0);
    await expect(target).toHaveText(/\d+ attacks/);
    const bases = page.getByTestId('tabletop-mech-base');
    await expect(bases).toHaveCount(2);
    await expectNoOverlap(
      [
        { label: 'Melee', locator: panel },
        { label: 'Unit one', locator: bases.first() },
        { label: 'Unit two', locator: bases.last() },
      ],
      'Melee orders leave the units visible at ' + size.width,
    );
    // The forecast opens below its row. A tap must reveal it even when
    // the drawer is only tall enough for the target and first attack.
    await punches.tap();
    const preview = panel.getByTestId('physical-attack-preview');
    await expect(panel.locator('[data-forecast-heading]')).toBeInViewport({
      ratio: 1,
      timeout: 2500,
    });
    await expect(preview).toBeFocused();
    const declare = page.getByTestId('physical-forecast-confirm-button');
    await declare.scrollIntoViewIfNeeded();
    await expect(declare).toBeInViewport({ ratio: 1 });
    const close = panel.getByRole('button', { name: 'Close Preview' });
    await expect(close).toBeInViewport({ ratio: 1 });
    await expectNoOverlap(
      [
        { label: 'Close', locator: close },
        { label: 'Declare', locator: declare },
      ],
      'Melee forecast at ' + size.width,
    );
    await page.keyboard.press('Escape');
    await expect(punches).toBeFocused();
    await closeBattlePanel(page);
  }
  const hatchet = page
    .locator('[data-testid^="physical-attack-preview-toggle-hatchet-"]')
    .first();
  await onBothScreens(page, info, 'hatchet', async () => {
    await openMeleeOrders(page);
    await hatchet.scrollIntoViewIfNeeded();
    await expect(hatchet).toBeInViewport({ ratio: 1 });
    await expect(hatchet).toBeEnabled();
    if (page.viewportSize()?.width === PHONE.width)
      await expectClearBoard(page, 'Melee attacks');
  });

  await page
    .getByTestId('physical-attack-preview-toggle-punch-bothArms')
    .first()
    .click();
  const preview = page.getByTestId('physical-attack-preview');
  await onBothScreens(page, info, 'both-arms', async () => {
    await openOrders(page);
    await expect(preview.getByTestId('physical-forecast-tn')).toHaveCount(2);
    await page
      .getByTestId('physical-forecast-confirm-button')
      .scrollIntoViewIfNeeded();
  });
  await page.getByTestId('physical-forecast-back-button').click();

  const dodge = page.getByTestId('command-btn-facing.order.dodge');
  await expect(dodge).toHaveCount(0);
  // Quick games have no pilot abilities, so give the pilot this one.
  await page.evaluate(() => {
    const { gameplay } = window.__ZUSTAND_STORES__!;
    const session = gameplay.getState().session!;
    const { id } = session.units.find((unit) => unit.side === 'player')!;
    const { units } = session.currentState;
    gameplay.setState({
      session: {
        ...session,
        currentState: {
          ...session.currentState,
          units: {
            ...units,
            [id]: { ...units[id], abilities: ['dodge_maneuver'] },
          },
        },
      },
    });
  });
  await onBothScreens(page, info, 'dodge', async () => {
    await showUnitActions(page);
    await expect(dodge).toBeInViewport({ ratio: 1 });
  });
});

test('a Raven switches to ECCM, and shuts down on purpose @game', async ({
  page,
}, info) => {
  await startMovement(page, 'raven-rvn-3l', 'Raven RVN-3L');
  await expect(
    page.getByRole('button', { name: 'Stabilize', exact: true }),
  ).toHaveCount(0);
  await giveOrder(page, info, 'Switch to ECCM');
  await expect(
    gearOrders(page).filter({ hasText: 'Switch to ECCM' }),
  ).toHaveCount(0);
  await giveOrder(page, info, 'Shut Down');
  await expect.poll(async () => (await playerUnit(page)).shutdown).toBe(true);
});

test('the shooting button keeps a Submachine Gun and its location readable @game', async ({
  page,
}, info) => {
  await startMovement(
    page,
    'infantry:beast-infantry-horse-smg',
    'Beast Infantry (Horse) (SMG)',
  );
  await holdUntilShooting(page);
  await onBothScreens(page, info, 'no-enemy', async () => {
    const targets = page.getByTestId('compact-targets');
    await expect(
      targets.getByRole('button', { name: '1 without a shot' }),
    ).toBeVisible();
    await expect(targets.getByRole('status')).toHaveText('No Valid Targets');
    const hold = page.getByTestId('volley-hold-fire-button');
    await expect(hold).toHaveAccessibleName('Hold Fire');
    await expect(hold).toBeEnabled();
    await expect(page.getByTestId('volley-fire-button')).toBeDisabled();
    await expectNoOverlap(
      [
        { label: 'Reason', locator: page.getByTestId('compact-targets') },
        { label: 'Total', locator: page.getByTestId('shot-total') },
      ],
      'No enemy in reach',
    );
  });
  await openWeapons(page);
  await onBothScreens(page, info, 'submachine-gun', async () => {
    // The visual label is short. The button still speaks its full name.
    const button = page
      .getByTestId('attack-weapon-palette')
      .getByRole('button', { name: /^Submachine Gun/i });
    await expect(button).toBeInViewport({ ratio: 1 });
    if (page.viewportSize()?.width === PHONE.width) {
      await expectKeyOffBoard(page);
      await expect(page.getByTestId('compact-lens')).toBeHidden();
      await expect(page.getByTestId('lock-facing')).toHaveCount(0);
      await expectClearBoard(page, 'infantry');
    }
    const name = button.getByText('SMG', { exact: true });
    const count = button.getByTestId(/^weapon-count-/);
    await expectNoOverlap(
      [
        { label: 'Weapon', locator: name },
        { label: 'Count', locator: count },
      ],
      'Shooting button',
    );
    for (const label of [name, count]) {
      await expect(label).toBeVisible();
      expect
        .soft(
          await label.evaluate((el) => el.scrollWidth - el.clientWidth),
          label.toString(),
        )
        .toBeLessThanOrEqual(1);
    }
  });
});

test('an Archer can read both ammunition orders alongside the heat ledger @game', async ({
  page,
}, info) => {
  await startMovement(page, 'archer-arc-2r', 'Archer ARC-2R');
  await holdUntilShooting(page);
  const feeds = page.getByRole('button', { name: /^Feed LRM 20 / });
  await expect(feeds).toHaveCount(2, { timeout: 5000 });
  const left = feeds.first();
  const right = feeds.last();
  for (const size of [
    DESKTOP,
    { width: 568, height: 320 },
    { width: 320, height: 568 },
    PHONE,
  ]) {
    await page.setViewportSize(size);
    await expect(page.getByTestId('compact-status')).toBeVisible();
    if (size !== DESKTOP) {
      await expect(page.locator('[data-phone-battle]')).toBeVisible();
      await confirmFacing(page);
      await compareTargets(page);
      await expect(page.getByTestId('compact-system-orders')).toBeHidden();
      await expect(page.getByTestId('attack-heat-ledger')).toBeInViewport({
        ratio: 1,
      });
      await expectClearBoard(page, 'Archer');
      await showUnitActions(page);
      await expect(feeds).toHaveCount(2);
      await expect(page.getByTestId('attack-heat-ledger')).toBeHidden();
      const summary = page.locator('summary[aria-label="Dump Ammunition"]');
      await expectNoOverlap(
        [
          { label: 'First feed', locator: left },
          { label: 'Second feed', locator: right },
          { label: 'Dump', locator: summary },
        ],
        'Ammo orders on phone',
      );
      for (const order of [left, right, summary]) {
        await order.scrollIntoViewIfNeeded();
        await expect(order).toBeInViewport({ ratio: 1 });
        expect(
          await order.evaluate((el) => el.scrollWidth - el.clientWidth),
        ).toBeLessThanOrEqual(1);
        await order.tap({ trial: true });
      }
      await expectClearBoard(page, 'Archer unit actions');
      await page.screenshot({
        path: info.outputPath('ammo-' + size.width + '.png'),
      });
      await closeBattlePanel(page);
      continue;
    }
    await expect(
      page.getByRole('radiogroup', { name: 'Torso twist' }),
    ).toBeVisible();
    await confirmFacing(page);
    await compareTargets(page);
    await page.screenshot({
      path: info.outputPath('ammo-' + size.width + '.png'),
    });
    await expectNoOverlap(
      [
        { label: 'First feed', locator: left },
        { label: 'Second feed', locator: right },
        {
          label: 'Dump',
          locator: page.locator('summary[aria-label="Dump Ammunition"]'),
        },
        { label: 'Heat', locator: page.getByTestId('attack-heat-ledger') },
        { label: 'Phase', locator: page.getByTestId('compact-status') },
        { label: 'Pending', locator: page.getByTestId('compact-pending') },
        { label: 'Camera', locator: page.getByTestId('compact-lens') },
        {
          label: 'Battle tools',
          locator: page.getByRole('group', { name: 'Battle tools' }),
        },
        { label: 'Enemies', locator: page.getByTestId('compact-targets') },
        {
          label: 'Fire controls',
          locator: page.getByTestId('volley-fire-button'),
        },
        {
          label: 'Rotation',
          locator: page.getByTestId('isometric-rotation-controls'),
        },
      ],
      'Ammo feed at ' + size.width,
    );
    await expectKeyOffBoard(page);
    const phase = page.getByTestId('phase-name');
    expect
      .soft(
        await phase.evaluate((el) => el.scrollWidth - el.clientWidth),
        'the phase is cut off',
      )
      .toBeLessThanOrEqual(1);
    // The one-line bar leaves the goal to its tooltip and the Objective menu entry.
    const status = page.getByTestId('compact-status');
    await expect(status.getByTestId('battle-goal')).toHaveCount(0);
    await expect(status).toHaveAttribute('title', /\nGoal: \S/);
    expect((await status.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    const goal = await openBattleObjective(page);
    await goal.scrollIntoViewIfNeeded();
    await expect(goal).toBeInViewport({ ratio: 1 });
    expect(await status.getAttribute('title')).toContain(
      'Goal: ' + (await goal.locator('strong').textContent()),
    );
    expect
      .soft(
        await goal.evaluate((el) => el.scrollWidth - el.clientWidth),
        'the goal is cut off',
      )
      .toBeLessThanOrEqual(1);
    await closeBattlePanel(page);
    await expect(goal).toBeHidden();
    const prompt = page.getByTestId('compact-targets');
    // The scrolling order column receives taps even between its buttons.
    await expectNoOverlap(
      [
        { label: 'Orders', locator: page.getByTestId('compact-system-orders') },
        { label: 'Heat', locator: page.getByTestId('attack-heat-ledger') },
        { label: 'Enemies', locator: prompt },
      ],
      'Ammunition and heat at ' + size.width,
    );
    const listed = (await prompt.boundingBox())!;
    const total = (await page.getByTestId('shot-total').boundingBox())!;
    // The target wheel rises along the right rim. The heat and fire
    // controls stay anchored in the bottom corner as the list changes.
    expect(listed.y + listed.height).toBeLessThanOrEqual(total.y);
    expect(size.width - listed.x - listed.width).toBeLessThanOrEqual(16);
    expect(size.height - total.y - total.height).toBeLessThanOrEqual(8);
    expect(size.width - total.x - total.width).toBeLessThanOrEqual(8);
    if (size.width === DESKTOP.width) {
      const name = page
        .getByTestId('tabletop-label')
        .filter({ hasText: 'Archer' })
        .locator(':scope > g > rect:first-child');
      const mixed = page.locator(
        '[data-projection-status-badge-status="mixed"] > rect',
      );
      await expect(name).toBeVisible();
      await expect(mixed.first()).toBeVisible();
      const plate = (await name.boundingBox())!;
      const overlaps = await mixed.evaluateAll(
        (badges, p) =>
          badges.filter((badge) => {
            const r = badge.getBoundingClientRect();
            return (
              r.left < p.x + p.width &&
              r.right > p.x &&
              r.top < p.y + p.height &&
              r.bottom > p.y
            );
          }).length,
        plate,
      );
      expect.soft(overlaps, 'Archer and mixed projection badges').toBe(0);
    }
    for (const order of [left, right]) {
      await expect(order).toBeInViewport({ ratio: 1, timeout: 1000 });
      expect(
        await order.evaluate((el) => el.scrollWidth - el.clientWidth),
      ).toBeLessThanOrEqual(1);
      await order.tap({ trial: true });
    }
  }
});

test('a Raven can fire its TAG @game', async ({ page }, info) => {
  await startMovement(page, 'raven-rvn-3l', 'Raven RVN-3L');
  await holdUntilShooting(page);
  await openWeapons(page);
  await onBothScreens(page, info, 'tag', async () => {
    const tag = page.getByRole('button', { name: /^TAG\b/ });
    await tag.scrollIntoViewIfNeeded();
    await expect(tag).toBeInViewport({ ratio: 1 });
    await expect(tag).toBeEnabled();
    await expectKeyOffBoard(page);
    if (page.viewportSize()?.width === PHONE.width) {
      await expect(gearOrders(page).first()).toBeHidden();
      return;
    }
    // The gear orders and the weapons stay apart on desktop.
    await expectNoOverlap(
      [
        { label: 'Gear orders', locator: gearOrders(page).first() },
        { label: 'Weapons', locator: page.getByTestId('weapon-types') },
      ],
      'TAG',
    );
  });
});

test('a weapon without targets says why and leaves the map key free @game', async ({
  page,
}, info) => {
  await startMovement(page, 'atlas-as7-d', 'Atlas AS7-D');
  await holdUntilShooting(page);
  await openWeapons(page);
  await onBothScreens(page, info, 'no-targets', async () => {
    const gun = page.getByTestId('weapon-type-ac-20');
    await gun.scrollIntoViewIfNeeded();
    await expect(gun).toBeInViewport({ ratio: 1 });
    await expect(gun.getByRole('button', { name: /^AC\/20/ })).toHaveAttribute(
      'title',
      /^AC\/20: \S/,
    );
    await expect(gun.getByTestId('weapon-count-ac-20')).toHaveText('0/0');
    await expect(
      gun.getByRole('button', { name: /^One AC\/20 more/ }),
    ).toHaveAttribute('aria-disabled', 'true');
    const phone = page.viewportSize()?.width === PHONE.width;
    if (phone) await expectClearBoard(page, 'no targets');
    const tools = page.getByTestId('attack-weapon-palette').getByRole('button');
    const tooSmall = await tools.evaluateAll((buttons) =>
      buttons
        .filter((el) => {
          const rect = el.getBoundingClientRect();
          return Math.min(rect.width, rect.height) < 44;
        })
        .map((el) => el.getAttribute('aria-label')),
    );
    expect.soft(tooSmall, 'Touch controls of the weapon menu').toEqual([]);
    if (!phone)
      await expectNoOverlap(
        [
          { label: 'Weapons', locator: page.getByTestId('weapon-types') },
          { label: 'Phase', locator: page.getByTestId('compact-status') },
        ],
        'Shooting instructions',
      );
    await expectKeyInMapTools(page);
  });
});

test('a Colossus charges a PPC capacitor @game', async ({ page }, info) => {
  await startMovement(page, 'colossus-cls-5s', 'Colossus CLS-5S');
  await giveOrder(page, info, 'Charge PPC Capacitor (Left Arm)');
});

test('a Black Knight raises its shield @game', async ({ page }, info) => {
  await startMovement(page, 'black-knight-blk-nt-2y', 'Black Knight BLK-NT-2Y');
  await giveOrder(page, info, 'Raise Shield (Right Arm)');
  await showUnitActions(page);
  await expect(
    gearOrders(page).and(
      page.getByRole('button', { name: 'Lower Shield (Right Arm)' }),
    ),
  ).toBeInViewport({ ratio: 1 });
});

test('a Quasimodo switches its Blue Shield on @game', async ({
  page,
}, info) => {
  await startMovement(page, 'quasimodo-qsm-3d', 'Quasimodo QSM-3D');
  await giveOrder(page, info, 'Blue Shield On');
});

test('the crew of a command console swaps seats @game', async ({
  page,
}, info) => {
  await startMovement(page, 'atlas-as7-d-dc', 'Atlas AS7-D-DC');
  await giveOrder(page, info, 'Swap Crew Seats');
  await onBothScreens(page, info, 'crew-swap-ordered', async () => {
    await showUnitActions(page);
    await expect(
      gearOrders(page).and(
        page.getByRole('button', { name: 'Keep Crew Seats' }),
      ),
    ).toBeInViewport({ ratio: 1 });
  });
  expect((await playerUnit(page)).crewSwap).toBe('ordered');
});

test('an Exterminator cannot aim its anti-missile system @game', async ({
  page,
}, info) => {
  await startMovement(page, 'exterminator-ext-4c', 'Exterminator EXT-4C');
  await holdUntilShooting(page);
  await onBothScreens(page, info, 'ams', async () => {
    await openWeapons(page);
    await expect(
      page.getByRole('button', {
        name: /^Anti-Missile System.*Fires automatically/i,
      }),
    ).toBeVisible();
    await expect(
      page.getByRole('button', { name: /^One Anti-Missile System more/i }),
    ).toHaveAttribute('aria-disabled', 'true');
  });
});

test('a tank uses its supercharger and turns both its turrets @game', async ({
  page,
}, info) => {
  await startMovement(
    page,
    'vehicles:vedette-medium-tank-v-g7x',
    'Vedette V-G7X',
  );
  const { id, facing } = await playerUnit(page);
  const supercharger = page.getByTestId(
    'command-btn-movement.activate-supercharger',
  );
  await onBothScreens(page, info, 'supercharger', async () => {
    await showUnitActions(page);
    await supercharger.scrollIntoViewIfNeeded();
    await expect(supercharger).toBeInViewport({ ratio: 1 });
    await expect(supercharger).toBeEnabled();
  });
  await supercharger.click();
  await holdUntilShooting(page);
  const rear = page.getByTestId('turret-option-rear');
  const front = page.getByTestId('front-turret-option-right-front');
  await onBothScreens(page, info, 'turrets', async () => {
    // A tank keeps no heat, so no heat forecast stands beside the turret dials.
    await expect(page.getByTestId('attack-heat-ledger')).toHaveCount(0);
    for (const [name, facingOption] of [
      ['turret', rear],
      ['front-turret', front],
    ] as const) {
      await page.getByTestId(`show-${name}`).click();
      await facingOption.click();
      await expect(facingOption).toHaveAttribute('aria-checked', 'true');
    }
  });
  await page.evaluate(
    ({ id, facing }) => {
      const { gameplay } = window.__ZUSTAND_STORES__!;
      const host = gameplay.getState().interactiveSession!;
      host.torsoTwist(id, ((facing + 3) % 6) as typeof facing);
      host.pivotTurret(id, ((facing + 1) % 6) as typeof facing, 'front');
      gameplay.setState({ session: host.getSession() });
    },
    { id, facing },
  );
  await onBothScreens(page, info, 'turned', async () => {
    const token = page.getByTestId('unit-token-' + id);
    await expect(token.getByTestId('vehicle-turret')).toHaveAttribute(
      'data-turret-facing',
      String((facing + 3) % 6),
    );
    await expect(token.getByTestId('vehicle-front-turret')).toHaveAttribute(
      'data-turret-facing',
      String((facing + 1) % 6),
    );
  });
});

test('a Silver Fox puts its Angel suite on ECM & ECCM @game', async ({
  page,
}, info) => {
  await startMovement(page, 'silver-fox-svr-5x', 'Silver Fox SVR-5X');
  await giveOrder(page, info, 'Switch to ECM & ECCM');
});

test('a Templar fires a laser in Pulse mode @game', async ({ page }, info) => {
  await startMovement(page, 'templar-tlr1-orisc', 'Templar TLR1-ORISC');
  await holdUntilShooting(page);
  await openWeapons(page);
  await page.getByTestId('weapon-pick-large-laser').click();
  await page.getByTestId('shot-details').click();
  const mode = page.getByRole('button', { name: /^Large Laser fire mode/ });
  await expect(mode).toHaveAccessibleName(/· Direct$/);
  await mode.click();
  const modifiers = page.getByTestId('compact-shot-modifiers');
  await expect(modifiers).toBeInViewport({ ratio: 1 });
  await onBothScreens(page, info, 'pulse', async () => {
    const phone = page.viewportSize()?.width === PHONE.width;
    if (phone) {
      await expect(page.getByTestId('compact-system-orders')).toBeHidden();
      await expect(modifiers).toBeHidden();
      await page.getByTestId('shot-details').tap();
      await expectClearBoard(page, 'Templar shot details');
    }
    await expect(mode).toHaveAttribute('title', 'Fire mode: Pulse');
    await expect(mode).toBeInViewport({ ratio: 1 });
    if (phone) {
      await expect(modifiers).toBeVisible();
      await closeBattlePanel(page);
      await showUnitActions(page);
      await expect(page.getByTestId('compact-system-orders')).toBeVisible();
      await expect(modifiers).toBeHidden();
      await expectClearBoard(page, 'Templar unit actions');
      await closeBattlePanel(page);
      return;
    }
    const orders = page.getByTestId('compact-system-orders');
    await expect(orders).toBeVisible();
    await expect(modifiers).toBeVisible();
    await expectKeyOffBoard(page);
    await expectNoOverlap(
      [
        { label: 'Equipment orders', locator: orders },
        { label: 'Shot modifiers', locator: modifiers },
        { label: 'Camera', locator: page.getByTestId('compact-lens') },
      ],
      'Selected shot',
    );
    await closeBattlePanel(page);
  });
});

test('a Hachiwara switches its vibroblade on and swings it @game', async ({
  page,
}, info) => {
  await page.setViewportSize(DESKTOP);
  await preparePhysicalLayout(
    page,
    'walk',
    field('hachiwara-hca-3t', 'Hachiwara HCA-3T'),
  );
  await giveOrder(page, info, 'Vibroblade On (Right Arm)', 'Turn On');
  await page.setViewportSize(DESKTOP);
  await expect(page.getByTestId('desktop-battle')).toBeVisible();
  const chips = page.getByTestId('focused-movement-effects');
  await expect(chips).toBeInViewport({ ratio: 1 });
  await expectKeyOffBoard(page);
  const blade = page
    .locator('[data-testid^="physical-attack-preview-toggle-vibroblade-"]')
    .first();
  await onBothScreens(page, info, 'vibroblade', async () => {
    await openMeleeOrders(page);
    await blade.scrollIntoViewIfNeeded();
    await expect(blade).toBeInViewport({ ratio: 1 });
    await expect(blade).toBeEnabled();
  });
});

test('a Kiso is offered the tools in its torsos @game', async ({
  page,
}, info) => {
  await page.setViewportSize(DESKTOP);
  await preparePhysicalLayout(
    page,
    'walk',
    field('kiso-k-3n-kr5-constructionmech', 'Kiso K-3N-KR5'),
  );
  const tools = page.locator(
    '[data-testid^="physical-attack-preview-toggle-backhoe-"], [data-testid^="physical-attack-preview-toggle-dual-saw-"]',
  );
  await onBothScreens(page, info, 'tools', async () => {
    await openMeleeOrders(page);
    await expect(tools).toHaveCount(2);
    await tools.last().scrollIntoViewIfNeeded();
    await expect(tools.last()).toBeInViewport({ ratio: 1 });
  });
});

test('an Atlas steps back with the pad and keeps facing the enemy @game', async ({
  page,
}, info) => {
  await startMovement(page, 'atlas-as7-d', 'Atlas AS7-D');
  const before = await playerUnit(page);
  const back = page.getByTestId('step-backward');
  await onBothScreens(page, info, 'direction-pad', async () => {
    await showPad(page);
    await expect(back).toBeInViewport({ ratio: 1 });
  });
  await expect(page.getByText(/walk backwards/i)).toHaveCount(0);
  const legs = () =>
    page.evaluate(() => {
      const { movementIntent } = window.__ZUSTAND_STORES__!.gameplay.getState();
      return movementIntent.items.flatMap((item) =>
        item.kind === 'locomotion' ? item.legs : [],
      ).length;
    });
  await back.tap();
  await expect.poll(legs).toBe(1);
  // One hex too many, and back again.
  if ((await back.getAttribute('aria-disabled')) !== 'true') {
    await back.tap();
    await expect.poll(legs).toBe(2);
    await page.getByTestId('undo-step').tap();
    await expect.poll(legs).toBe(1);
  }
  await onBothScreens(page, info, 'backward-route', async () => {
    await openOrders(page);
    await expect(page.getByTestId('budget-option-walk')).toBeInViewport();
    await expect(page.getByTestId('budget-option-run')).toHaveCount(0);
  });
  await page.getByTestId('budget-option-walk').click();
  await page.getByTestId('movement-lock-in-btn').click();
  await expect
    .poll(async () => (await playerUnit(page)).movedBackwardThisTurn)
    .toBe(true);
  const after = await playerUnit(page);
  expect(after.position).not.toEqual(before.position);
  expect(after.facing).toBe(before.facing);
});

test('an Atlas dumps an ammunition bin from its unit actions @game', async ({
  page,
}, info) => {
  await startMovement(page, 'atlas-as7-d', 'Atlas AS7-D');
  // Five bins: their orders wait behind one button, not on the board.
  await expect(gearOrders(page).filter({ hasText: / rounds$/ })).toHaveCount(5);
  for (const bin of await gearOrders(page)
    .filter({ hasText: / rounds$/ })
    .all())
    await expect(bin).toBeHidden();
  const label = 'Dump Ammunition (SRM 6, Left Torso, 15 rounds)';
  const dump = page.getByRole('button', { name: label, exact: true });
  const question = page.getByRole('group', { name: `${label}?` });
  const confirm = question.getByRole('button', { name: `Confirm ${label}` });
  await onBothScreens(page, info, 'dump', async () => {
    await openAmmoDumps(page);
    await dump.scrollIntoViewIfNeeded();
    await expect(dump).toBeInViewport({ ratio: 1 });
  });
  await onBothScreens(page, info, 'dump-confirm', async () => {
    const cancel = question.getByRole('button', { name: 'Cancel' });
    await openAmmoDumps(page);
    await dump.click();
    await expect(cancel).toBeFocused();
    if (await page.locator('[data-phone-battle]').isVisible())
      await expectClearBoard(page, 'Confirm dump');
    await confirm.scrollIntoViewIfNeeded();
    await expect(confirm).toBeInViewport({ ratio: 1 });
    await cancel.click();
    await expect(question).toHaveCount(0);
    await expect(dump).toBeFocused();
  });
  await dump.click();
  await confirm.click();
  await expect
    .poll(async () =>
      Object.values((await playerUnit(page)).ammoState ?? {}).map(
        ({ dump }) => dump,
      ),
    )
    .toContain('ordered');
});

test('an unanswered dump question closes on a resize and leaves the orders free @game', async ({
  page,
}) => {
  await startMovement(page, 'atlas-as7-d', 'Atlas AS7-D');
  await openAmmoDumps(page);
  await page.getByRole('button', { name: /^Dump Ammunition \(SRM 6/ }).click();
  const question = page.getByRole('group', { name: /^Dump Ammunition .*\?$/ });
  const cancel = question.getByRole('button', { name: 'Cancel' });
  await expect(cancel).toBeFocused();
  await page.setViewportSize(PHONE);
  await expect(page.getByTestId('compact-battle')).toBeVisible();
  // The new layout has a new button, so the question goes, as for Shut Down.
  await expect(question).toHaveCount(0);
  await showUnitActions(page);
  await page.getByRole('button', { name: 'Shut Down', exact: true }).click();
  await expect(
    page.getByRole('button', { name: 'Confirm Shut Down', exact: true }),
  ).toBeVisible();
});

test('an Atlas in melee opens its ammunition from the one button beside it @game', async ({
  page,
}, info) => {
  await page.setViewportSize(DESKTOP);
  await preparePhysicalLayout(page);
  const bins = page.getByRole('button', {
    name: /^Dump Ammunition \(.+, \d+ rounds\)$/,
    includeHidden: true,
  });
  await onBothScreens(page, info, 'melee-dump', async () => {
    // Every bin is behind that button, and none among the melee orders.
    await expect(bins).toHaveCount(5);
    await expect(gearOrders(page).filter({ hasText: / rounds$/ })).toHaveCount(
      5,
    );
    await openAmmoDumps(page);
    // Without scrolling: all five on a desktop, three or more on a phone.
    const phone = await page.locator('[data-phone-battle]').isVisible();
    const inView = async () => {
      const shown = await Promise.all(
        (await bins.all()).map((bin) =>
          bin.evaluate(
            (row) =>
              new Promise<boolean>((resolve) =>
                new IntersectionObserver(([entry], observer) => {
                  observer.disconnect();
                  resolve(entry.intersectionRatio > 0.99);
                }).observe(row),
              ),
          ),
        ),
      );
      return shown.filter(Boolean).length;
    };
    await expect.poll(inView).toBeGreaterThanOrEqual(phone ? 3 : 5);
    for (const bin of await bins.all()) {
      await bin.scrollIntoViewIfNeeded();
      await expect(bin).toBeInViewport({ ratio: 1 });
      await bin.click({ trial: true });
    }
  });
  await bins.first().click();
  const question = page.getByRole('group', { name: /^Dump Ammunition .*\?$/ });
  await question.getByRole('button', { name: /^Confirm Dump/ }).click();
  await expect
    .poll(async () =>
      Object.values((await playerUnit(page)).ammoState ?? {}).map(
        ({ dump }) => dump,
      ),
    )
    .toContain('ordered');
});

test('a Stuka turns, flies its orders and takes no ground moves @game', async ({
  page,
}, info) => {
  await startMovement(page, 'aerospace:stuka-stu-k5', 'Stuka STU-K5');
  const flight = page.getByRole('group', { name: 'Flight Orders' });
  const fly = flight.getByRole('button', { name: 'Fly', exact: true });
  const checkFlightActions = async () => {
    for (const name of ['Fly', 'Fly Straight On', 'Land', 'Vertical Landing']) {
      await expect(
        flight.getByRole('button', { name, exact: true }),
      ).toBeInViewport({ ratio: 1, timeout: 2500 });
    }
  };
  for (const size of [DESKTOP, ...SMALL_PHONES, PHONE]) {
    await page.setViewportSize(size);
    const panel = await openOrders(page);
    const options = flight.locator('[data-flight-options]');
    const rim = flight.locator('[data-wheel-rim][data-scrolling]');
    const summary = flight.getByTestId('flight-summary');
    await expect
      .poll(() =>
        options.evaluate((list) => {
          const box = (name: string) =>
            list
              .querySelector(`button[aria-label="${name}"]`)!
              .getBoundingClientRect();
          return {
            completeRows:
              list.clientHeight >= 88 && list.clientHeight % 44 === 0,
            fits: list.scrollWidth <= list.clientWidth,
            left: box('Turn Left').x === box('Decrease Turn After').x,
            right: box('Turn Right').x === box('Increase Turn After').x,
          };
        }),
      )
      .toEqual({ completeRows: true, fits: true, left: true, right: true });
    await expect(summary).not.toContainText('Alt 5');
    if (size === DESKTOP) {
      await checkFlightActions();
      await expect(rim).toHaveCount(0);
    } else {
      await expect(rim).toBeVisible();
      await expectClearBoard(page, 'Flight settings');
      await checkFlightActions();
      await expect(summary).toBeInViewport({ ratio: 1 });
    }
    if (
      size === DESKTOP ||
      size === PHONE ||
      size.width === 320 ||
      size.width === 568
    ) {
      // Loading replaces steering. Keep capacity and the way back in view.
      const loads = flight.getByRole('button', { name: /^Ordnance/ });
      await loads.click();
      const done = flight.getByRole('button', { name: 'Finish Loading' });
      const total = flight.getByRole('heading', { name: 'Ordnance 0 / 20' });
      await expect(done).toBeFocused();
      await expect(fly).toBeHidden();
      await expect(summary).toBeHidden();
      await expect(rim).toBeVisible();
      // Only the ordnance list scrolls. A second scroll range can drag the
      // fixed heading offscreen as the pilot reaches a later load.
      await expect
        .poll(() =>
          panel
            .locator(':scope > [data-battle-scroll]')
            .evaluate((body) => body.scrollHeight - body.clientHeight),
        )
        .toBe(0);
      await expect
        .poll(() =>
          options.evaluate((list) => ({
            whole: list.clientHeight >= 44 && list.clientHeight % 44 === 0,
            fits: list.scrollWidth <= list.clientWidth,
            costs: new Set(
              [...list.querySelectorAll('[data-flight-cost]')].map(
                (cost) => cost.getBoundingClientRect().right,
              ),
            ).size,
            rows: [...list.querySelectorAll('[data-flight-field]')].every(
              (row) => row.getBoundingClientRect().height === 44,
            ),
          })),
        )
        .toEqual({ whole: true, fits: true, costs: 1, rows: true });
      for (const name of [
        'Increase Thunder Bombs',
        'Increase Light Air-to-Air Missiles',
      ]) {
        const load = flight.getByRole('button', { name });
        await load.scrollIntoViewIfNeeded();
        await expect(load).toBeInViewport({ ratio: 1 });
        await expect(total).toBeInViewport({ ratio: 1 });
        await expect(done).toBeInViewport({ ratio: 1 });
      }
      await expect
        .poll(() =>
          options.evaluate((list) => {
            const { top, bottom } = list.getBoundingClientRect();
            return [...list.querySelectorAll('button')].flatMap((button) => {
              const box = button.getBoundingClientRect();
              if (box.bottom <= top || box.top >= bottom) return [];
              return box.top < top || box.bottom > bottom
                ? [button.ariaLabel ?? button.textContent]
                : [];
            });
          }),
        )
        .toEqual([]);
      if (size !== DESKTOP) await expectClearBoard(page, 'Loading ordnance');
      await done.press('Enter');
      await expect(loads).toBeFocused();
      if (size !== DESKTOP) await expect(summary).toContainText('Alt 5');
      await expect(summary).toBeInViewport({ ratio: 1 });
      if (size !== DESKTOP) await expectClearBoard(page, 'Flight forecast');
      await checkFlightActions();
      await flight
        .getByRole('button', { name: 'Increase Velocity' })
        .scrollIntoViewIfNeeded();
      await expect(summary).not.toContainText('Alt 5');
    }
    const stuka = page.locator(
      '[data-testid^="unit-token-"][aria-label*="Stuka"]',
    );
    const nameplate = page
      .getByTestId('tabletop-label')
      .filter({ hasText: /Stuka/ })
      .locator('rect')
      .first();
    const opponent = page.getByTestId('tabletop-mech-base');
    const markers = [stuka, nameplate, opponent];
    if (size === DESKTOP)
      markers.push(
        page
          .getByTestId('tabletop-label')
          .filter({ hasText: /Awesome/ })
          .locator('rect')
          .first(),
      );
    for (const locator of markers) {
      await expect(locator).toBeInViewport({ ratio: 1 });
      await expectNoOverlap(
        [
          { label: 'Flight controls', locator: panel },
          { label: 'Unit or nameplate', locator },
        ],
        `Flight orders at ${size.width} × ${size.height}`,
      );
    }
    for (const name of ['Increase Velocity', 'Increase Altitude'])
      await expect(flight.getByRole('button', { name })).toBeInViewport({
        ratio: 1,
        timeout: 2500,
      });
    await closeBattlePanel(page);
  }
  await onBothScreens(page, info, 'flight', async () => {
    await openOrders(page);
    await expect(flight).toBeVisible();
    await fly.scrollIntoViewIfNeeded();
    await expect(fly).toBeInViewport({ ratio: 1 });
    await expect(fly).toBeEnabled();
    if (page.viewportSize()?.width === PHONE.width)
      await expectClearBoard(page, 'Flight orders');
    // The ground movement panel stays away.
    await expect(page.getByText(/Commit Move/)).toHaveCount(0);
    await expect(
      page.getByRole('button', { name: 'Pass Activation', exact: true }),
    ).toHaveCount(0);
  });
  // The drawer shrinks when the available height changes. Keep the
  // flight action the player scrolled to in reach.
  await page.setViewportSize({ width: 320, height: 480 });
  await checkFlightActions();
  await flight.getByRole('button', { name: 'Turn Left' }).click();
  await flight.getByRole('button', { name: 'Increase Altitude' }).click();
  await onBothScreens(page, info, 'flight-turned', async () => {
    await openOrders(page);
    await expect(
      flight.getByRole('list', { name: 'Ordered Turns' }),
    ).toBeVisible();
    await expect
      .poll(() =>
        flight
          .locator('[data-flight-outcome]')
          .evaluate((box) => box.scrollHeight <= box.clientHeight),
      )
      .toBe(true);
    await expect(fly).toBeEnabled();
  });
  const before = await playerUnit(page);
  await fly.click();
  await expect
    .poll(async () => (await playerUnit(page)).position)
    .not.toEqual(before.position);
  await onBothScreens(page, info, 'flown', async () => {});
});

async function flyStuka(page: Page) {
  await startMovement(page, 'aerospace:stuka-stu-k5', 'Stuka STU-K5');
  await openOrders(page);
  const flight = page.getByRole('group', { name: 'Flight Orders' });
  const lower = flight.getByRole('button', { name: 'Decrease Altitude' });
  for (const altitude of [4, 3]) {
    await lower.click();
    await expect(
      flight.getByRole('spinbutton', { name: 'Altitude' }),
    ).toHaveValue(String(altitude));
    await expect(flight.getByTestId('flight-summary')).not.toContainText(
      'Alt ',
    );
  }
  await flight.getByRole('button', { name: 'Fly', exact: true }).click();
  await expect
    .poll(async () => (await playerUnit(page)).lockState)
    .not.toBe('pending');
  await holdUntilShooting(page);

  await page.setViewportSize(DESKTOP);
}

test('a Stuka strafes the enemy under its path @game', async ({
  page,
}, info) => {
  await flyStuka(page);
  await page.getByRole('button', { name: 'Strafe', exact: true }).click();
  const dialog = page.getByTestId('strafe-dialog');
  const lasers = dialog.getByRole('spinbutton', { name: 'Large Laser' });
  const medium = dialog.getByRole('spinbutton', { name: 'Medium Laser' });
  const less = dialog.getByRole('button', { name: 'Decrease Medium Laser' });
  const more = dialog.getByRole('button', { name: 'Increase Medium Laser' });
  const first = dialog.getByRole('combobox', { name: 'First Hex' });
  await onBothScreens(page, info, 'strafe', async () => {
    await expect(dialog).toBeVisible();
    await expect(page.locator('[data-command-id="strafe"]')).toBeHidden();
    await expect(lasers).toHaveValue('4');
    await expect(medium).toHaveValue('1');
    await expect(more).toBeDisabled();
    await expect(dialog.getByRole('checkbox')).toHaveCount(0);
    await expect(first).toHaveAccessibleDescription(
      /Each weapon fires at every unit/,
    );
    await expect(
      dialog.getByRole('heading', { name: 'Strafe' }),
    ).toHaveAttribute('title', /Each weapon fires at every unit/);
    await expect(
      dialog.getByRole('button', { name: 'Decrease Large Laser' }),
    ).toBeInViewport({
      ratio: 1,
    });
    await expect(dialog.getByTestId('strafe-fire')).toHaveAccessibleDescription(
      /5 weapons.*Heat 35/,
    );
    await expect(dialog.getByText(/To hit \d+\+/)).toBeInViewport({ ratio: 1 });
    if (page.viewportSize()?.width === PHONE.width)
      await expectClearBoard(page, 'Strafe');
    await expect(dialog.getByTestId('strafe-fire')).toBeInViewport({
      ratio: 1,
    });
  });
  const unavailable = dialog
    .locator('summary')
    .filter({ hasText: 'Unavailable' });
  await lasers.fill('0');
  await lasers.press('Tab');
  await expect(
    dialog.getByRole('button', { name: 'Increase Large Laser' }),
  ).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(less).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(medium).toHaveValue('0');
  await expect(less).toBeDisabled();
  await expect(dialog.getByTestId('strafe-fire')).toBeDisabled();
  await page.keyboard.press('Tab');
  await expect(medium).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(more).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(unavailable).toBeFocused();
  await unavailable.press('Tab');
  const cancel = dialog.getByRole('button', { name: 'Cancel' });
  await expect(cancel).toBeFocused();
  await cancel.press('Shift+Tab');
  await expect(unavailable).toBeFocused();
  await unavailable.press('Enter');
  await expect(dialog.getByRole('checkbox', { name: 'LRM 20' })).toBeDisabled();
  await unavailable.press('Enter');
  await unavailable.press('Shift+Tab');
  await expect(more).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(medium).toHaveValue('1');
  await expect(dialog.getByTestId('strafe-fire')).toBeEnabled();
  await lasers.fill('4');
  await dialog.getByRole('button', { name: 'Decrease Large Laser' }).click();
  await expect(dialog.getByTestId('strafe-fire')).toHaveAccessibleDescription(
    /4 weapons.*Heat 27/,
  );
  await dialog.getByRole('button', { name: 'Increase Large Laser' }).click();
  await expect(dialog.getByTestId('strafe-fire')).toHaveAccessibleDescription(
    /5 weapons.*Heat 35/,
  );
  await dialog.getByTestId('strafe-fire').click();
  await expect
    .poll(() =>
      page.evaluate(() =>
        window
          .__ZUSTAND_STORES__!.gameplay.getState()
          .interactiveSession!.getSession()
          .events.some(
            ({ type, payload }) =>
              type === 'attack_declared' && 'strafing' in payload,
          ),
      ),
    )
    .toBe(true);
});

test('a Stuka can read unavailable weapons and return to its target on short phones @game', async ({
  page,
}, info) => {
  await flyStuka(page);
  const wheel = page.getByTestId('attack-weapon-palette');
  const volley = page.getByTestId('shot-total');
  const target = page.getByTestId('target-list-toggle');
  const dialog = page.getByTestId('strafe-dialog');
  const unavailable = dialog
    .locator('summary')
    .filter({ hasText: 'Unavailable' });
  for (const size of [
    { width: 320, height: 480 },
    { width: 320, height: 568 },
    { width: 568, height: 320 },
    PHONE,
    DESKTOP,
  ]) {
    await page.setViewportSize(size);
    const capture = async (step: string) => {
      if (size !== DESKTOP) await expectClearBoard(page, 'Strafe ' + step);
      await page.screenshot({
        path: info.outputPath(
          `strafe-${step}-${size.width}x${size.height}.png`,
        ),
        animations: 'disabled',
      });
    };
    await expect(target).toHaveAccessibleName(/Awesome/);
    await showUnitActions(page);
    await page.getByRole('button', { name: 'Strafe', exact: true }).tap();
    await expect(dialog).toBeVisible();
    await expect(page.locator('[data-battle-panel="equipment"]')).toBeHidden();
    const minus = dialog.getByRole('button', { name: 'Decrease Medium Laser' });
    await minus.scrollIntoViewIfNeeded();
    await expect(minus).toBeInViewport({ ratio: 1 });
    await capture('count');
    await unavailable.tap();
    const weapons = dialog.locator('[data-strafe-refusals] label');
    await expect(weapons).toHaveCount(4);
    // The scroll area on the shortest phone fits a single 44px row.
    // Showing the checkbox alone can leave the entire refusal below the fold.
    for (const [index, weapon] of (await weapons.all()).entries()) {
      await weapon.evaluate((el) =>
        el.scrollIntoView({ block: 'start', behavior: 'instant' }),
      );
      await expect(weapon).toBeInViewport({ ratio: 1, timeout: 2500 });
      await expect(weapon.locator('small')).toBeInViewport({ ratio: 1 });
      if (index === 0 || index === 3)
        await capture(index === 0 ? 'refused' : 'aft');
    }
    for (const control of [wheel, volley]) {
      await expect(control).toBeAttached();
      await expect(control).toBeHidden();
    }
    await dialog.getByRole('button', { name: 'Cancel' }).tap();
    if (await page.locator('[data-battle-panel="equipment"]').isVisible())
      await closeBattlePanel(page);
    await expect(wheel).toBeVisible();
    await expect(volley).toBeVisible();
    await expect(target).toHaveAccessibleName(/Awesome/);
  }
});

test('a Stuka shows the friendly fire warning and odds before firing @game', async ({
  page,
}, info) => {
  await flyStuka(page);
  // Change just the local preview. Never submit a friendly attack.
  const friend =
    'Mobile Long Tom Artillery LT-MOB-25F (Ammunition Loader Carriage)';
  await page.evaluate((name) => {
    const { gameplay } = window.__ZUSTAND_STORES__!;
    const session = gameplay.getState().session!;
    const { units } = session.currentState;
    const { id } = session.units.find((unit) => unit.side === 'opponent')!;
    const own = session.units.find((unit) => unit.side === 'player')!;
    gameplay.setState({
      session: {
        ...session,
        units: session.units.map((unit) =>
          unit.id === id ? { ...unit, name, side: own.side } : unit,
        ),
        currentState: {
          ...session.currentState,
          units: { ...units, [id]: { ...units[id], side: own.side } },
        },
      },
    });
  }, friend);
  await page.getByRole('button', { name: 'Strafe', exact: true }).click();
  const dialog = page.getByTestId('strafe-dialog');
  const forecast = dialog.getByRole('status');
  const target = dialog.getByRole('button', { name: friend });
  await expect(target).toHaveText('Long Tom Loader');
  await expect(forecast).toContainText('Friendly fire');
  const ring = page.locator('[data-strafe-target-id]');
  await expect(ring).toHaveCount(1);
  await expect(ring.locator('circle')).toHaveAttribute(
    'stroke',
    'var(--tactical-danger)',
  );
  await expect(dialog.getByTestId('strafe-fire')).toHaveAttribute(
    'data-battle-action',
    'danger',
  );
  await expect(dialog.getByTestId('strafe-fire')).toHaveAttribute(
    'data-danger-confirm',
    'true',
  );
  const start = dialog.locator('[data-strafe-start]');
  await expect(start.getByRole('button', { name: friend })).toBeVisible();
  await expect(start.locator('[data-icon-name="warning"]')).toBeVisible();
  for (const size of [...SMALL_PHONES, PHONE, DESKTOP]) {
    await page.setViewportSize(size);
    await expect(ring).toBeInViewport({ ratio: 1 });
    await expect(start.getByLabel('First Hex')).toBeInViewport({ ratio: 1 });
    await expect(dialog.getByTestId('strafe-fire')).toBeEnabled();
    const overflow = await forecast.evaluate((el) =>
      Math.max(
        el.scrollHeight - el.clientHeight,
        el.scrollWidth - el.clientWidth,
      ),
    );
    expect(
      overflow,
      `Friendly odds at ${size.width}×${size.height}`,
    ).toBeLessThanOrEqual(1);
    await expect(forecast.getByText(/To hit \d+\+/)).toBeInViewport({
      ratio: 1,
    });
    await expect(target).toBeInViewport({ ratio: 1 });
    await expect(forecast.getByText('Friendly fire')).toBeInViewport({
      ratio: 1,
    });
    await expect(forecast.getByText('42%')).toBeInViewport({ ratio: 1 });
    await expect(dialog.getByTestId('strafe-fire')).toHaveAccessibleDescription(
      /5 weapons.*Heat 35.*Mobile Long Tom Artillery.*Loader Carriage\).*Friendly fire.*To hit 8\+.*42%/,
    );
    // The friendly target sits under this dialog on a short board unless
    // the automatic camera accounts for the open aircraft order.
    const model = page.getByTestId('tabletop-mech-base');
    await expect(model).toBeInViewport({ ratio: 1 });
    await expect(async () =>
      expectNoOverlap(
        [
          { label: 'Strafe', locator: dialog },
          { label: 'Friendly target', locator: model },
        ],
        'Friendly strafe at ' + size.width + '×' + size.height,
      ),
    ).toPass({ timeout: 2000 });
    if (size !== DESKTOP) await expectClearBoard(page, 'Friendly strafe');
    await page.screenshot({
      path: info.outputPath(`friendly-strafe-${size.width}x${size.height}.png`),
    });
  }
  await page.setViewportSize({ width: 320, height: 480 });
  // Expanding the catalog name must leave the warning and odds in view.
  await target.tap();
  await expect(target).toHaveText(friend);
  await expect(target).toHaveAttribute('aria-expanded', 'true');
  await expect(forecast.getByText('Friendly fire')).toBeInViewport({
    ratio: 1,
  });
  await expect(forecast.getByText('42%')).toBeInViewport({ ratio: 1 });
  await target.tap();
  await expect(target).toHaveText('Long Tom Loader');
  const camera = page.getByTestId('isometric-rotation-controls');
  await expect(camera).toBeHidden();
  await dialog.getByRole('button', { name: 'Cancel' }).tap();
  await expect(ring).toHaveCount(0);
  await expect(camera).toBeVisible();
});

test('a Stuka takes bombs aboard and drops them out of a dive @game', async ({
  page,
}, info) => {
  await startMovement(page, 'aerospace:stuka-stu-k5', 'Stuka STU-K5');
  await openOrders(page);
  const flight = page.getByRole('group', { name: 'Flight Orders' });
  await flight.getByRole('button', { name: /^Ordnance/ }).click();
  await flight.getByRole('button', { name: 'Increase HE Bombs' }).click();
  await flight.getByRole('button', { name: 'Increase Cluster Bombs' }).click();
  for (const type of ['Laser-Guided', 'Inferno', 'Thunder'])
    await flight
      .getByRole('button', { name: `Increase ${type} Bombs` })
      .click();
  const fly = flight.getByRole('button', { name: 'Fly', exact: true });
  const done = flight.getByRole('button', { name: 'Finish Loading' });
  await onBothScreens(page, info, 'bombs-loaded', async () => {
    await openOrders(page);
    if (!(await done.count()))
      await flight.getByRole('button', { name: /^Ordnance 5 \/ 20/ }).click();
    await expect(done).toBeInViewport({ ratio: 1 });
    await expect(
      flight.getByRole('heading', { name: 'Ordnance 5 / 20' }),
    ).toBeInViewport({ ratio: 1 });
    await expect(flight.getByText(/Safe thrust 4/)).toBeInViewport({
      ratio: 1,
    });
    if (page.viewportSize()?.width === PHONE.width)
      await expectClearBoard(page, 'Loaded aircraft');
  });
  await done.click();
  await expect(fly).toBeInViewport({ ratio: 1 });
  await flight.getByRole('button', { name: /^Ordnance 5 \/ 20/ }).click();
  await expect(
    flight.getByRole('spinbutton', { name: 'HE Bombs' }),
  ).toHaveValue('1');
  await done.click();
  await fly.click();
  await expect
    .poll(async () => (await playerUnit(page)).lockState)
    .not.toBe('pending');
  await holdUntilShooting(page);

  await page.setViewportSize(DESKTOP);
  await page.getByRole('button', { name: 'Drop Bombs', exact: true }).click();
  const dialog = page.getByTestId('bomb-dialog');
  await onBothScreens(page, info, 'bombs', async () => {
    const counts = dialog.getByRole('spinbutton');
    await expect(counts).toHaveCount(5);
    await expect(counts.first()).toBeInViewport({ ratio: 1 });
    expect(
      await counts.evaluateAll(
        (fields) =>
          new Set(fields.map((field) => field.getBoundingClientRect().x)).size,
      ),
    ).toBe(1);
    await expect(dialog.getByRole('status')).toContainText('1 of 5 bombs');
    await expect(dialog.getByText(/to hit \d+\+/)).toBeInViewport({ ratio: 1 });
    if (page.viewportSize()?.width === PHONE.width)
      await expectClearBoard(page, 'Drop bombs');
    await expect(dialog.getByTestId('bomb-drop')).toBeInViewport({ ratio: 1 });
  });
  await dialog.getByTestId('bomb-drop').click();
  await expect
    .poll(() =>
      page.evaluate(() =>
        window
          .__ZUSTAND_STORES__!.gameplay.getState()
          .interactiveSession!.getSession()
          .events.some(
            ({ type, payload }) =>
              type === 'hex_attack_declared' &&
              'targetKind' in payload &&
              payload.targetKind === 'dive-bomb',
          ),
      ),
    )
    .toBe(true);
});

test('a Stuka can fire the rocket pod it took aboard @game', async ({
  page,
}, info) => {
  await startMovement(page, 'aerospace:stuka-stu-k5', 'Stuka STU-K5');
  await openOrders(page);
  const flight = page.getByRole('group', { name: 'Flight Orders' });
  await flight.getByRole('button', { name: /^Ordnance/ }).click();
  await flight
    .getByRole('button', { name: 'Increase Rocket Launcher Pods' })
    .click();
  await flight.getByRole('button', { name: 'Finish Loading' }).click();
  await flight.getByRole('button', { name: 'Fly', exact: true }).click();
  await expect
    .poll(async () => (await playerUnit(page)).lockState)
    .not.toBe('pending');
  await holdUntilShooting(page);
  await onBothScreens(page, info, 'rocket-pod', async () => {
    await openWeapons(page);
    // The fixture picked the target through the store, leaving keyboard
    // focus on the round bar. Navigate from the wheel itself.
    await page
      .getByTestId('weapon-types')
      .locator('[data-wheel-part="weapon"]')
      .first()
      .press('End');
    const pod = page.getByRole('button', { name: /^Rocket Launcher 10 Pod/ });
    await expect(pod).toBeInViewport({ ratio: 1 });
    await expect(pod).toBeEnabled();
  });
});
