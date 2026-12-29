/**
 * Every battle control at every size and in every phase, held to the one table
 * in `helpers/battleControls.ts`: it is there, a tap on its centre reaches it,
 * it lies over no other, it is large enough for a finger, and it has the same
 * name and icon everywhere.
 *
 * @spec docs/features/playing-a-battle.md#the-battle-screen
 */
import { expect, test, type Browser, type Page } from '@playwright/test';

import { makeAdvanceFixturePhase } from './helpers/advanceFixturePhase';
import {
  BATTLE_SIZES,
  checkBattleControls,
  checkFoldedControls,
  unmetDifferences,
  type BattleStage,
  type IBattleSize,
  type MetDifferences,
  DIFFERENCES,
  type IBattleDifference,
} from './helpers/battleControls';
import {
  deleteIdentities,
  launchOneVersusOne,
} from './helpers/gmTwoPlayerMatchFlow';
import { completePhase } from './helpers/interactiveQuickSkirmish';
import {
  battlePhase,
  expectLongWinner,
  openBattleDetails,
} from './helpers/sharedBattle';

const FINISHED_AT = { width: 1440, height: 900 };

const contextFor = (size: IBattleSize) => ({
  viewport: { width: size.width, height: size.height },
  hasTouch: size.touch,
  isMobile: size.touch,
  reducedMotion: 'reduce' as const,
});

/** The demo battle, up to the player's first move. */
async function openDemo(page: Page): Promise<void> {
  await page.goto('/gameplay/games/demo');
  await expect(page.getByTestId('compact-status')).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
}

const goFirst = (page: Page) =>
  page.getByRole('button', { name: 'Go first', exact: true });

async function startMoving(page: Page, onChoice?: () => Promise<void>) {
  await completePhase(page, 'Roll Initiative');
  await expect(goFirst(page)).toBeVisible();
  await onChoice?.();
  await goFirst(page).click();
  await expect(page.getByTestId('phase-name')).toHaveText('Movement');
  await expect(page.getByTestId('step-forward')).toBeEnabled();
}

/** Walks both units until they touch, so that Melee has an order to give. */
const walkIntoContact = (page: Page) =>
  page.evaluate(() => {
    const gameplay = window.__ZUSTAND_STORES__!.gameplay;
    const host = gameplay.getState().interactiveSession!;
    for (const _unit of host.getSession().units) {
      const actor = host.getActiveUnitId()!;
      const { position, facing } = host.getState().units[actor];
      const mine =
        host.getSession().units.find((unit) => unit.id === actor)!.side ===
        'player';
      host.applyMovement(
        actor,
        { q: position.q, r: position.r + (mine ? -3 : 4) },
        facing,
        'walk' as Parameters<typeof host.applyMovement>[3],
      );
    }
    const [one, two] = Object.values(host.getState().units);
    gameplay.setState({ session: host.getSession() });
    return Math.abs(one.position.r - two.position.r);
  });

/** Only a hosted battle keeps its board once it is over. */
async function withFinishedBattle(
  browser: Browser,
  request: Parameters<typeof deleteIdentities>[0],
  size: IBattleSize,
  check: (page: Page) => Promise<void>,
): Promise<void> {
  const context = { ...contextFor(size), viewport: FINISHED_AT };
  const host = await browser.newPage(context);
  const guest = await browser.newPage(context);
  let ids: readonly string[] = [];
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
    await host.setViewportSize({ width: size.width, height: size.height });
    await openBattleDetails(host, 'Match Details');
    if (size.layout === 'phone') {
      const sheet = host.getByTestId('compact-panel');
      const warning = sheet.getByTitle('Preview · May Stop Early');
      await expect(warning).toBeAttached();
      await expect(sheet.getByTestId('concede-button')).toBeInViewport({
        ratio: 1,
      });
      // The next action may be below the fold, but never leave a sliver
      // of its icon or touch target on the first page of the list.
      const body = sheet.locator(':scope > [data-battle-scroll]');
      await expect
        .poll(() =>
          body.evaluate((list) => {
            const edge = list.getBoundingClientRect().bottom;
            return [...list.querySelectorAll('button,summary,a')].flatMap(
              (action) => {
                const box = action.getBoundingClientRect();
                return box.top < edge - 1 && box.bottom > edge + 1
                  ? [
                      action.getAttribute('title') ??
                        action.outerHTML.slice(0, 100),
                    ]
                  : [];
              },
            );
          }),
        )
        .toEqual([]);
      await warning.scrollIntoViewIfNeeded();
      await expect(warning).toBeInViewport({ ratio: 1 });
    }
    await host.getByTestId('concede-button').click();
    const question = host.getByTestId('compact-panel');
    await expect(question).not.toContainText(
      /Room code|Game Master|GM Tools|You ·/i,
      { useInnerText: true },
    );
    for (const answer of ['cancel', 'confirm']) {
      await expect(
        question.getByTestId('concede-button-' + answer),
      ).toBeInViewport({ ratio: 1 });
    }
    await host.getByTestId('concede-button-confirm').click();
    await expect(guest.getByTestId('match-result')).toBeVisible();
    await guest.setViewportSize({ width: size.width, height: size.height });
    // Check the painted result as well as the accessible name and tooltip.
    const winner = guest.getByTestId('phase-name');
    await expect(winner).toHaveText('You won');
    await expect(battlePhase(guest)).toHaveAttribute('title', 'Bravo wins');
    await expect
      .poll(() => winner.evaluate((el) => el.scrollWidth - el.clientWidth))
      .toBeLessThanOrEqual(1);
    await expectLongWinner(guest, 'Bravo wins');
    await check(guest);
  } finally {
    await Promise.all([host.close(), guest.close()]);
    await deleteIdentities(request, ids);
  }
}

for (const size of BATTLE_SIZES)
  test(`every battle control is there, reachable and the same on ${size.label} @game`, async ({
    browser,
    request,
  }) => {
    test.setTimeout(180_000);
    const problems: string[] = [];
    const met: MetDifferences = new Set();
    const context = await browser.newContext(contextFor(size));
    const page = await context.newPage();
    const check = async (
      phase: BattleStage,
      unit = 'Atlas AS7-D',
      on = page,
    ) => {
      const state = { size, phase, unit };
      problems.push(
        ...(await checkBattleControls(on, state, met)),
        ...(await checkFoldedControls(on, state, met)),
      );
    };
    try {
      await openDemo(page);
      await check('Initiative', 'Forces');
      await startMoving(page, async () => {
        const state = { size, phase: 'First Move', unit: 'Forces' } as const;
        problems.push(...(await checkBattleControls(page, state, met)));
      });
      await check('Movement');

      await page.getByTestId('step-forward').click();
      const opener = page.getByTestId('compact-orders');
      if (await opener.isVisible()) await opener.click();
      await page.getByTestId('budget-option-walk').click();
      if (await opener.isVisible()) await page.keyboard.press('Escape');
      await expect(page.getByTestId('movement-lock-in-btn')).toBeEnabled();
      await check('Drafted');

      expect(await walkIntoContact(page), 'hexes between the units').toBe(1);
      await completePhase(page, 'Lock Movement');
      await expect(page.getByTestId('phase-name')).toHaveText('Shooting');
      const facing = { size, phase: 'Shooting', unit: 'Atlas AS7-D' } as const;
      const lock = page.getByTestId('lock-facing');
      await expect(lock).toBeVisible();
      problems.push(
        ...(await checkBattleControls(page, facing, met, 'facing')),
      );
      const hold = page.getByTestId('volley-hold-fire-button');
      await expect(hold).toBeVisible();
      const holdBeforeLock = await hold.boundingBox();
      await lock.click();
      const line = page.getByTestId('target-list-toggle');
      await expect(line).toHaveText(/Hunchback\d+\+ \d+%/);
      await expect(hold).toBeVisible();
      expect(await hold.boundingBox(), 'Hold Fire after locking').toEqual(
        holdBeforeLock,
      );
      await line.click();
      const targetName = page
        .getByTestId('compact-targets')
        .getByText('Hunchback', { exact: true });
      await expect(targetName).toBeInViewport({ ratio: 1 });
      expect(
        await targetName.evaluate(
          (node) => node.scrollWidth - node.clientWidth,
        ),
        'The target list must fit the full Hunchback name',
      ).toBeLessThanOrEqual(0);
      expect(
        await hold.boundingBox(),
        'Hold Fire beside the target list',
      ).toEqual(holdBeforeLock);
      await check('Shooting');

      for (const [phase, unit] of [
        ['Melee', 'Atlas AS7-D'],
        ['Heat', 'Atlas AS7-D'],
        ['End of Round', 'Atlas AS7-D'],
      ] as const) {
        await page.evaluate(makeAdvanceFixturePhase(), undefined);
        await expect(page.getByTestId('phase-name')).toHaveText(phase);
        await check(phase, unit);
      }
    } finally {
      await context.close();
    }
    await withFinishedBattle(browser, request, size, (guest) =>
      check('Finished', 'Forces', guest),
    );
    problems.push(...unmetDifferences(size, met));
    expect(problems).toEqual([]);
  });

/** Faults put into the running page, each with the words that report it. */
const FAULTS: readonly {
  readonly fault: string;
  readonly css?: string;
  readonly plant?: () => void;
  readonly listed?: IBattleDifference;
  readonly report: RegExp;
}[] = [
  {
    fault: 'something lies over a button',
    plant: () => {
      const box = document
        .querySelector('[data-testid="compact-pending"]')!
        .getBoundingClientRect();
      const cover = document.createElement('div');
      cover.dataset.testid = 'planted-cover';
      cover.style.cssText = `position:fixed;z-index:9999;left:${box.left}px;top:${box.top}px;width:${box.width}px;height:${box.height}px`;
      document.body.append(cover);
    },
    report: /Units left is covered: a tap meets planted-cover$/,
  },
  {
    fault: 'a button is too small for a finger',
    css: '[data-testid="step-forward"] { height: 40px !important; min-height: 0 !important }',
    report: /Step forward is 44 x 40, below 44 x 44$/,
  },
  {
    fault: 'a button lies half over its neighbour',
    css: '[data-testid="compact-pending"] { translate: 24px 0 }',
    report:
      /overlap: compact-(pending and compact-menu|menu and compact-pending)/,
  },
  {
    fault: 'a button has another name',
    plant: () =>
      document
        .querySelector('[data-testid="compact-menu"]')!
        .setAttribute('aria-label', 'Main menu'),
    report: /Battle menu is called "Main menu", not Battle menu$/,
  },
  {
    fault: 'a button has another icon',
    plant: () =>
      document
        .querySelector('[data-testid="step-forward"] svg')!
        .setAttribute('data-icon-name', 'chevron-up'),
    report: /Step forward has the icon "chevron-up", not "arrow-up"$/,
  },
  {
    fault: 'a button is missing at this size only',
    css: '@media (width < 400px) { [data-testid="projection-rotate-left"] { display: none !important } }',
    report: /Rotate left is missing$/,
  },
  {
    fault: 'a button shows a word',
    plant: () =>
      document.querySelector('[data-testid="compact-menu"]')!.append('Menu'),
    report: /Battle menu shows the words "Menu"$/,
  },
  {
    fault: 'a second build of a button has a new test id',
    plant: () => {
      const copy = document
        .querySelector('[data-testid="step-forward"]')!
        .cloneNode(true) as HTMLElement;
      copy.dataset.testid = 'planted-copy';
      copy.style.cssText = 'position:fixed;left:8px;top:200px';
      document.querySelector('[data-battle-root]')!.append(copy);
    },
    report: /"planted-copy" is not in the table of controls$/,
  },
  {
    // The entry is made up: every real one leaves with its step.
    fault: 'a listed difference is gone',
    listed: {
      control: 'Units left',
      layouts: ['phone'],
      step: 0,
      now: { reads: /^\d+ to act$/ },
    },
    report: /Units left no longer differs as DIFFERENCES says \(step 0\)/,
  },
];

test('the check of the battle controls reports each planted fault @game', async ({
  browser,
}) => {
  test.setTimeout(180_000);
  const [phone] = BATTLE_SIZES;
  const wide = BATTLE_SIZES.find(({ layout }) => layout === 'wide')!;
  const context = await browser.newContext(contextFor(phone));
  const page = await context.newPage();
  const look = (size: IBattleSize) =>
    checkBattleControls(
      page,
      { size, phase: 'Movement', unit: 'Atlas AS7-D' },
      new Set(),
    );
  try {
    for (const { fault, css, plant, listed, report } of FAULTS)
      await test.step(fault, async () => {
        // A new page each time: React does not put back what a fault removed.
        await page.setViewportSize({
          width: phone.width,
          height: phone.height,
        });
        await openDemo(page);
        await startMoving(page);
        expect(await look(phone), 'before the fault').toEqual([]);
        if (css) await page.addStyleTag({ content: css });
        if (plant) await page.evaluate(plant);
        const differences = DIFFERENCES as IBattleDifference[];
        if (listed) differences.push(listed);
        const problems = await look(phone);
        if (listed) differences.pop();
        expect(problems.filter((line) => report.test(line))).toHaveLength(1);
        if (!fault.includes('this size only')) return;
        await page.setViewportSize({ width: wide.width, height: wide.height });
        await expect(page.getByTestId('desktop-battle')).toBeVisible();
        expect(await look(wide), 'at the other size').toEqual([]);
      });
  } finally {
    await context.close();
  }
});
