/**
 * A co-op mission played from start to finish by two browsers: the host makes
 * a second force and changes it before the guest, the guest brings theirs, the host stays in Command HQ and
 * launches, reloads in mid-launch and resumes it, the guest takes the first turn, the host concedes from there, and
 * the battle counts on the campaign both of them see. The host then corrects it
 * after a second battle, fought on a board the host loaded and lost, and the next launch is a new battle.
 * At the end the host corrects a damaged unit, the date and the money while the
 * guest looks on. A second campaign's battle is settled without anyone playing it,
 * and a third one's is fought with hidden information, beside a unit of the
 * employer. On a phone, both see the map of a fourth one's battle before they
 * fight on it, in the climate the host chose.
 */
import { expect, test, type Page } from '@playwright/test';

import { chooseBattleValue } from './helpers/battleChoices';
import {
  chooseBoard,
  concede,
  cutLaunchShort,
  expectOnlyHostCanConcede,
  launchAndWatch,
  openGameMasterTools,
  pickForces,
  startCoopMissionCampaign,
  takeFirstTurn,
} from './helpers/coopMission';
import { ALLY, offerBattleBesideAlly } from './helpers/employerBattle';
import { groundOf, HILL_SITE, shownGround } from './helpers/missionGround';
import { expectClearBoard } from './helpers/mobileBattle';
import {
  battlePhase,
  closeBattlePanel,
  openBattleDetails,
} from './helpers/sharedBattle';

async function expectGuestLoss(guest: Page) {
  const status = battlePhase(guest);
  await expect(status.getByText('You lost', { exact: true })).toBeVisible();
  await expect(status).toHaveAttribute('title', 'Opponent wins');
}

async function checkMissionBoard(page: Page, role: 'host' | 'guest') {
  const initial = page.viewportSize()!;
  await expect(page.getByTestId('match-pause-overlay')).toBeHidden();
  for (const [width, height] of [
    [320, 568],
    [568, 320],
    [390, 844],
    [1440, 900],
  ]) {
    await page.setViewportSize({ width, height });
    await expect
      .poll(() => page.getByTestId('hex-map-container').boundingBox())
      .toEqual({ x: 0, y: 0, width, height });
    await expect(page.getByTestId('encounter-detail-page')).toHaveCount(0);
    const details = page.getByTestId('coop-mission-details');
    await expect(details).toBeHidden();
    if (width < 1440) await expectClearBoard(page, 'Co-op ' + role);
    const path = (kind: string) =>
      test.info().outputPath(`coop-${role}-${width}-${kind}.png`);
    await page.screenshot({ path: path('map') });
    if (role === 'host') await openGameMasterTools(page);
    else await openBattleDetails(page, 'Match Details');
    await expect(details).toBeVisible();
    const preview = details.getByText('Preview', { exact: true });
    await expect(preview).toHaveCount(1);
    const access = details.getByRole('group', { name: 'Mission access' });
    if (role === 'host') {
      await expect(access.getByText('Game Master')).toBeVisible();
      await expect(access.getByText('Watching')).toBeVisible();
    } else {
      await expect(access).toHaveCount(0);
      await expect(
        page.getByTestId('network-command-authority-role'),
      ).toHaveText('Guest player');
    }
    const mission = details.getByRole('heading').first();
    const fullName = await mission.innerText();
    await expect(mission).toHaveAccessibleName(fullName);
    await expect(mission).toHaveAttribute('title', fullName);
    await expect(mission).toHaveCSS('text-overflow', 'ellipsis');
    await expect(mission).toHaveCSS('white-space', 'nowrap');
    const measureName = () =>
      mission.evaluate((el) => ({
        height: el.clientHeight,
        clipped: el.scrollWidth > el.clientWidth,
        overflows: el.scrollHeight > el.clientHeight,
      }));
    const folded = await measureName();
    expect(folded.overflows).toBe(false);
    const rules = details.getByRole('region', {
      name: 'Rules Used in This Battle',
    });
    const title = rules.getByRole('heading', { name: 'Rules' });
    await expect(details.getByText('Co-op', { exact: true })).toHaveCSS(
      'font-weight',
      await title.evaluate((el) => getComputedStyle(el).fontWeight),
    );
    const togglePreview = () =>
      width < 1440 ? preview.tap() : preview.click();
    await togglePreview();
    await expect(mission).toHaveCSS('white-space', 'normal');
    await expect(details.getByText(fullName, { exact: true })).toHaveCount(1);
    const warning = details.getByText(/Co-op missions may fail/);
    await expect(warning).toBeInViewport({ ratio: 1 });
    if (width < 1440) await expectClearBoard(page, 'Co-op preview ' + role);
    await page.screenshot({ path: path('preview') });
    if (Math.max(width, height) < 640) {
      const summary = details.locator('summary').filter({ hasText: 'Preview' });
      const copy = details.getByRole('button', { name: 'Copy Encounter' });
      // Reserve three lines for names like Diversionary Raid for the
      // Tortuga Dominions, even when this mission has a shorter name.
      const line = await mission.evaluate((el) =>
        parseFloat(getComputedStyle(el).lineHeight),
      );
      expect(3 * line).toBeLessThanOrEqual((await copy.boundingBox())!.height);
      await expect(summary).toBeFocused();
      await page.keyboard.press('Space');
      await expect(warning).toBeHidden();
      await expect(summary).toBeFocused();
      await expect(summary).toBeInViewport({ ratio: 1 });
      await page.keyboard.press('Space');
      await expect(warning).toBeInViewport({ ratio: 1 });
      await page.keyboard.press('Shift+Tab');
      await expect(copy).toBeFocused();
      for (const control of [
        details.getByRole('link', { name: 'Back to Missions' }),
        copy,
        summary,
        details.getByRole('link', { name: 'Open campaign' }),
      ]) {
        await expect(control).toBeInViewport({ ratio: 1 });
      }
    } else {
      await mission.scrollIntoViewIfNeeded();
    }
    await expect(mission).toBeInViewport({ ratio: 1 });
    const expanded = await measureName();
    expect(expanded).toMatchObject({ clipped: false, overflows: false });
    if (folded.clipped) expect(expanded.height).toBeGreaterThan(folded.height);
    await page.screenshot({ path: path('full-name') });
    await togglePreview();
    await expect(mission).toHaveCSS('white-space', 'nowrap');
    expect(await measureName()).toEqual(folded);
    const toggle = rules.getByRole('button', { name: 'Show All Rules' });
    await expect(rules.getByText('Default', { exact: true })).toBeVisible();
    const box = await title.boundingBox();
    const button = await toggle.boundingBox();
    expect(
      Math.abs(box!.y + box!.height / 2 - button!.y - button!.height / 2),
    ).toBeLessThan(2);
    await expect(
      details.getByRole('link', { name: 'Open campaign' }),
    ).toHaveCount(1);
    const status = page.getByTestId('tactical-lifecycle-state');
    await status.scrollIntoViewIfNeeded();
    await expect(status).toBeInViewport({ ratio: 1 });
    // The short landscape and portrait views have room for two rows.
    if (Math.min(width, height) >= 390) {
      await expect(
        details.getByRole('link', { name: 'Open campaign' }),
      ).toBeInViewport({ ratio: 1 });
    }
    await expect(toggle).toBeInViewport({ ratio: 1 });
    if (width < 1440) await expectClearBoard(page, 'Co-op details ' + role);
    await page.screenshot({ path: path('details') });
    await closeBattlePanel(page);
  }
  await page.setViewportSize(initial);
}

/**
 * Renames a force as the host; no screen does it yet. Maintenance goes off as
 * well: in the month this test skips it can break an engine, and that force
 * would stay home from the last battle.
 */
async function renameForce(
  page: Page,
  from: string,
  name: string,
): Promise<void> {
  await page.evaluate(
    async ([before, after]) => {
      type Forces = Map<string, { name: string }>;
      const win = window as unknown as {
        __ZUSTAND_STORES__: {
          campaign: {
            getState: () => {
              campaign: { forces: Forces; options: object };
              updateCampaign: (patch: object) => unknown;
            };
          };
        };
      };
      const state = win.__ZUSTAND_STORES__.campaign.getState();
      await state.updateCampaign({
        options: { ...state.campaign.options, checkMaintenance: false },
        forces: new Map(
          Array.from(state.campaign.forces, ([id, force]) => [
            id,
            force.name === before ? { ...force, name: after } : force,
          ]),
        ),
      });
    },
    [from, name],
  );
}

/** What everybody has as a 'Mech pilot, their second trade, in the first mission. */
const AS_MEK_PILOT = { gunnery: 2, piloting: 7 };

/** Makes everybody a Vehicle Driver by first trade, as the host. Returns the id of the first unit, which is the guest's force. */
async function giveSecondTrades(host: Page): Promise<string> {
  const { status, unitId } = await host.evaluate(
    async ({ gunnery, piloting }) => {
      const { campaign, campaignRoster, campaignPersistence } =
        window.__ZUSTAND_STORES__!;
      const state = campaign.getState();
      await state.updateCampaign({
        options: { ...state.campaign!.options, useTradeSkills: true },
      });
      const roster = campaignRoster.getState();
      roster.applyPilotPatches(
        new Map(
          roster.pilots.map(({ pilotId }) => [
            pilotId,
            {
              primaryRole: 'Vehicle Driver',
              secondaryRole: 'Pilot',
              tradeSkills: { 'Gunnery/Mek': gunnery, 'Piloting/Mek': piloting },
            } as Partial<(typeof roster.pilots)[number]>,
          ]),
        ),
      );
      campaignPersistence.getState().markDirty();
      const { status } = await campaignPersistence.getState().saveCampaign();
      return { status, unitId: roster.units[0].unitId };
    },
    AS_MEK_PILOT,
  );
  expect(status).toBe('saved');
  return unitId;
}

/** Notes the skills of every player unit the server tells this page of. */
function notePlayerSkills(page: Page): Map<string, object> {
  const told = new Map<string, object>();
  const look = (value: unknown): void => {
    if (!value || typeof value !== 'object') return;
    const { id, side, gunnery, piloting } = value as Record<string, unknown>;
    if (
      typeof id === 'string' &&
      side === 'player' &&
      typeof gunnery === 'number'
    )
      told.set(id, { gunnery, piloting });
    Object.values(value).forEach(look);
  };
  page.on('websocket', (socket) =>
    socket.on('framereceived', ({ payload }) => {
      const text = payload.toString();
      if (text.startsWith('{')) look(JSON.parse(text));
    }),
  );
  return told;
}

/** The guest stays on Forces while the host gives a force a new role and name. */
async function changeForceBeforeGuest(
  host: Page,
  guest: Page,
  campaignId: string,
): Promise<void> {
  const path = `/gameplay/campaigns/${campaignId}/forces`;
  await Promise.all([host.goto(path), guest.goto(path)]);
  await expect(guest.getByTestId('campaign-sync-state')).toHaveAttribute(
    'data-sync-state',
    'live',
  );
  const settings = host
    .locator('[data-testid^="force-settings-"]')
    .filter({ hasText: 'Type:' })
    .last();
  await settings.locator('summary').click();
  // A guest reads the settings and has nothing to change them with.
  const read = (text: string) => guest.getByText(text, { exact: true });
  await expect(read('Role: Front Line').last()).toBeVisible();
  await expect(guest.getByLabel('Contract Role')).toHaveCount(0);
  await expect(read('Role: Training')).toHaveCount(0);
  await settings.getByLabel('Contract Role').selectOption('training');
  await expect(read('Role: Training')).toBeVisible();
  const type = settings.getByLabel('Force Type');
  await type.selectOption('Security');
  await expect(read('Type: Security')).toBeVisible();
  await type.selectOption('Standard');
  await expect(read('Type: Security')).toHaveCount(0);
  await renameForce(host, 'Second Lance', 'Second Lance Alpha');
  await expect(guest.getByText('Second Lance Alpha').first()).toBeVisible();
}

/**
 * The guest stays on the GM Ledger while the host damages a unit, and in the
 * Repair Bay while the host puts it right; then on the GM Ledger again while the
 * host moves the date by a month, which pays the wages, and takes part of one
 * payment back.
 */
async function correctRecordsBeforeGuest(
  host: Page,
  guest: Page,
  campaignId: string,
): Promise<void> {
  const log = guest.getByTestId('gm-ledger-player-log');
  const type = host.getByTestId('gm-ledger-correction-type');
  const approve = async (reason: string): Promise<void> => {
    await host.getByTestId('gm-ledger-reason').fill(reason);
    await host.getByTestId('gm-ledger-preview-btn').click();
    await host.getByTestId('gm-ledger-approve-btn').click();
    // A refusal shows its reason here.
    await expect(host.getByTestId('gm-ledger-control-plane')).toContainText(
      'Approved and applied to campaign state.',
    );
  };
  await type.selectOption('unit-condition');
  const unitId = await host.getByTestId('gm-ledger-target').inputValue();
  const leg = host.getByLabel('Left Leg Structure');
  const full = (await leg.getAttribute('title'))!.replace('of ', '');
  await leg.fill('1');
  await approve('Secret unit ruling');
  await expect(log).toContainText(/corrected by the GM: .*Left Leg Structure/);
  const ledger = new URL(guest.url()).pathname;
  await guest.goto(
    `/gameplay/campaigns/${campaignId}/repair-bay?unit=${unitId}`,
  );
  const repair = guest
    .getByTestId(`repair-unit-group-${unitId}`)
    .locator(
      '[data-testid^="repair-ticket-"][data-testid*="structure"][data-testid$="left_leg"]',
    );
  await expect(repair.first()).toBeVisible();
  await leg.fill(full);
  await approve('Secret unit ruling');
  await expect(repair).toHaveCount(0);
  await guest.goto(ledger);
  await type.selectOption('time');
  await host.getByTestId('gm-ledger-days').fill('31');
  await approve('Secret date ruling');
  await expect(log).toContainText('31 days');
  await type.selectOption('funds');
  await host.getByTestId('gm-ledger-amount').fill('1234');
  await approve('Secret funds ruling');
  await expect(log).toContainText('1,234');
  // The reasons are the game master's own: not on the page, not in the record.
  await expect(guest.getByText(/Secret (unit|date|funds) ruling/)).toHaveCount(
    0,
  );
  const response = await guest.request.get(`/api/campaigns/${campaignId}`, {
    headers: { 'X-MekStation-Lifecycle-Rules': '3' },
  });
  const record = await response.text();
  expect(record).toContain('1,234');
  expect(record).not.toMatch(/Secret (unit|date|funds) ruling/);
}

test('two players launch a co-op mission, fight it and see it counted', async ({
  browser,
  request,
}) => {
  test.setTimeout(240_000);
  const host = await (await browser.newContext({ hasTouch: true })).newPage();
  const guest = await (await browser.newContext({ hasTouch: true })).newPage();
  try {
    const { campaignId, launchPath, missionsPath } =
      await startCoopMissionCampaign(host, guest, request, 'Co-op Mission');
    await changeForceBeforeGuest(host, guest, campaignId);
    const guestUnit = await giveSecondTrades(host);
    const told = [host, guest].map(notePlayerSkills);
    await pickForces(host, guest, launchPath);
    await cutLaunchShort(host, guest, missionsPath);
    await launchAndWatch(host);
    await takeFirstTurn(guest);
    await checkMissionBoard(host, 'host');
    await checkMissionBoard(guest, 'guest');
    // The host leads without units. The guest's crew fights with the skills of
    // the trade a 'Mech asks for, on both screens.
    for (const units of told)
      expect([...units]).toEqual([[guestUnit, AS_MEK_PILOT]]);

    await expectOnlyHostCanConcede(guest);
    await concede(host);
    await expectGuestLoss(guest);

    await Promise.all(
      [host, guest].map((page) =>
        page.goto(`/gameplay/campaigns/${campaignId}`),
      ),
    );
    for (const page of [host, guest]) {
      await expect(page.getByText('Campaign Battle Rules')).toBeVisible();
      await expect(page.getByText('Using defaults').first()).toBeVisible();
      await expect(page.getByText('Cannot confirm these rules')).toHaveCount(0);
    }
    await host.goto(missionsPath);
    await expect(host.getByText('0 / 1')).toBeVisible();

    // The guest has a page open before there is a battle, and stays on it.
    const fight = async (
      waitsOn: 'missions' | 'launch',
      board = false,
    ): Promise<string> => {
      await pickForces(host, guest, launchPath);
      if (board) await chooseBoard(host, guest);
      if (waitsOn === 'missions') {
        // Not an answer to the page the guest is leaving: its body is gone.
        const list = guest.waitForResponse(
          (response) =>
            /\/matches\/[^/]+\/battles$/.test(response.url()) &&
            guest.url().endsWith(missionsPath),
        );
        await guest.goto(missionsPath);
        expect(await (await list).json()).toEqual({ battles: [] });
      }
      await launchAndWatch(host);
      await expect(
        guest.getByRole('link', { name: 'Open Battle' }),
      ).toBeVisible();
      return host.url();
    };
    const asked = host.waitForRequest(
      (sent) =>
        sent.url().endsWith('/api/multiplayer/matches') &&
        sent.method() === 'POST',
    );
    const lost = await fight('missions', true);
    expect((await asked).postDataJSON()).toMatchObject({
      config: { mapRadius: 8, board: { name: 'Long Pond' } },
    });
    await concede(host);
    await expect(
      battlePhase(host).getByText('Opponent wins', { exact: true }),
    ).toBeVisible();

    // The guest stays on the dashboard while the host corrects the first.
    const ledger = `/gameplay/campaigns/${campaignId}/gm-ledger`;
    await guest.goto(`/gameplay/campaigns/${campaignId}`);
    await expect(guest.getByText(/^2 \/ \d+ battles fought/)).toBeVisible();
    await host.goto(ledger);
    const panel = host.getByTestId('battle-correction');
    const battles = panel.getByLabel('Battle', { exact: true });
    await expect(battles.locator('option')).toHaveCount(2);
    await battles.selectOption({ index: 1 });
    await panel.getByLabel('Result').selectOption('player');
    await panel
      .getByTestId('battle-correction-reason')
      .fill('The enemy gave up first.');
    await panel.getByTestId('battle-correction-ask').click();
    const loss = host.getByTestId('battle-correction-loss');
    await expect(loss).toContainText('Later Battles That No Longer Count');
    await host.getByTestId('battle-correction-confirm').click();
    await expect(loss).toBeHidden();
    await expect(guest.getByText(/^1 \/ \d+ battles fought/)).toBeVisible();
    await guest.goto(ledger);
    for (const page of [host, guest])
      await expect(page.getByTestId('battle-correction-row')).toContainText(
        'The enemy gave up first.',
      );
    await expect(panel.getByRole('alert')).toHaveCount(0);

    await host.goto(missionsPath);
    await expect(host.getByText('1 / 0')).toBeVisible();
    expect(await fight('launch')).not.toBe(lost);

    // Last: a month of maintenance can break a 'Mech, which then stays home.
    await concede(host);
    await expect(
      battlePhase(host).getByText('Opponent wins', { exact: true }),
    ).toBeVisible();
    // A correction made while the battle is still being counted is refused.
    await guest.goto(`/gameplay/campaigns/${campaignId}`);
    await expect(guest.getByText(/^2 \/ \d+ battles fought/)).toBeVisible();
    await Promise.all([host, guest].map((page) => page.goto(ledger)));
    await correctRecordsBeforeGuest(host, guest, campaignId);
  } finally {
    await Promise.all([host.context().close(), guest.context().close()]);
  }
});

test('the host has the server settle a co-op battle, and it counts for both', async ({
  browser,
  request,
}) => {
  test.setTimeout(180_000);
  const host = await (await browser.newContext()).newPage();
  const guest = await (await browser.newContext()).newPage();
  try {
    const { campaignId, launchPath, missionsPath } =
      await startCoopMissionCampaign(host, guest, request, 'Co-op Settling');
    await pickForces(host, guest, launchPath);
    await expect(
      guest.getByRole('button', { name: 'Settle Without Playing' }),
    ).toHaveCount(0);
    await guest.goto(missionsPath);
    await host.getByRole('button', { name: 'Settle Without Playing' }).click();
    await host.getByRole('button', { name: 'Settle Battle' }).click();
    await host.waitForURL(`**${missionsPath}`);

    // Nobody has to look on while the server fights.
    await host.goto(`/gameplay/campaigns/${campaignId}`);
    await expect(async () => {
      await host.reload();
      await expect(host.getByText(/^1 \/ \d+ battles fought/)).toBeVisible();
    }).toPass({ timeout: 90_000 });
    // The guest never left the missions page. A draw leaves the initial 0 / 0
    // unchanged, so wait for the result before checking the record.
    const result = guest.getByTestId(/^last-battle-/);
    const heading = result.getByRole('heading', { name: /^Last Battle:/ });
    await expect(heading).toBeVisible({ timeout: 30_000 });
    const title = await heading.innerText();
    const outcome = /^Last Battle: (Victory|Defeat|Draw) in Turn \d+$/.exec(
      title,
    )?.[1];
    if (!outcome) throw new Error(`Unexpected battle result: ${title}`);
    const wins = Number(outcome === 'Victory');
    const losses = Number(outcome === 'Defeat');
    const record = guest.locator('dt:text-is("Battles Won / Lost") + dd');
    await expect(record).toHaveText(`${wins} / ${losses}`);
    await expect(record).toBeVisible();
    await expect(result.getByTestId(/^casualty-status-/)).toHaveCount(1);
  } finally {
    await Promise.all([host.context().close(), guest.context().close()]);
  }
});

test('the host and the guest see the ground of a battle before they fight there', async ({
  browser,
  request,
}) => {
  test.setTimeout(180_000);
  const phone = { viewport: { width: 390, height: 844 }, hasTouch: true };
  const host = await (await browser.newContext(phone)).newPage();
  const guest = await (await browser.newContext(phone)).newPage();
  // The ground of the battle as the server tells the guest.
  const told: string[] = [];
  guest.on('websocket', (socket) =>
    socket.on('framereceived', ({ payload }) => told.push(payload.toString())),
  );
  try {
    const { campaignId, launchPath, missionsPath } =
      await startCoopMissionCampaign(host, guest, request, 'Co-op Ground');
    await host.goto(`/gameplay/campaigns/${campaignId}/forces`);
    await expect(host.getByLabel('New Force Name')).toBeVisible();
    await offerBattleBesideAlly(host, 100, HILL_SITE);
    await pickForces(host, guest, launchPath);

    const hosts = host.getByTestId('coop-mission-ground');
    const guests = guest.getByTestId('mission-site');
    const map = 'deployment-zone-svg';
    await expect(hosts.getByTestId(map)).toBeVisible();
    await expect(guests.getByTestId(map)).toBeVisible();
    await expect(guests).toContainText(
      'Temperate Hills, Unless the Host Changes It or Hides Forces',
    );
    const offered = await shownGround(hosts);
    expect(offered.length).toBeGreaterThan(0);
    expect(await shownGround(guests)).toEqual(offered);

    await hosts.getByRole('combobox', { name: 'Climate' }).click();
    const tropical = hosts.getByRole('option', { name: /^Tropical/ });
    expect((await tropical.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await tropical.click();
    await expect(hosts).toContainText('The climate is Tropical now.');
    await expect(guests).toContainText('The climate is Tropical now.');
    await expect(guests).toContainText(/Tropical, \d+ °C/);
    const chosen = await shownGround(hosts);
    expect(chosen).not.toEqual(offered);
    expect(await shownGround(guests)).toEqual(chosen);

    // The sides start farther apart, on another map, and the guest sees it.
    const hide = host.getByTestId('coop-mission-hidden');
    await hide.locator('summary').click();
    await hide.getByLabel('Hidden Information').selectOption('contact');
    await expect(hosts).toContainText('The sides start farther apart now');
    await expect(guests).toContainText('The sides start farther apart now');
    await expect(guest.getByTestId('coop-guest-hidden')).toBeVisible();
    const hidden = await shownGround(hosts);
    expect(hidden).not.toEqual(chosen);
    expect(await shownGround(guests)).toEqual(hidden);
    await hide.getByLabel('Hidden Information').selectOption('');
    await expect(hosts).toContainText('The sides start closer together now');
    await expect(guests).toContainText('The sides start closer together now');
    await expect(guest.getByTestId('coop-guest-hidden')).toHaveCount(0);
    expect(await shownGround(hosts)).toEqual(chosen);
    expect(await shownGround(guests)).toEqual(chosen);

    // On a phone the button of the key stands right under the map.
    for (const ground of [hosts, guests]) {
      const button = ground.getByRole('button', { name: 'Key' });
      const under = (await ground.getByTestId(map).boundingBox())!;
      const gap = (await button.boundingBox())!.y - (under.y + under.height);
      expect(gap).toBeGreaterThanOrEqual(0);
      expect(gap).toBeLessThan(40);
      await button.click();
      await expect(ground.getByTestId('legend-zone-opponent')).toHaveText(
        'Enemy Start Row',
      );
      await button.click();
    }

    const asked = host.waitForRequest(
      (sent) =>
        sent.url().endsWith('/api/multiplayer/matches') &&
        sent.method() === 'POST',
    );
    await launchAndWatch(host);
    const { config } = (await asked).postDataJSON();
    expect(groundOf(config.board.hexes)).toEqual(chosen);
    await guest.goto(missionsPath);
    await takeFirstTurn(guest);
    const fought: Parameters<typeof groundOf>[0][] = [];
    for (const text of told)
      JSON.parse(text, (key, value) => {
        if (key === 'hexTerrain') fought.push(value);
        return value;
      });
    expect(fought.length).toBeGreaterThan(0);
    expect(groundOf(fought[0])).toEqual(chosen);
  } finally {
    await Promise.all([host.context().close(), guest.context().close()]);
  }
});

test('a guest learns of a hidden enemy only when the game master reveals it', async ({
  browser,
  request,
}, info) => {
  test.setTimeout(180_000);
  const host = await (await browser.newContext()).newPage();
  const guest = await (await browser.newContext()).newPage();
  const told: string[] = [];
  guest.on('websocket', (socket) =>
    socket.on('framereceived', ({ payload }) => told.push(payload.toString())),
  );
  guest.on('response', (response) => {
    if (/\/api\/(multiplayer|matches|encounters)\b/.test(response.url()))
      response.text().then(
        (text) => told.push(text),
        // A page that moves on drops its answers.
        () => undefined,
      );
  });
  const both = async (page: Page, name: string) => {
    for (const width of [390, 1440]) {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
      await page.screenshot({
        animations: 'disabled',
        path: info.outputPath(`${name}-${width}.png`),
      });
    }
  };
  try {
    const { campaignId, launchPath, missionsPath } =
      await startCoopMissionCampaign(host, guest, request, 'Co-op Hidden');
    await host.goto(`/gameplay/campaigns/${campaignId}/forces`);
    await expect(host.getByLabel('New Force Name')).toBeVisible();
    await offerBattleBesideAlly(host);
    await pickForces(host, guest, launchPath);
    await expect(guest.getByText(ALLY)).toBeVisible();
    await expect(guest.getByTestId('coop-mission-hidden')).toHaveCount(0);
    // Nobody sees far in heavy woods, so the sides start out of sight.
    await host.getByTestId('coop-mission-ground').locator('summary').click();
    await host.getByLabel('Terrain').selectOption('heavy_woods');
    const setting = host.getByTestId('coop-mission-hidden');
    await setting.locator('summary').click();
    await setting.getByRole('combobox').selectOption('identified');
    await expect(setting).toContainText('and rewind the battle');
    await setting.scrollIntoViewIfNeeded();
    await both(host, 'launch');

    const launched = host.waitForResponse(
      (response) =>
        response.url().endsWith('/api/multiplayer/matches') &&
        response.request().method() === 'POST',
    );
    await launchAndWatch(host);
    const { meta } = (await (await launched).json()) as {
      readonly meta: {
        readonly unitBootstrap: readonly {
          readonly unitId: string;
          readonly unitRef: string;
          readonly side: string;
          readonly playedBy?: string;
        }[];
      };
    };
    const enemies = meta.unitBootstrap.filter(({ side }) => side !== 'player');
    expect(enemies.length).toBeGreaterThan(0);
    const token = (page: Page, id: string) =>
      page.getByTestId(`unit-token-${id}`);
    await guest.goto(missionsPath);
    await takeFirstTurn(guest);
    for (const { unitId } of enemies) {
      await expect(token(host, unitId)).toBeVisible();
      await expect(token(guest, unitId)).toHaveCount(0);
    }
    // The employer's 'Mech is on the players' side and hides nothing from them.
    const ally = meta.unitBootstrap.find(({ playedBy }) => playedBy)!.unitId;
    for (const page of [host, guest])
      await expect(token(page, ally)).toBeVisible();
    const own = meta.unitBootstrap
      .filter(({ side }) => side === 'player')
      .map(({ unitRef }) => unitRef);
    const said = told.join('\n');
    expect(said).toContain('fog_view_updated');
    for (const { unitId, unitRef } of enemies) {
      expect(said).not.toContain(`"${unitId}"`);
      if (!own.includes(unitRef)) expect(said).not.toContain(unitRef);
    }

    const [{ unitId }] = enemies;
    await openGameMasterTools(host);
    const row = host.getByTestId(`reveal-player-${unitId}`);
    await row.locator('summary').click();
    await both(host, 'reveal');
    await row.getByRole('button', { name: 'Rough Condition' }).click();
    await expect(token(guest, unitId)).toBeVisible({ timeout: 15_000 });
    for (const other of enemies.slice(1))
      await expect(token(guest, other.unitId)).toHaveCount(0);
    await both(guest, 'revealed');

    // A host who deploys nothing may also correct a value. The ally is a 'Mech;
    // the enemy can be a vehicle, which has no heat.
    const form = host.getByTestId('networked-gm-correction');
    await openGameMasterTools(host);
    await form
      .getByRole('button', { name: 'Correct a Value', exact: true })
      .click();
    await chooseBattleValue(form.getByLabel('Correction', { exact: true }), {
      label: 'Heat or Ammo',
    });
    await chooseBattleValue(form.getByLabel('Unit', { exact: true }), ally);
    await form.getByLabel('Heat', { exact: true }).fill('3');
    await form.getByTestId('gm-correction-apply').click();
    await expect(form.getByTestId('gm-correction-status')).toHaveText(
      'Corrected. Each side is told only what it may know.',
    );

    // Both come back to the same picture, and the host ends the battle.
    await Promise.all([host.reload(), guest.reload()]);
    await expect(token(guest, unitId)).toBeVisible({ timeout: 30_000 });
    await expect(token(guest, ally)).toBeVisible();
    for (const each of enemies)
      await expect(token(host, each.unitId)).toBeVisible({ timeout: 30_000 });
    await concede(host);
    await expectGuestLoss(guest);
    await host.goto(missionsPath);
    await expect(host.getByText('0 / 1')).toBeVisible({ timeout: 30_000 });
  } finally {
    await Promise.all([host.context().close(), guest.context().close()]);
  }
});
