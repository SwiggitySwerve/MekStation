/**
 * The orders and weapons a unit's own gear gives it, on a phone and a desktop:
 * hand weapons, the supercharger, TAG, the anti-missile system, PPC capacitors,
 * the Blue Shield, ECM, shutting down, dodging and turning a turret. Also the
 * walk backwards, which stands among the posture orders.
 */
import { expect, test, type Page, type TestInfo } from '@playwright/test';

import { makeAdvanceFixturePhase } from './helpers/advanceFixturePhase';
import {
  beginPlayerMovement,
  preparePhysicalLayout,
  startInteractiveQuickSkirmish,
} from './helpers/interactiveQuickSkirmish';
import { openOrders } from './helpers/sharedBattle';

test.use({ hasTouch: true });
test.setTimeout(150_000);
test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
});

const PHONE = { width: 390, height: 844 };
const DESKTOP = { width: 1440, height: 900 };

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

async function openWeaponWheel(page: Page) {
  const grip = page.getByTestId('weapon-wheel-grip');
  if ((await grip.getAttribute('aria-expanded')) !== 'true') await grip.click();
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
    await check();
    await page.screenshot({
      path: info.outputPath(`${name}-${size.width}.png`),
      animations: 'disabled',
    });
  }
}

/** The orders for a unit's own gear stand on the board above its name. */
const gearOrders = (page: Page) =>
  page
    .getByTestId('compact-unit-controls')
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
    await expect(order).toBeInViewport({ ratio: 1 });
    await expect(order).toBeEnabled();
  });
  await order.click();
  await page.getByRole('button', { name: confirm, exact: true }).click();
}

/** Open one of the tools behind "More movement options". */
async function openMovementTool(page: Page, name: 'Posture' | 'Unit Actions') {
  const panel = await openOrders(page);
  const more = panel.getByRole('button', { name: 'More movement options' });
  if (await more.isVisible()) await more.click();
  const tool = panel.getByRole('button', { name, exact: true });
  if ((await tool.getAttribute('aria-expanded')) !== 'true') await tool.click();
  return panel;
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
  const hatchet = page
    .locator('[data-testid^="physical-attack-declare-hatchet-"]')
    .first();
  await onBothScreens(page, info, 'hatchet', async () => {
    const panel = await openOrders(page);
    const target = panel.getByRole('radio', { name: /Awesome/ });
    if (await target.isVisible()) await target.click();
    await hatchet.scrollIntoViewIfNeeded();
    await expect(hatchet).toBeInViewport({ ratio: 1 });
    await expect(hatchet).toBeEnabled();
  });

  await page
    .getByTestId('physical-attack-preview-toggle-punch-bothArms')

    .first()
    .click();
  const preview = page.getByTestId('physical-attack-preview');
  await onBothScreens(page, info, 'both-arms', async () => {
    await openOrders(page);
    await expect(preview.getByTestId('physical-forecast-tn')).toHaveCount(2);
    await preview
      .getByTestId('physical-forecast-confirm-button')
      .scrollIntoViewIfNeeded();
  });
  await preview.getByTestId('physical-forecast-back-button').click();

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

test('a Raven can fire its TAG @game', async ({ page }, info) => {
  await startMovement(page, 'raven-rvn-3l', 'Raven RVN-3L');
  await holdUntilShooting(page);
  await onBothScreens(page, info, 'tag', async () => {
    await openWeaponWheel(page);
    await page.keyboard.press('End');
    const tag = page.getByRole('button', { name: /^TAG\b/ });
    await expect(tag).toBeInViewport();
    await expect(tag).toBeEnabled();
    // The gear orders, the target list and the map key share one corner.
    const orders = (await gearOrders(page).first().boundingBox())!;
    const targets = page.getByTestId('compact-targets').getByRole('button');
    const target = (await targets.last().boundingBox())!;
    expect(target.y + target.height).toBeLessThanOrEqual(orders.y);
    const key = (await page.getByTestId('map-paint-key').boundingBox())!;
    expect(key.y + key.height).toBeLessThanOrEqual(orders.y);
  });
});

test('the words for a weapon without targets leave the map key free @game', async ({
  page,
}, info) => {
  await startMovement(page, 'atlas-as7-d', 'Atlas AS7-D');
  await holdUntilShooting(page);
  await openWeaponWheel(page);
  await page.getByRole('button', { name: /^AC\/20/ }).click();
  await onBothScreens(page, info, 'no-targets', async () => {
    const words = page.getByText('No targets for AC/20');
    const box = (await words.boundingBox())!;
    const key = (await page.getByTestId('map-paint-key').boundingBox())!;
    // The key stands beside the words, or above them over a unit's own orders.
    const beside = box.x + box.width <= key.x;
    const above = key.y + key.height <= box.y;
    expect(beside || above, 'The words cover the map key').toBe(true);
  });
});

test('a Colossus charges a PPC capacitor @game', async ({ page }, info) => {
  await startMovement(page, 'colossus-cls-5s', 'Colossus CLS-5S');
  await giveOrder(page, info, 'Charge PPC Capacitor (Left Arm)');
});

test('a Black Knight raises its shield @game', async ({ page }, info) => {
  await startMovement(page, 'black-knight-blk-nt-2y', 'Black Knight BLK-NT-2Y');
  await giveOrder(page, info, 'Raise Shield (Right Arm)');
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
    await openWeaponWheel(page);
    await expect(
      page.getByRole('button', {
        name: /Anti-Missile System.*Fires automatically/i,
      }),
    ).toBeDisabled();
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
    await openOrders(page);
    if (!(await supercharger.isVisible())) {
      await page
        .getByRole('button', { name: 'More movement options', exact: true })
        .click();
      await page
        .getByRole('button', { name: 'Unit Actions', exact: true })
        .click();
    }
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
  await openWeaponWheel(page);
  await page
    .getByRole('button', { name: /^Large Laser/ })
    .first()
    .click();
  // The fixture skips the step that lets a tap on the board choose a target.
  await page.evaluate(() => {
    const gameplay = window.__ZUSTAND_STORES__!.gameplay.getState();
    gameplay.focusAttackTarget(
      gameplay.session!.units.find((unit) => unit.side === 'opponent')!.id,
    );
  });
  const mode = page.getByRole('button', { name: /^Large Laser fire mode/ });
  await expect(mode).toHaveText('Direct');
  await mode.click();
  const key = (await page.getByTestId('map-paint-key').boundingBox())!;
  const modifiers = page.getByTestId('compact-shot-modifiers');
  const column = (await modifiers.boundingBox())!;
  expect(column.x + column.width).toBeLessThanOrEqual(key.x);
  await onBothScreens(page, info, 'pulse', async () => {
    await expect(mode).toHaveText('Pulse');
    await expect(mode).toBeInViewport({ ratio: 1 });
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
  const key = (await page.getByTestId('map-paint-key').boundingBox())!;
  const chips = page.getByTestId('focused-movement-effects');
  expect(key.y + key.height).toBeLessThanOrEqual(
    (await chips.boundingBox())!.y,
  );
  const blade = page
    .locator('[data-testid^="physical-attack-declare-vibroblade-"]')
    .first();
  await onBothScreens(page, info, 'vibroblade', async () => {
    const panel = await openOrders(page);
    const target = panel.getByRole('radio', { name: /Awesome/ });
    if (await target.isVisible()) await target.click();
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
    '[data-testid^="physical-attack-declare-backhoe-"], [data-testid^="physical-attack-declare-dual-saw-"]',
  );
  await onBothScreens(page, info, 'tools', async () => {
    const panel = await openOrders(page);
    const target = panel.getByRole('radio', { name: /Awesome/ });
    if (await target.isVisible()) await target.click();
    await expect(tools).toHaveCount(2);
    await tools.last().scrollIntoViewIfNeeded();
    await expect(tools.last()).toBeInViewport({ ratio: 1 });
  });
});

test('an Atlas walks backwards and keeps facing the enemy @game', async ({
  page,
}, info) => {
  await startMovement(page, 'atlas-as7-d', 'Atlas AS7-D');
  const before = await playerUnit(page);
  const toggle = page.getByTestId('walk-backwards');
  await onBothScreens(page, info, 'walk-backwards', async () => {
    await openMovementTool(page, 'Posture');
    await expect(toggle).toBeInViewport({ ratio: 1 });
  });
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');

  // A hex a backward walk reaches without a turn costs its distance in MP.
  await page.setViewportSize(DESKTOP);
  const point = await page.waitForFunction(() => {
    const cells = document.querySelectorAll(
      '[data-reachable="true"][data-mp-cost="2"]',
    );
    for (const cell of cells) {
      const { left, top, width, height } = cell.getBoundingClientRect();
      const at = { x: left + width / 2, y: top + height / 2 };
      if (cell.contains(document.elementFromPoint(at.x, at.y))) return at;
    }
    return null;
  });
  const { x, y } = (await point.jsonValue())!;
  await page.mouse.click(x, y);
  await page.getByRole('button', { name: 'Back to movement' }).click();
  await onBothScreens(page, info, 'backward-route', async () => {
    await expect(page.getByTestId('budget-option-walk')).toBeInViewport();
    await expect(page.getByTestId('budget-option-run')).toHaveCount(0);
  });
  await page.getByTestId('budget-option-walk').click();
  await page.getByTestId('movement-lock-in-btn').click();
  await expect
    .poll(async () => (await playerUnit(page)).movedBackwardThisTurn)
    .toBe(true);
  expect((await playerUnit(page)).position).not.toEqual(before.position);
});

test('an Atlas dumps an ammunition bin from its unit actions @game', async ({
  page,
}, info) => {
  await startMovement(page, 'atlas-as7-d', 'Atlas AS7-D');
  // Five bins: their orders stand in the panel, not on the board.
  await expect(gearOrders(page).filter({ hasText: 'Dump' })).toHaveCount(0);
  const label = 'Dump Ammunition (SRM 6, Left Torso, 15 rounds)';
  const dump = page.getByRole('button', { name: label, exact: true });
  const question = page.getByRole('group', { name: `${label}?` });
  const confirm = question.getByRole('button', { name: `Confirm ${label}` });
  await onBothScreens(page, info, 'dump', async () => {
    await openMovementTool(page, 'Unit Actions');
    await dump.scrollIntoViewIfNeeded();
    await expect(dump).toBeInViewport({ ratio: 1 });
  });
  await onBothScreens(page, info, 'dump-confirm', async () => {
    if (await question.isVisible())
      await question.getByRole('button', { name: 'Cancel' }).click();
    await dump.click();
    await expect(confirm).toBeInViewport({ ratio: 1 });
  });
  await confirm.click();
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
  await onBothScreens(page, info, 'flight', async () => {
    await openOrders(page);
    await expect(flight).toBeVisible();
    await fly.scrollIntoViewIfNeeded();
    await expect(fly).toBeInViewport({ ratio: 1 });
    await expect(fly).toBeEnabled();
    // The ground movement panel stays away.
    await expect(page.getByText(/Commit Move/)).toHaveCount(0);
    await expect(
      page.getByRole('button', { name: 'Pass Activation', exact: true }),
    ).toHaveCount(0);
  });
  await flight.getByRole('button', { name: 'Turn Left' }).click();
  await flight.getByRole('button', { name: 'Increase Altitude' }).click();
  await onBothScreens(page, info, 'flight-turned', async () => {
    await openOrders(page);
    await expect(
      flight.getByRole('list', { name: 'Ordered Turns' }),
    ).toBeVisible();
    await expect(fly).toBeEnabled();
  });
  const before = await playerUnit(page);
  await fly.click();
  await expect
    .poll(async () => (await playerUnit(page)).position)
    .not.toEqual(before.position);
  await onBothScreens(page, info, 'flown', async () => {});
});

test('a Stuka strafes the enemy under its path @game', async ({
  page,
}, info) => {
  await startMovement(page, 'aerospace:stuka-stu-k5', 'Stuka STU-K5');
  await openOrders(page);
  const flight = page.getByRole('group', { name: 'Flight Orders' });
  const lower = flight.getByRole('button', { name: 'Decrease Altitude' });
  for (const altitude of [4, 3]) {
    await lower.click();
    await expect(flight.getByTestId('flight-summary')).toContainText(
      `altitude ${altitude}`,
    );
  }
  await flight.getByRole('button', { name: 'Fly', exact: true }).click();
  await expect
    .poll(async () => (await playerUnit(page)).lockState)
    .not.toBe('pending');
  await holdUntilShooting(page);

  await page.setViewportSize(DESKTOP);
  await page.getByRole('button', { name: 'Strafe', exact: true }).click();
  const dialog = page.getByTestId('strafe-dialog');
  await onBothScreens(page, info, 'strafe', async () => {
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText(/To hit \d+\+/)).toBeVisible();
    await expect(dialog.getByTestId('strafe-fire')).toBeInViewport({
      ratio: 1,
    });
  });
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

test('a Stuka takes bombs aboard and drops them out of a dive @game', async ({
  page,
}, info) => {
  await startMovement(page, 'aerospace:stuka-stu-k5', 'Stuka STU-K5');
  await openOrders(page);
  const flight = page.getByRole('group', { name: 'Flight Orders' });
  await flight.getByRole('button', { name: 'Increase HE Bombs' }).click();
  await flight.getByRole('button', { name: 'Increase Cluster Bombs' }).click();
  for (const type of ['Laser-Guided', 'Inferno', 'Thunder'])
    await flight
      .getByRole('button', { name: `Increase ${type} Bombs` })
      .click();
  const fly = flight.getByRole('button', { name: 'Fly', exact: true });
  await onBothScreens(page, info, 'bombs-loaded', async () => {
    await openOrders(page);
    await fly.scrollIntoViewIfNeeded();
    await expect(fly).toBeInViewport({ ratio: 1 });
    await expect(flight.getByText(/5 of \d+ bomb points used/)).toBeVisible();
  });
  await fly.click();
  await expect
    .poll(async () => (await playerUnit(page)).lockState)
    .not.toBe('pending');
  await holdUntilShooting(page);

  await page.setViewportSize(DESKTOP);
  await page.getByRole('button', { name: 'Drop Bombs', exact: true }).click();
  const dialog = page.getByTestId('bomb-dialog');
  await onBothScreens(page, info, 'bombs', async () => {
    await expect(dialog.getByText(/to hit \d+\+/)).toBeVisible();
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
  await flight
    .getByRole('button', { name: 'Increase Rocket Launcher Pods' })
    .click();
  await flight.getByRole('button', { name: 'Fly', exact: true }).click();
  await expect
    .poll(async () => (await playerUnit(page)).lockState)
    .not.toBe('pending');
  await holdUntilShooting(page);
  await onBothScreens(page, info, 'rocket-pod', async () => {
    await openWeaponWheel(page);
    await page.keyboard.press('End');
    const pod = page.getByRole('button', { name: /^Rocket Launcher 10 Pod/ });
    await expect(pod).toBeInViewport();
    await expect(pod).toBeEnabled();
  });
});
