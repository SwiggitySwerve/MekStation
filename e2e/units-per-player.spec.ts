/**
 * Two players bring two units each on one side, against a smaller side of the
 * computer. The form refuses sides that hold too few units, the lobby says how
 * many units are still missing, and in the battle everybody orders only the
 * units they brought, also after a reload.
 *
 * @tags @game @multiplayer
 */
import {
  expect,
  test,
  type Browser,
  type Locator,
  type Page,
  type TestInfo,
} from '@playwright/test';

import { chooseUnit } from './helpers/createMatch';
import {
  deleteIdentities,
  goFirst,
  openContextPage,
  pass,
  seedIdentity,
} from './helpers/gmTwoPlayerMatchFlow';
import { battleAdvance } from './helpers/sharedBattle';

const PASSWORD = 'UnitsPerPlayer123!';

/** The same moment on a phone and on a desk; it stays at desktop size. */
async function pictures(
  info: TestInfo,
  page: Page,
  name: string,
  part?: Locator,
): Promise<void> {
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    await part?.scrollIntoViewIfNeeded();
    await page.screenshot({
      animations: 'disabled',
      path: info.outputPath(`${name}-${width}.png`),
    });
  }
}

const row = (page: Page, slotId: string) =>
  page.locator(`[data-slot-id="${slotId}"]`);

const step = (page: Page) => page.locator('#lobby-next-step');

async function openDesk(browser: Browser): Promise<Page> {
  const page = await openContextPage(browser);
  await page.setViewportSize({ width: 1440, height: 900 });
  return page;
}

test('two players command two units each against a smaller side', async ({
  browser,
  request,
}, info) => {
  test.setTimeout(240_000);
  const ids: string[] = [];
  const dana = await openDesk(browser);
  const bea = await openDesk(browser);
  try {
    ids.push((await seedIdentity(request, 'Dana', PASSWORD)).id);
    await dana.goto('/multiplayer');
    await dana.getByLabel('Vault Password').fill(PASSWORD);
    await dana.getByLabel('Display name').fill('Dana');
    await dana.getByLabel('Units per Player').selectOption('2');
    await dana.getByLabel('Team Size').selectOption('3v1');
    const next = dana.getByRole('button', { name: 'Choose Units' });
    await expect(
      dana.getByText(/3 players with 2 units each bring 6/),
    ).toBeVisible();
    await expect(next).toBeDisabled();
    await pictures(info, dana, 'form-too-many', dana.getByLabel('Turn Limit'));
    await dana.getByLabel('Team Size').selectOption('2v1');
    await expect(next).toBeEnabled();
    await pictures(info, dana, 'form', dana.getByLabel('Turn Limit'));

    // Open matches choose every unit on a page of its own, hidden ones in the
    // lobby.
    await next.click();
    await dana.waitForURL(/\/multiplayer\/create$/, { timeout: 60_000 });
    await expect(dana.getByLabel('Alpha 4 Player')).toBeVisible();
    await expect(dana.getByLabel('Bravo 3 Player')).toHaveCount(0);
    // Whole sides are compared: four units against two.
    await expect(dana.getByText(/^Alpha is stronger/)).toBeVisible({
      timeout: 30_000,
    });
    await pictures(info, dana, 'choose-units');
    await dana.goBack();
    await dana.getByLabel('Hidden Information').selectOption('identified');
    await dana.getByRole('button', { name: 'Create Match' }).click();
    await dana.waitForURL(/\/multiplayer\/lobby\/[A-Z0-9]+$/, {
      timeout: 90_000,
    });

    ids.push((await seedIdentity(request, 'Bea', PASSWORD)).id);
    await bea.goto('/multiplayer');
    await bea.getByLabel('Vault Password').fill(PASSWORD);
    await bea
      .getByLabel('Room code')
      .fill(new URL(dana.url()).pathname.split('/').at(-1)!);
    await bea.getByRole('button', { name: 'Join match' }).click();
    await bea.waitForURL(/\/multiplayer\/lobby\/[A-Z0-9]+$/, {
      timeout: 60_000,
    });

    // Taking a place on a side seats a player with both units.
    for (const slotId of ['alpha-1', 'alpha-2'])
      await expect(row(bea, slotId)).toContainText('Dana', { timeout: 30_000 });
    for (const slotId of ['alpha-3', 'alpha-4'])
      await expect(row(dana, slotId)).toContainText('Bea', { timeout: 30_000 });
    await expect(step(bea)).toContainText('Choose your 2 units');
    await chooseUnit(bea, 'Alpha 3', 'Marauder MAD-3R');
    await expect(step(bea)).toContainText('Choose 1 more unit');
    await expect(
      bea.getByRole('button', { name: 'Ready', exact: true }),
    ).toBeDisabled();
    await pictures(info, bea, 'lobby-one-missing', row(bea, 'alpha-4'));
    await chooseUnit(bea, 'Alpha 4', 'Wolverine WVR-6R');
    await chooseUnit(dana, 'Alpha 1', 'Atlas AS7-D');
    await chooseUnit(dana, 'Alpha 2', 'Griffin GRF-1N');
    for (const slotId of ['bravo-1', 'bravo-2'])
      await row(dana, slotId).getByRole('button', { name: /AI/ }).click();
    for (const page of [dana, bea])
      await page.getByRole('button', { name: 'Ready', exact: true }).click();
    const launch = dana.getByRole('button', { name: 'Launch match' });
    await expect(launch).toBeEnabled({ timeout: 15_000 });
    await expect(bea.getByTestId('match-roles')).toContainText(
      'Everyone Their Own, up to 2 Units',
    );
    await pictures(info, dana, 'lobby-ready');
    await launch.click();

    await battleAdvance(dana).click({ timeout: 60_000 });
    const acts = (page: Page) =>
      pass(page).evaluateAll(
        ([button]) => button !== undefined && !button.hasAttribute('disabled'),
      );
    const players = [
      { page: dana, name: 'Dana', units: ['Atlas', 'Griffin'] },
      { page: bea, name: 'Bea', units: ['Marauder', 'Wolverine'] },
    ];
    const moved: string[] = [];
    while (moved.length < 4) {
      const now: { player?: (typeof players)[number]; unit?: string } = {};
      await expect(async () => {
        // The computer chooses the order when it wins the initiative.
        for (const { page } of players)
          if (await goFirst(page).isVisible()) await goFirst(page).click();
        const able = await Promise.all(players.map(({ page }) => acts(page)));
        // Never both: a unit has one owner.
        expect(able.filter(Boolean)).toHaveLength(1);
        now.player = players[able.indexOf(true)];
        const title = await pass(now.player!.page).getAttribute('title', {
          timeout: 1000,
        });
        now.unit = now.player!.units.find((unit) => title?.includes(unit));
        expect(now.unit, `the unit named in "${title}"`).toBeDefined();
        expect(moved).not.toContain(now.unit);
      }).toPass({ timeout: 60_000 });
      const { player, unit } = now;
      const other = players.find((entry) => entry !== player)!;
      await expect(battleAdvance(other.page)).toHaveAccessibleName(
        `Waiting for ${player!.name}`,
      );
      if (moved.length === 1) {
        // Still their own after a reload, and nobody else's.
        await player!.page.reload();
        await expect(pass(player!.page)).toBeEnabled({ timeout: 60_000 });
        await expect(pass(other.page)).toHaveCount(0);
        await pictures(info, player!.page, 'battle-after-reload');
        await pictures(info, other.page, 'battle-waiting');
      }
      await pass(player!.page).click();
      moved.push(unit!);
    }
    expect([...moved].sort()).toEqual([
      'Atlas',
      'Griffin',
      'Marauder',
      'Wolverine',
    ]);
  } finally {
    await Promise.all([dana, bea].map((page) => page.context().close()));
    await deleteIdentities(request, ids);
  }
});
