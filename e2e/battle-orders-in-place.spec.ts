/**
 * Orders that keep a unit in its hex, and what the battle says about them: a
 * hull-down unit turns without getting up, a posture that clashes with the
 * route says why, and artillery names its range in map sheets.
 *
 * @spec docs/features/playing-a-battle.md#the-battle-screen
 */
import { expect, test, type Locator, type Page } from '@playwright/test';

import { makeAdvanceFixturePhase } from './helpers/advanceFixturePhase';
import {
  deleteIdentities,
  launchOneVersusOne,
  tapErrorFrames,
} from './helpers/gmTwoPlayerMatchFlow';
import { completePhase, passActivations } from './helpers/gmTwoPlayerTurns';
import {
  beginPlayerMovement,
  holdAllForShooting,
  startInteractiveQuickSkirmish,
} from './helpers/interactiveQuickSkirmish';
import { expectMovePrice } from './helpers/sharedBattle';

const WIDE = { width: 1440, height: 900 };
test.use({ viewport: WIDE });

const posture = (page: Page, action: string) =>
  page.getByTestId(`posture-action-${action}`);

async function walkAndLockIn(page: Page): Promise<void> {
  await page.getByTestId('budget-option-walk').click();
  await page.getByTestId('movement-lock-in-btn').click();
}

const stepForward = (page: Page) =>
  page.getByRole('button', { name: 'Step forward', exact: true }).click();

/** In the tooltip and the accessible name, never as words on the button. */
async function expectReason(order: Locator, why: RegExp): Promise<void> {
  await expect(order).toHaveAttribute('title', why);
  await expect(order).toHaveAccessibleName(why);
  await expect(order).toHaveText('');
}

/** The unit whose turn it is, as the battle holds it. */
const mover = (page: Page) =>
  page.evaluate(() => {
    const host =
      window.__ZUSTAND_STORES__!.gameplay.getState().interactiveSession!;
    const { position, facing, hullDown, prone } =
      host.getState().units[host.getActiveUnitId()!];
    return { id: host.getActiveUnitId()!, position, facing, hullDown, prone };
  });

const unitState = (page: Page, id: string) =>
  page.evaluate((unitId) => {
    const { position, facing, hullDown, prone } = window
      .__ZUSTAND_STORES__!.gameplay.getState()
      .interactiveSession!.getState().units[unitId];
    return { position, facing, hullDown, prone };
  }, id);

test('a hull-down unit turns in its hex and stays down, and an order that clashes with a route says why @game', async ({
  page,
}, info) => {
  await startInteractiveQuickSkirmish(page, undefined, 987);
  await beginPlayerMovement(page);
  const down: string[] = [];
  for (const action of ['HULL_DOWN', 'GO_PRONE']) {
    down.push((await mover(page)).id);
    await posture(page, action).click();
    await walkAndLockIn(page);
  }
  const [hullDown, prone] = down;
  await expect
    .poll(async () => (await unitState(page, hullDown)).hullDown)
    .toBe(true);
  await expect
    .poll(async () => (await unitState(page, prone)).prone)
    .toBe(true);

  await page.evaluate(makeAdvanceFixturePhase(), 'pass-only' as const);
  await expect
    .poll(async () => {
      const { phase, turn } = await page.evaluate(() => {
        const host =
          window.__ZUSTAND_STORES__!.gameplay.getState().interactiveSession!;
        return host.getState();
      });
      if (turn === 2 && phase === 'movement') return true;
      await page.evaluate(makeAdvanceFixturePhase(), undefined);
      return false;
    })
    .toBe(true);

  await test.step('the turn in place', async () => {
    const before = await mover(page);
    expect(before).toMatchObject({ id: hullDown, hullDown: true });
    // Going prone from here is an order for this hex alone.
    await stepForward(page);
    const order = posture(page, 'GO_PRONE');
    await expect(order.getByTestId('order-refused')).toHaveCount(0);
    await order.click();
    await expectReason(
      order,
      /A hull-down unit goes prone in its own hex\. Remove the route or the order\./,
    );
    await expect(order.getByTestId('order-refused')).toBeVisible();
    await expect(page.getByTestId('movement-lock-in-btn')).toBeDisabled();
    await page.screenshot({ path: info.outputPath('refused-order.png') });
    // The same press that ordered it takes it back.
    await order.click();
    await expect(order.getByTestId('order-refused')).toHaveCount(0);
    await page.getByTestId('undo-step').click();

    await page.getByRole('button', { name: 'Turn right', exact: true }).click();
    await page.getByTestId('budget-option-walk').click();
    await expectMovePrice(page, 'Walk', 1, 3);
    await page.screenshot({ path: info.outputPath('hull-down-turn.png') });
    await page.getByTestId('movement-lock-in-btn').click();
    await expect
      .poll(() => unitState(page, hullDown))
      .toEqual({
        position: before.position,
        facing: (before.facing + 1) % 6,
        hullDown: true,
        prone: before.prone,
      });
  });

  await test.step('the careful stand', async () => {
    expect(await mover(page)).toMatchObject({ id: prone, prone: true });
    const order = posture(page, 'CAREFUL_STAND');
    // It takes the whole move: with it drafted there is no hex to step to, and
    // with a hex drafted there is not enough left for it.
    await order.click();
    await page.getByTestId('budget-option-walk').click();
    const forward = page.getByTestId('step-forward');
    await expect(forward).toBeDisabled();
    await expect(forward).toHaveAttribute('title', /no room or movement left/);
    await order.click();
    await stepForward(page);
    await expect(order).toBeDisabled();
    await expectReason(order, /Needs 4 MP; only \d MP remains?/);
    await page.screenshot({ path: info.outputPath('careful-stand.png') });
  });
});

test('artillery shows its range in map sheets in the weapon list and the shot details @game', async ({
  page,
}, info) => {
  await startInteractiveQuickSkirmish(page, [/Atlas AS7-D/i], 987, () =>
    page.evaluate(() => {
      const { setState } = window.__ZUSTAND_STORES__!.quickGame;
      setState(({ game }) => ({
        game: game && {
          ...game,
          playerForce: {
            ...game.playerForce,
            units: game.playerForce.units.map((unit) => ({
              ...unit,
              sourceUnitId: 'thunder-hawk-tdk-7kma',
              name: 'Thunder Hawk TDK-7KMA',
              chassis: 'Thunder Hawk',
              variant: 'TDK-7KMA',
              tonnage: 100,
            })),
          },
        },
      }));
    }),
  );
  await holdAllForShooting(page);
  await page.getByTestId('lock-facing').click();
  await page.getByTestId('target-list-toggle').click();
  await page
    .getByTestId('compact-targets')
    .locator('[data-target-unit]')
    .first()
    .click();
  await page
    .getByTestId('attack-weapon-palette')
    .getByTestId('weapon-pick-arrow-iv-launcher')
    .click();
  await page.getByTestId('shot-details').click();
  const details = page.getByTestId('compact-shot-modifiers');
  await expect(details).toContainText('Range 8 map sheets');
  await expect(details).not.toContainText('S/M/L');
  await page.screenshot({ path: info.outputPath('artillery-details.png') });

  await page
    .getByRole('button', { name: /^Inspect Thunder Hawk/ })
    .first()
    .click();
  await page.getByRole('tab', { name: 'Weapons' }).click();
  const range = page
    .getByTestId('weapons-section')
    .getByRole('row', { name: /Arrow IV/i })
    .getByTestId(/^weapon-range-/);
  await expect(range).toHaveText('8 map sheets');
  await page.screenshot({ path: info.outputPath('artillery-list.png') });
});

test('a hosted hull-down unit turns in its hex and stays down @game', async ({
  browser,
  request,
}, info) => {
  test.setTimeout(180_000);
  const open = async () =>
    (await browser.newContext({ viewport: WIDE })).newPage();
  const host = await open();
  const guest = await open();
  const tap = tapErrorFrames(host);
  await tap.install();
  let ids: readonly string[] = [];
  const nextTurn = async () => {
    await passActivations(guest, host);
    for (const phase of [
      'Movement',
      'Shooting',
      'Melee',
      'Heat',
      'End of Round',
      'Initiative',
    ]) {
      await expect(host.getByTestId('phase-name')).toHaveText(phase);
      await completePhase(host, guest);
    }
    await expect(host.getByTestId('phase-name')).toHaveText('Movement');
  };
  /** Leaving the hex costs the way up only while the unit is still down. */
  const mustGetUp = host
    .locator('[data-hull-down-exit-required="true"]')
    .first();
  try {
    ({ identityIds: ids } = await launchOneVersusOne({
      request,
      hostPage: host,
      guestPage: guest,
      hostName: 'Dana',
      guestName: 'Cal',
      hostPassword: 'HostPassword123!',
      guestPassword: 'GuestPassword123!',
    }));
    await expect(mustGetUp).toHaveCount(0);
    await posture(host, 'HULL_DOWN').click();
    await walkAndLockIn(host);
    await nextTurn();
    await expect(mustGetUp).toBeAttached();

    await host.getByRole('button', { name: 'Turn right', exact: true }).click();
    await host.getByTestId('budget-option-walk').click();
    await expectMovePrice(host, 'Walk', 1, 3);
    await host.screenshot({ path: info.outputPath('hosted-turn.png') });
    await host.getByTestId('movement-lock-in-btn').click();
    await expect
      .poll(() => tap.sent.some((frame) => /"stayProne":true/.test(frame)))
      .toBe(true);
    await nextTurn();
    await expect(mustGetUp).toBeAttached();
    expect(tap.frames).toEqual([]);
  } finally {
    await Promise.all([host.context().close(), guest.context().close()]);
    await deleteIdentities(request, ids);
  }
});
