/**
 * Three people, everyone against everyone. The battle outlives the first
 * concession and ends with the last side standing: once with a computer each,
 * once with all three at the same one. And one person against three computers.
 */
import {
  expect,
  test,
  type Locator,
  type Page,
  type TestInfo,
} from '@playwright/test';

import { setMapRadius } from './helpers/createMatch';
import {
  connectLobby,
  deleteIdentities,
  markReady,
  openContextPage,
  pass,
  seedIdentity,
} from './helpers/gmTwoPlayerMatchFlow';
import { expectClearBoard } from './helpers/mobileBattle';
import {
  aimWheelIfTarget,
  battleAdvance,
  battlePhase,
  openBattleDetails,
} from './helpers/sharedBattle';

const PASSWORD = 'FreeForAllPassword123!';

/** One picture for a desktop and one for a phone. */
async function bothSizes(
  page: Page,
  info: TestInfo,
  name: string,
  of?: Locator,
): Promise<void> {
  for (const [width, height] of [
    [390, 844],
    [1440, 900],
  ]) {
    await page.setViewportSize({ width, height });
    // The viewport changes before the battle switches its controls.
    if (await page.locator('[data-battle-root]').isVisible()) {
      if (width === 390) await expectClearBoard(page, `Free-for-all ${name}`);
      else await expect(page.locator('[data-phone-battle]')).toHaveCount(0);
    }
    await of?.scrollIntoViewIfNeeded();
    await page.screenshot({
      path: info.outputPath(`${name}-${width}.png`),
    });
  }
}

async function concede(page: Page) {
  await openBattleDetails(page, 'Match Details');
  await page.getByTestId('concede-button').click();
  const confirm = page.getByTestId('concede-button-confirm');
  const label = await confirm.getAttribute('aria-label');
  await confirm.click();
  return label;
}

async function expectStillPlaying(page: Page) {
  await expect(page.getByTestId('match-result')).toHaveCount(0);
  await expect(battlePhase(page)).not.toContainText(
    /wins|You won|You lost|Draw/,
  );
}

test('three people fight until one side is left', async ({
  browser,
  request,
}, info) => {
  test.setTimeout(180_000);
  const ids: string[] = [];
  const people = await Promise.all(
    [0, 1, 2].map(() => openContextPage(browser)),
  );
  const [dana, bea, cal] = people;
  try {
    let room = '';
    // The newest identity is the active one, so each player connects before
    // the next is made. The lobby seats them in this order.
    for (const [page, name, slotId] of [
      [dana, 'Dana', 'alpha-1'],
      [bea, 'Bea', 'bravo-1'],
      [cal, 'Cal', 'charlie-1'],
    ] as const) {
      ids.push((await seedIdentity(request, name, PASSWORD)).id);
      if (!room) {
        const auth = await request.post('/api/multiplayer/auth/token', {
          data: { password: PASSWORD },
        });
        const { token } = (await auth.json()) as { token: string };
        const created = await request.post('/api/multiplayer/matches', {
          headers: { Authorization: `Bearer ${token}` },
          data: {
            displayName: 'Dana',
            layout: 'ffa-3',
            config: { mapRadius: 6, turnLimit: 5 },
            unitBootstrap: [
              ['dana-atlas', 'player', { q: 0, r: 5 }],
              ['bea-atlas', 'opponent', { q: -5, r: 0 }],
              ['cal-atlas', 'side-3', { q: 5, r: -5 }],
            ].map(([unitId, side, startHex]) => ({
              unitId,
              unitRef: 'atlas-as7-d',
              side,
              startHex,
              pilotRef: `${String(unitId)}-pilot`,
              gunnery: 4,
              piloting: 5,
            })),
          },
        });
        expect(created.status(), await created.text()).toBe(201);
        room = ((await created.json()) as { roomCode: string }).roomCode;
      }
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto(`/multiplayer/lobby/${room}`);
      await connectLobby(page, PASSWORD);
      await markReady(page, slotId);
    }
    await dana.getByRole('button', { name: /^launch match$/i }).click();
    await battleAdvance(dana).click({ timeout: 30_000 });

    // The roll fixes the order: one after the other, each moves only their own.
    const waiting = [...people];
    while (waiting.length > 0) {
      const up = async () =>
        Promise.all(
          waiting.map(async (page) => {
            const button = pass(page);
            return (await button.isVisible()) && (await button.isEnabled());
          }),
        );
      await expect
        .poll(async () => (await up()).filter(Boolean).length, {
          timeout: 20_000,
        })
        .toBe(1);
      const [page] = waiting.splice((await up()).indexOf(true), 1);
      await page.screenshot({
        path: info.outputPath(`turn-${waiting.length}.png`),
      });
      await pass(page).click();
    }

    // One leaves; two sides still stand. The last pass closes an open menu,
    // so it has to have reached this screen first.
    await expect(battleAdvance(bea)).toBeEnabled({ timeout: 20_000 });
    await concede(bea);
    await expect(cal.getByTestId('unit-token-bea-atlas')).toHaveCount(0, {
      timeout: 20_000,
    });
    await expectStillPlaying(dana);
    await dana.screenshot({ path: info.outputPath('two-left.png') });

    await concede(dana);
    for (const page of people) {
      const status = battlePhase(page);
      await expect(status.getByTestId('phase-name')).toHaveText(
        page === cal ? 'You won' : 'You lost',
        { timeout: 20_000 },
      );
      await expect(status).toHaveAttribute('title', 'Charlie wins');
      if (page !== cal)
        await expect(page.getByTestId('match-result')).toContainText(
          'Charlie wins',
        );
    }
    await cal.screenshot({ path: info.outputPath('winner.png') });
    await bea.screenshot({ path: info.outputPath('first-out.png') });
    // The winner gets just the reason. The other seats also see who won.
    for (const [player, seat] of [
      [bea, 'loser'],
      [cal, 'winner'],
    ] as const) {
      await player.setViewportSize({ width: 320, height: 568 });
      const status = battlePhase(player);
      await status.click();
      await expect(status).toHaveAttribute('aria-expanded', 'true');
      const reason = player.getByTestId('match-result').locator('p');
      await expect(reason).toHaveText(
        player === cal
          ? 'Last side standing'
          : 'Charlie wins · Last side standing',
      );
      for (const [width, height] of [
        [320, 568],
        [390, 844],
      ]) {
        await player.setViewportSize({ width, height });
        await expectClearBoard(player, 'Finished three-side roster');
        await player.screenshot({
          path: info.outputPath(`result-${seat}-${width}.png`),
        });
        const frame = (await status.boundingBox())!;
        const title = (await status.getByTestId('phase-name').boundingBox())!;
        const lines = await reason.evaluate((row) => {
          const text = document.createRange();
          text.selectNodeContents(row.lastChild!);
          return Array.from(text.getClientRects(), (r) => r.y + r.height / 2);
        });
        // Check ink by line centres: the font's ascenders and descenders
        // extend outside its 12px line boxes even when the ink does not.
        const first = title.y + title.height / 2;
        expect
          .soft(title.y - frame.y, 'Inset above the round')
          .toBeGreaterThanOrEqual(4);
        expect
          .soft(lines[0] - first, 'Separate title and reason')
          .toBeGreaterThanOrEqual(12);
        expect
          .soft(
            frame.y + frame.height - lines.at(-1)!,
            'Inset below the reason',
          )
          .toBeGreaterThanOrEqual(9);
      }
    }
  } finally {
    await Promise.all(people.map((page) => page.context().close()));
    await deleteIdentities(request, ids);
  }
});

test('three friends at one computer fight until one side is left', async ({
  browser,
  request,
}, info) => {
  test.setTimeout(180_000);
  let page = await openContextPage(browser);
  const ids: string[] = [];
  const turn = page.getByTestId('shared-turn');
  const cover = page.getByTestId('pass-screen');
  await page.addInitScript(() =>
    localStorage.setItem('mekstation-timings', 'on'),
  );
  const picture = (name: string, of?: Locator) =>
    bothSizes(page, info, name, of);
  /** Gives each side its turn in the order the roll fixed. */
  const everySide = async (act: (side: string) => Promise<void>) => {
    const seen: string[] = [];
    while (seen.length < 3) {
      await expect
        .poll(() => turn.textContent(), { timeout: 20_000 })
        .not.toBe(seen.length ? `${seen.at(-1)}'s Turn` : null);
      const side = (await turn.textContent())!.replace("'s Turn", '');
      await act(side);
      seen.push(side);
    }
    expect([...seen].sort()).toEqual(['Alpha', 'Bravo', 'Charlie']);
  };
  try {
    ids.push((await seedIdentity(request, 'Dana', PASSWORD)).id);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/multiplayer');
    await page.getByLabel('Vault Password').fill(PASSWORD);
    await page.getByLabel('Display name').fill('Dana');
    await page.getByLabel('Team Size').selectOption('ffa-3');
    await setMapRadius(page, 4);
    await page.getByRole('button', { name: 'Choose Units' }).click();
    for (const seat of ['Bravo 1', 'Charlie 1'])
      await page
        .getByLabel(`${seat} Player`)
        .selectOption({ label: 'At This Computer' });
    await picture('choose-units');
    await page.getByRole('button', { name: 'Create Match' }).click();

    // Nobody is to be waited for, so the battle opens without a lobby.
    await battleAdvance(page).click({ timeout: 60_000 });
    await everySide(async (side) => {
      await expect(cover).toHaveCount(0);
      if (side === 'Charlie') await picture('turn');
      await pass(page).click();
    });
    await battleAdvance(page).click();

    // Shots are given in secret: the screen is covered between two sides.
    const checkHandoff = async () => {
      const history = await page.evaluate(() => ({
        records:
          window.mekstationTimings?.records().map((record) => record.action) ??
          [],
        measures: performance
          .getEntriesByType('measure')
          .flatMap((entry) => [
            entry.name,
            (entry as PerformanceMeasure).detail?.action,
          ]),
      }));
      for (const entries of [history.records, history.measures]) {
        // Both channels were on before the friends began sharing the board.
        expect(entries).toContain('Open Page');
        expect(entries).not.toContainEqual(
          expect.stringMatching(
            /^(Fire|Hold Fire|Pass Activation|Choose Unit|Choose Weapon|Lock Facing)$/,
          ),
        );
      }
    };
    let shots = 0;
    await everySide(async (side) => {
      await expect(cover).toContainText(`Pass to ${side}`);
      await checkHandoff();
      if (side === 'Bravo') await picture('pass');
      await page.getByRole('button', { name: `Continue as ${side}` }).click();
      const aim = await aimWheelIfTarget(page);
      if (aim) shots += 1;
      await (aim ? aim.fire : pass(page)).click();
    });
    expect(shots).toBeGreaterThan(0);
    await expect(battleAdvance(page)).toBeEnabled({ timeout: 20_000 });
    await expect(cover).toHaveCount(0);
    await picture('shots-given');
    await checkHandoff();
    // Keep all three sides alive for the two concessions. Resolving fire
    // here can kill a pilot and leave just two sides before the first vote.
    const phaseBeforeReturn = (await battlePhase(page).textContent())!;

    // The browser is closed. The battle waits, and Running Matches in a new
    // one leads back to it.
    await page.context().close();
    page = await openContextPage(browser);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/multiplayer');
    await page.getByLabel('Vault Password').fill(PASSWORD);
    await page.getByRole('button', { name: 'Sign In' }).click();
    const back = page.getByRole('link', { name: /^Return to Dana vs Dana/ });
    await expect(back).toBeVisible();
    await picture('return', back);
    await back.click();
    await expect(battlePhase(page)).toHaveText(phaseBeforeReturn, {
      timeout: 30_000,
    });

    // Two concede, each for the side whose board it is.
    const first = await concede(page);
    await expect(page.locator('[data-testid^="unit-token-"]')).toHaveCount(2, {
      timeout: 20_000,
    });
    await expectStillPlaying(page);
    const second = await concede(page);
    const standing = ['Alpha', 'Bravo', 'Charlie'].filter(
      (side) => ![first, second].includes(`Concede for ${side}`),
    );
    expect(standing).toHaveLength(1);
    await expect(battlePhase(page).getByTestId('phase-name')).toHaveText(
      `${standing[0]} wins`,
      { timeout: 20_000 },
    );
    await expect(
      battlePhase(page).locator('[data-icon-name="trophy"]'),
    ).toHaveCount(0);
    await picture('winner');
  } finally {
    await page.context().close();
    await deleteIdentities(request, ids);
  }
});

test('one person fights three computers without waiting for anybody', async ({
  browser,
  request,
}, info) => {
  test.setTimeout(180_000);
  const page = await openContextPage(browser);
  const ids: string[] = [];
  const picture = (name: string) => bothSizes(page, info, name);
  try {
    ids.push((await seedIdentity(request, 'Dana', PASSWORD)).id);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/gameplay/encounters');
    await expect(page.getByTestId('create-encounter-btn')).toBeVisible();
    await picture('encounters');
    await page.getByRole('link', { name: 'New Free-for-All' }).click();
    await page.getByLabel('Vault Password').fill(PASSWORD);
    await expect(page.getByLabel('Team Size')).toHaveValue('ffa-4');
    await setMapRadius(page, 4);
    await picture('create');
    await page.getByRole('button', { name: 'Choose Units' }).click();
    for (const seat of ['Bravo 1', 'Charlie 1', 'Delta 1'])
      await expect(page.getByLabel(`${seat} Player`)).toHaveValue('computer');
    await expect(page.getByText('Loading…')).toHaveCount(0);
    await picture('choose-units');
    await page.getByRole('button', { name: 'Create Match' }).click();

    // Straight into the battle: no lobby, nobody to invite or to be ready.
    await battleAdvance(page).click({ timeout: 60_000 });
    await expect(battlePhase(page)).toContainText('Movement');
    // The computers move around the person's own turn, without a press.
    await pass(page).click({ timeout: 20_000 });
    await expect(battleAdvance(page)).toBeEnabled({ timeout: 20_000 });
    await picture('moved');

    // Out of the battle, the person has nothing more to press.
    await concede(page);
    const outcome = battlePhase(page).getByTestId('phase-name');
    await expect(outcome).toHaveText(/^(You lost|Draw)$/, {
      timeout: 60_000,
    });
    if ((await outcome.textContent()) === 'You lost') {
      const winner = await battlePhase(page).getAttribute('title');
      expect(winner).toMatch(/^(Bravo|Charlie|Delta) wins$/);
      await expect(page.getByTestId('match-result')).toContainText(winner!);
    }
    await picture('over');
  } finally {
    await page.context().close();
    await deleteIdentities(request, ids);
  }
});
