/**
 * One paid simulator practice between missions on a narrow screen. The first
 * confirmation commits on the server but its reply is dropped; the same
 * choice is retried unchanged and the campaign moves exactly once. The pilot
 * completes a course, then spends the earned XP in a separate order. A second
 * company buys a unit on its desk.
 */
import {
  test,
  expect,
  type Locator,
  type Page,
  type Request,
} from '@playwright/test';

import {
  after,
  createCompany,
  pilotOf,
  stage,
  summary,
  type IDesk,
} from './helpers/soloCampaign';

interface ITransaction {
  id: string;
  amount: number;
}
interface IRecoverPayload {
  kind: string;
  expected: unknown;
  quoteId: string;
}

const NARROW = { width: 390, height: 844 };
const SOLO_API = '**/api/campaigns/*/solo';

const transactions = (desk: IDesk) => desk.transactions as ITransaction[];

const isRecover = (request: Request) =>
  request.method() === 'POST' &&
  /\/api\/campaigns\/[^/]+\/solo$/.test(new URL(request.url()).pathname) &&
  request.postDataJSON()?.kind === 'Recover';

const escapeRegExp = (text: string) =>
  text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function nextDay(iso: string): string {
  const day = new Date(iso.slice(0, 10) + 'T00:00:00.000Z');
  day.setUTCDate(day.getUTCDate() + 1);
  return day.toISOString().slice(0, 10);
}

/** The control lies inside the narrow viewport and is a full touch target. */
async function expectFits(control: Locator): Promise<void> {
  await expect(control).toBeVisible();
  const box = (await control.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(NARROW.width);
  expect(box.height).toBeGreaterThanOrEqual(44);
}

async function expectNoSideScroll(page: Page): Promise<void> {
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          document.documentElement.scrollWidth -
          document.documentElement.clientWidth,
      ),
    )
    .toBeLessThanOrEqual(0);
}

test.use({ serviceWorkers: 'block' });
test.describe('Solo recovery between missions @campaign', () => {
  test.setTimeout(240_000);

  test('a dropped practice reply retries once on a narrow desk and hides at review', async ({
    page,
  }) => {
    const before = await createCompany(page);
    const reserve = before.pilots.find((p) => !p.assignedUnitId)!;
    expect(reserve).toBeDefined();
    const trainee = (desk: IDesk) => pilotOf(desk, reserve.pilotId);
    const practice = before.recovery?.find(
      (quote) => quote.kind === 'practice' && quote.pilotId === reserve.pilotId,
    );
    expect(practice, 'practice quote for the reserve pilot').toBeDefined();
    const quote = practice!;
    expect(quote.blocked).toBeUndefined();
    expect(quote.days).toBe(1);
    expect(quote.cost).toBeGreaterThan(0);
    expect(quote.balanceAfter).toBe(before.balance - quote.cost - quote.upkeep);

    // Check the desk and choose the order at phone width.
    const size = page.viewportSize()!;
    await page.setViewportSize(NARROW);
    const panel = summary(page, 'Between Missions');
    await expect(panel).toHaveAttribute('data-testid', 'solo-recovery');
    await panel.scrollIntoViewIfNeeded();
    const choice = panel.getByTestId('recovery-choice');
    const confirm = panel.getByTestId('confirm-recovery');
    const outcome = panel.getByTestId('recovery-outcome');
    await expectFits(choice);
    await expect(confirm).toHaveCount(0);
    await choice.selectOption(quote.id);
    const review = panel.getByTestId('recovery-details');
    await expect(
      review.getByRole('heading', { name: quote.title, exact: true }),
    ).toBeVisible();
    await expect(review).toContainText(
      `${before.currentDate.slice(0, 10)} → ${quote.endsOn.slice(0, 10)}`,
    );
    await expect(confirm).toBeEnabled();
    await expect(confirm).toHaveText(/^Pay .+ and spend 1 day$/);
    await expectFits(confirm);
    expect(
      await review.evaluate((node) => node.scrollWidth <= node.clientWidth),
    ).toBe(true);
    await expectNoSideScroll(page);

    // Every Recover the page sends, in order.
    const sent: IRecoverPayload[] = [];
    page.on('request', (request) => {
      if (isRecover(request)) sent.push(request.postDataJSON());
    });

    // The first Recover reaches the server and commits; its reply is lost.
    let committed: { status: number; desk?: IDesk } | undefined;
    let dropped = false;
    await page.route(SOLO_API, async (route) => {
      if (dropped || !isRecover(route.request())) return route.fallback();
      dropped = true;
      const response = await route.fetch();
      committed = {
        status: response.status(),
        desk: (await response.json()).desk,
      };
      await route.abort('connectionreset');
    });
    try {
      await confirm.click();
      await expect
        .poll(() => committed?.status, {
          message: 'The first Recover committed before its reply was dropped',
        })
        .toBe(200);
    } finally {
      await page.unrouteAll({ behavior: 'wait' });
    }
    const saved = committed!.desk!;
    expect(saved.currentDate).toBe(quote.endsOn);
    expect(saved.balance).toBe(before.balance - quote.cost - quote.upkeep);

    // An uncertain reply can be retried with the same quote.
    await expect(
      page.getByRole('alert').filter({ hasText: /No reply/ }),
    ).toBeVisible();
    await expect(outcome).toHaveText(
      /may already be saved.*retry this order safely/i,
    );
    await expect(choice).toHaveValue(quote.id);
    await expect(confirm).toBeEnabled();
    await expectFits(confirm);
    await expect(
      page.getByText(`Solo operations · ${before.currentDate.slice(0, 10)}`),
    ).toBeVisible();

    // Retry the same choice; the server answers with the saved desk.
    const replayed = await after(page, 'Recover', () => confirm.click());
    expect(replayed.desk).toEqual(saved);

    expect(sent).toHaveLength(2);
    expect(sent[0]).toEqual({
      kind: 'Recover',
      expected: before.head,
      quoteId: quote.id,
    });
    expect(sent[1]).toEqual(sent[0]);

    const day = quote.endsOn.slice(0, 10);
    await expect(outcome).toHaveText(
      new RegExp(
        `^${escapeRegExp(quote.title)} complete\\. Date ${day} · balance `,
      ),
    );
    await expect(page.getByText(`Solo operations · ${day}`)).toBeVisible();
    await expect(choice).toBeFocused();
    await expect(choice).toHaveValue('');
    await expectNoSideScroll(page);

    // A fresh load shows one day, one charge and one XP award, nothing more.
    const { desk: fresh } = (await after(page, 'Desk', () =>
      page.reload({ waitUntil: 'domcontentloaded' }),
    )) as { desk: IDesk };
    expect(fresh).toEqual(saved);
    expect(fresh.currentDate.slice(0, 10)).toBe(nextDay(before.currentDate));
    expect(fresh.balance).toBe(before.balance - quote.cost - quote.upkeep);
    const added = transactions(fresh).slice(transactions(before).length);
    expect(transactions(fresh).slice(0, transactions(before).length)).toEqual(
      transactions(before),
    );
    // Pay and upkeep for the day have rows of their own.
    const orders = added.filter((row) => row.id.startsWith('solo-recovery-'));
    expect(orders).toHaveLength(1);
    expect(Math.abs(orders[0].amount)).toBe(quote.cost);
    const earned = trainee(fresh).campaignXpEarned;
    const award = earned - reserve.campaignXpEarned;
    expect(award).toBeGreaterThan(0);
    expect(quote.details.join(' ')).toContain(
      `${reserve.xp} → ${reserve.xp + award}`,
    );
    expect(fresh.pilots.map((p) => [p.pilotId, p.xp])).toEqual(
      before.pilots.map((p) => [
        p.pilotId,
        p.pilotId === reserve.pilotId ? p.xp + award : p.xp,
      ]),
    );

    // Old contract offers and old quotes are gone, in the data and the page.
    const oldOffers = new Set(before.offers.map((offer) => offer.id));
    expect(fresh.offers.length).toBeGreaterThan(0);
    expect(fresh.offers.filter((offer) => oldOffers.has(offer.id))).toEqual([]);
    const oldQuotes = new Set(before.recovery!.map((q) => q.id));
    expect(fresh.recovery ?? []).not.toHaveLength(0);
    expect(fresh.recovery!.filter((q) => oldQuotes.has(q.id))).toEqual([]);
    const offerValues = page
      .getByTestId('solo-deploy-form')
      .locator('input[name="solo-deploy-offer"]');
    await expect(offerValues).toHaveCount(fresh.offers.length);
    expect(
      await offerValues.evaluateAll((inputs) =>
        inputs.map((input) => (input as HTMLInputElement).value),
      ),
    ).toEqual(fresh.offers.map((offer) => offer.id));
    await expect(choice.locator(`option[value="${quote.id}"]`)).toHaveCount(0);
    // Watch a previously blocked skill become affordable. Practice alone
    // must not spend the earned XP or silently change the rating.
    const locked = fresh
      .recovery!.filter(
        (row) =>
          row.pilotId === reserve.pilotId &&
          row.training &&
          row.training.xpCost > trainee(fresh).xp,
      )
      .sort((a, b) => a.training!.xpCost - b.training!.xpCost)[0];
    expect(locked).toBeDefined();
    const skill = locked.training!.skill;
    const purchase = (desk: IDesk) =>
      desk.recovery!.find(
        (row) =>
          row.pilotId === reserve.pilotId && row.training?.skill === skill,
      )!;
    expect(locked.blocked).toContain('XP');
    await choice.selectOption(locked.id);
    await expect(confirm).toBeDisabled();
    await expect(panel).toContainText(locked.blocked!);
    const course = fresh.recovery!.find(
      (row) =>
        row.kind === 'practice' &&
        row.pilotId === reserve.pilotId &&
        row.days > 1,
    )!;
    expect(course).toBeDefined();
    await choice.selectOption(course.id);
    await expect(review).toContainText(skill);
    await expectFits(confirm);
    const { desk: practiced } = await after(page, 'Recover', () =>
      confirm.click(),
    );
    expect(practiced.balance).toBe(fresh.balance - course.cost - course.upkeep);
    expect(practiced.currentDate).toBe(course.endsOn);
    const ready = purchase(practiced);
    expect(ready.title).toBe(locked.title);
    expect(ready.blocked).toBeUndefined();
    const earnedXP = trainee(practiced).xp;
    expect(earnedXP).toBe(trainee(fresh).xp + course.days * award);
    await choice.selectOption(ready.id);
    await expect(confirm).toBeEnabled();
    await expect(confirm).toContainText(`${ready.training!.xpCost} XP`);
    await expectFits(confirm);
    await expect(review).toContainText('lower is better');
    await expectNoSideScroll(page);
    const { desk: trained } = await after(page, 'Recover', () =>
      confirm.click(),
    );
    expect(trained.balance).toBe(practiced.balance - ready.cost - ready.upkeep);
    expect(trainee(trained).xp).toBe(earnedXP - ready.training!.xpCost);
    expect(trainee(trained).campaignXpEarned).toBe(
      trainee(practiced).campaignXpEarned,
    );
    expect(purchase(trained).title).not.toBe(ready.title);
    await page.setViewportSize(size);

    // A real deployment review takes the recovery orders off the desk.
    const reviewed = await stage(page, trained, trained.units[0].unit.unitId);
    expect(reviewed.operation?.kind).toBe('review');
    expect(reviewed.recovery ?? []).toEqual([]);
    await expect(page.getByTestId('solo-recovery')).toHaveCount(0);
    await expect(page.getByTestId('recovery-choice')).toHaveCount(0);
  });

  test('a unit bought on the desk is paid for once and still there after a reload', async ({
    page,
  }) => {
    const before = await createCompany(page);
    const market = page.getByTestId('solo-unit-market');
    await market.getByText(/^Units For Sale/).click();
    // A black market seller may cheat, so buy from anyone else.
    const buy = market
      .locator('[data-testid^="unit-offer-"]')
      .filter({ hasNotText: 'Black Market' })
      .locator('[data-testid^="buy-unit-"]:enabled')
      .first();
    const offerId = (await buy.getAttribute('data-testid'))!.replace(
      'buy-unit-',
      '',
    );
    const offer = market.getByTestId('unit-offer-' + offerId);
    const name = await offer.getByRole('heading').innerText();
    const [, amount] = /([\d,]+) C-bills/.exec(await offer.innerText())!;
    const price = Number(amount.replaceAll(',', ''));
    const { desk: paid } = await after(page, 'Buy', () => buy.click());
    expect(before.balance - paid.balance).toBe(price);
    await expect(offer).toHaveCount(0);
    await expect(market.getByRole('status')).toContainText('paid.');

    const { desk: fresh } = await after(page, 'Desk', () =>
      page.reload({ waitUntil: 'domcontentloaded' }),
    );
    expect(fresh).toEqual(paid);
    expect(transactions(fresh)).toHaveLength(transactions(before).length + 1);
    await expect(market.getByRole('status')).toContainText(name);
    // A unit that takes days to come is on its way; one at hand is on the roster.
    await expect(
      market
        .getByTestId('unit-delivery-bought-' + offerId)
        .or(summary(page, 'Roster and Readiness').getByText(name)),
    ).toBeVisible();
    await expect(offer).toHaveCount(0);
  });
});
