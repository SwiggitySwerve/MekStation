/**
 * Strict organic campaign contract proof.
 *
 * Browser-drives the first release-signoff segment of the campaign loop:
 * create a campaign through the wizard, build a minimal roster, browse the
 * real contract market, accept an offer, and prove the accepted contract
 * survives a route reload. A second journey settles a contract battle without
 * playing it, reviews the result and applies it. A third does so while another
 * window has saved, takes the server's version and applies the result again. A
 * fourth signs a contract far away, travels there and fights only then. A fifth
 * fights with hidden information until an enemy is found. A sixth orders a convoy
 * stopped on a phone, sees the map of the site the offer names and fights on it.
 *
 * @tags @campaign @economy @strict
 */

import { expect, test, type Page } from '@playwright/test';

import { saveCampaignInContext } from './fixtures/campaign';
import { withBrowserDiagnostics } from './helpers/browserDiagnostics';
import {
  advanceDayInUi,
  campaignDateText,
  getCampaignContractSnapshot,
  openDashboard,
  waitForE2EHydration,
} from './helpers/campaignFlow';
import { ALLY, offerBattleBesideAlly } from './helpers/employerBattle';
import { goFirst } from './helpers/gmTwoPlayerTurns';
import { playStep, readHiddenBattle } from './helpers/hiddenBattle';
import { groundOf, shownGround } from './helpers/missionGround';
import { placeOffers } from './helpers/offerPlace';
import { sentText } from './helpers/sentBody';
import {
  battleAdvance,
  phaseLine,
  declineActivation,
} from './helpers/sharedBattle';
import { readCampaignRecord } from './helpers/unloadFlushEvidence';

test.setTimeout(90_000);

async function createCampaignViaWizard(page: Page, units = 1): Promise<string> {
  const campaignName = `E2E Organic Contract ${Date.now()}`;

  await page.goto('/gameplay/campaigns/create');
  await waitForE2EHydration(page);

  await page.getByTestId('campaign-name-input').fill(campaignName);
  await page
    .getByTestId('campaign-description-input')
    .fill('Strict browser proof for campaign contract acceptance.');

  await page.getByTestId('wizard-next-btn').click();
  await expect(page.getByText('Campaign Type')).toBeVisible();

  await page.getByTestId('wizard-next-btn').click();
  await expect(page.getByText('Campaign Preset')).toBeVisible();

  await page.getByTestId('wizard-next-btn').click();
  await expect(page.getByText('Configure Roster')).toBeVisible();
  for (let unit = 0; unit < units; unit += 1) {
    await page.getByTestId('add-unit-light-mech').click();
    await page.getByTestId('add-pilot-btn').click();
    await page
      .getByLabel(/^Assign pilot to /)
      .nth(unit)
      .selectOption({ index: unit + 1 });
  }

  await page.getByTestId('wizard-next-btn').click();
  await expect(page.getByText('Review Campaign')).toBeVisible();

  await page.getByTestId('wizard-submit-btn').click();
  await page.waitForURL(/\/gameplay\/campaigns\/[^/]+$/, {
    timeout: 20_000,
  });
  await expect(page.getByTestId('campaign-dashboard')).toBeVisible({
    timeout: 20_000,
  });
  // Post-#1035 the dashboard roster rehydrates from the server projection and
  // renders the resolved catalog identity, not the wizard's template label.
  // add-unit-light-mech deterministically adds Locust LCT-1V (pinned by
  // CreateCampaignPage.RosterStep.test.tsx).
  await expect(page.getByTestId('roster-unit-card')).toContainText(
    Array(units).fill('Locust LCT-1V'),
  );

  const match = page.url().match(/\/gameplay\/campaigns\/([^/?#]+)/);
  expect(match?.[1]).toBeTruthy();
  return match![1];
}

/**
 * A saved campaign with a signed contract and one battle to fight, beside one
 * of the employer's 'Mechs.
 */
async function contractWithBattle(
  page: Page,
  strengthPercent?: number,
): Promise<{ campaignId: string; missions: string }> {
  const campaignId = await createCampaignViaWizard(page);
  const missions = `/gameplay/campaigns/${campaignId}/missions`;
  await page.goto(`/gameplay/campaigns/${campaignId}/contract-market`);
  const accept = page.locator('[data-testid^="offer-accept-"]').first();
  await expect(accept).toBeVisible();
  await placeOffers(page);
  await accept.click();

  await offerBattleBesideAlly(page, strengthPercent);
  await saveCampaignInContext(page);
  return { campaignId, missions };
}

async function settleBattle(page: Page): Promise<void> {
  await page.getByTestId('contract-battle-settle-e2e-battle').click();
  await expect(page.getByText('Units to Send')).toBeVisible();
  await page.getByTestId('contract-battle-settle-confirm').click();
  await page.waitForURL(/\/gameplay\/games\//, { timeout: 60_000 });
}

test.describe('organic campaign contract acceptance', () => {
  test(
    'creates a rostered campaign, accepts a market contract, and reloads the accepted mission',
    { tag: ['@campaign', '@economy', '@strict'] },
    async ({ page }, testInfo) =>
      withBrowserDiagnostics(page, testInfo, async () => {
        const campaignId = await createCampaignViaWizard(page);

        const created = await getCampaignContractSnapshot(page);
        expect(created.campaignId).toBe(campaignId);
        expect(created.rosterUnitNames).toContain('Locust LCT-1V');
        expect(created.rosterPilotNames).toContain('MechWarrior 1');

        await page.getByTestId('operations-queue-link-choose-contract').click();
        await page.waitForURL(
          new RegExp(`/gameplay/campaigns/${campaignId}/contract-market$`),
          { timeout: 20_000 },
        );
        await expect(page.getByTestId('contract-market-grid')).toBeVisible({
          timeout: 20_000,
        });

        const firstOffer = page.locator('[data-testid^="offer-card-"]').first();
        await expect(firstOffer).toBeVisible();
        const offerTestId = await firstOffer.getAttribute('data-testid');
        const offerName = (
          await firstOffer.locator('h3').textContent()
        )?.trim();
        const offerId = offerTestId?.replace(/^offer-card-/, '');
        expect(offerId).toBeTruthy();
        expect(offerName).toBeTruthy();

        await placeOffers(page);
        await saveCampaignInContext(page);

        // The accept is a client-side store mutation riding the 2s debounced
        // auto-save; the later hard navigations reload from the server, and
        // the campaign-authority hydration rules refetch-replace an
        // unvalidated rehydrated cache -- so the accept must be durably
        // PUT before any reload, or it is discarded.
        const acceptSaved = page.waitForResponse(
          (response) =>
            response.request().method() === 'PUT' &&
            response.url().includes(`/api/campaigns/${campaignId}`) &&
            response.ok(),
          { timeout: 30_000 },
        );
        await page.getByTestId(`offer-accept-${offerId}`).click();
        await expect(page.getByTestId(`offer-card-${offerId}`)).toHaveCount(0);
        await acceptSaved;

        const accepted = await getCampaignContractSnapshot(page);
        expect(accepted.missionIds).toContain(offerId);
        expect(accepted.missionNames).toContain(offerName);
        expect(accepted.missionStatuses).toContain('Active');
        expect(accepted.contractMarketOfferIds).not.toContain(offerId);

        await page.goto(`/gameplay/campaigns/${campaignId}/missions`);
        await expect(page.getByTestId(`mission-card-${offerId}`)).toContainText(
          offerName!,
          {
            timeout: 20_000,
          },
        );
        await expect(
          page.getByTestId(`mission-status-${offerId}`),
        ).toContainText('Active');
        await expect(page.getByText(offerName!)).toBeVisible({
          timeout: 20_000,
        });

        await page.reload();
        await waitForE2EHydration(page);
        await expect(page.getByTestId(`mission-card-${offerId}`)).toContainText(
          offerName!,
          {
            timeout: 20_000,
          },
        );
        await expect(
          page.getByTestId(`mission-status-${offerId}`),
        ).toContainText('Active');
        await expect(page.getByText(offerName!)).toBeVisible({
          timeout: 20_000,
        });

        const reloaded = await getCampaignContractSnapshot(page);
        expect(reloaded.campaignId).toBe(campaignId);
        expect(reloaded.missionIds).toContain(offerId);
        expect(reloaded.missionNames).toContain(offerName);
        expect(reloaded.contractMarketOfferIds).not.toContain(offerId);

        await page.goto(
          `/gameplay/campaigns/${campaignId}/missions/${offerId}/launch`,
        );
        await waitForE2EHydration(page);
        await expect(page.getByTestId('launch-mission-direct')).toBeVisible({
          timeout: 20_000,
        });
        await page.getByTestId('launch-mission-direct').click();
        await page.waitForURL(
          (url) =>
            url.pathname.startsWith('/gameplay/encounters/') &&
            url.searchParams.get('campaignId') === campaignId &&
            url.searchParams.get('missionId') === offerId,
          { timeout: 30_000 },
        );
        await expect(page.getByTestId('pre-battle-page')).toBeVisible({
          timeout: 20_000,
        });
        await expect(page.getByTestId('auto-resolve-btn')).toBeEnabled({
          timeout: 20_000,
        });

        const encounterId = page
          .url()
          .match(/\/gameplay\/encounters\/([^/?#]+)/)?.[1];
        expect(encounterId).toBeTruthy();
        expect(encounterId).not.toBe(offerId);

        const materialized = await getCampaignContractSnapshot(page);
        expect(materialized.missionScenarioIds).toContain(encounterId);

        const persistedEncounterResponse = await page.request.get(
          `/api/encounters/${encounterId}`,
        );
        expect(persistedEncounterResponse.ok()).toBeTruthy();
        const persistedEncounter =
          (await persistedEncounterResponse.json()) as {
            readonly encounter?: {
              readonly playerForce?: { readonly forceId?: string };
            };
          };
        const playerForceId =
          persistedEncounter.encounter?.playerForce?.forceId;
        expect(playerForceId).toBeTruthy();
        const deletePlayerForceResponse = await page.request.delete(
          `/api/forces/${playerForceId}`,
        );
        expect(deletePlayerForceResponse.ok()).toBeTruthy();
        const invalidValidationResponse = await page.request.get(
          `/api/encounters/${encounterId}/validate`,
        );
        expect(invalidValidationResponse.ok()).toBeTruthy();
        await expect(invalidValidationResponse.json()).resolves.toMatchObject({
          validation: {
            valid: false,
            errors: expect.arrayContaining(['Player force must be selected']),
          },
        });

        await page.goto(
          `/gameplay/campaigns/${campaignId}/missions/${offerId}/launch`,
        );
        await waitForE2EHydration(page);
        const reloadedFromAuthority = await page.evaluate(async (id) => {
          type StoreApi = {
            getState: () => {
              loadCampaign?: (campaignId: string) => Promise<boolean>;
            };
          };
          type ExposedStore = StoreApi | (() => StoreApi);
          const rawStore = (
            window as unknown as {
              __ZUSTAND_STORES__?: { campaignPersistence?: ExposedStore };
            }
          ).__ZUSTAND_STORES__?.campaignPersistence;
          if (!rawStore) {
            throw new Error('Campaign persistence E2E store is not exposed');
          }
          const store = 'getState' in rawStore ? rawStore : rawStore();
          const loadCampaign = store.getState().loadCampaign;
          if (!loadCampaign) {
            throw new Error(
              'Campaign persistence E2E store cannot reload campaigns',
            );
          }
          return loadCampaign(id);
        }, campaignId);
        expect(reloadedFromAuthority).toBe(true);
        await page.getByTestId('launch-mission-direct').click();
        await page.waitForURL(
          (url) =>
            url.pathname.startsWith('/gameplay/encounters/') &&
            url.searchParams.get('campaignId') === campaignId &&
            url.searchParams.get('missionId') === offerId &&
            !url.pathname.includes(encounterId!),
          { timeout: 30_000 },
        );

        const replacementEncounterId = page
          .url()
          .match(/\/gameplay\/encounters\/([^/?#]+)/)?.[1];
        expect(replacementEncounterId).toBeTruthy();
        expect(replacementEncounterId).not.toBe(encounterId);
        await expect(page.getByTestId('auto-resolve-btn')).toBeEnabled({
          timeout: 20_000,
        });

        const replacementValidationResponse = await page.request.get(
          `/api/encounters/${replacementEncounterId}/validate`,
        );
        expect(replacementValidationResponse.ok()).toBeTruthy();
        await expect(
          replacementValidationResponse.json(),
        ).resolves.toMatchObject({
          validation: { valid: true, errors: [] },
        });
        const repaired = await getCampaignContractSnapshot(page);
        expect(repaired.missionScenarioIds.slice(0, 2)).toEqual([
          replacementEncounterId,
          encounterId,
        ]);
      }),
  );

  test(
    'settles a battle without playing it and changes nothing until the result is applied',
    { tag: ['@campaign', '@strict'] },
    async ({ page }) => {
      const { missions } = await contractWithBattle(page);

      await page.goto(missions);
      await expect(page.getByText(ALLY)).toBeVisible();
      await settleBattle(page);

      // The result waits: the contract still counts no battle.
      const record = page
        .locator('dt', { hasText: 'Battles Won / Lost' })
        .locator('xpath=following-sibling::dd');
      const review = page.getByRole('link', { name: 'Review Result' });
      await page.goto(missions);
      await expect(record).toHaveText('0 / 0');
      await review.click();
      await expect(page.getByTestId('settlement-preview-note')).toBeVisible();
      await page.getByTestId('apply-outcome-cta').click();
      await page.waitForURL(/\/gameplay\/campaigns\//);

      await page.goto(missions);
      await page.reload();
      await expect(record).toBeVisible();
      await expect(review).toHaveCount(0);
      await expect(
        page.getByTestId('contract-battle-settle-e2e-battle'),
      ).toHaveCount(0);
      await expect(page.getByText('Standup', { exact: true })).toHaveCount(0);
    },
  );

  test(
    'fights beside a unit of the employer that the computer plays',
    { tag: ['@campaign', '@strict'] },
    async ({ page }) => {
      // A lone light enemy can fall to the Griffin before the second round.
      const { missions } = await contractWithBattle(page, 300);

      await page.goto(missions);
      await page.locator('[data-testid^="mission-launch-"]').click();
      await expect(page.getByText(ALLY)).toBeVisible();
      await page.getByTestId('launch-mission-direct').click();
      await page.waitForURL(/\/gameplay\/encounters\//, { timeout: 30_000 });
      // The contract sets the objective.
      await expect(page.getByTestId('victory-condition-select')).toBeDisabled();
      const listed = page.getByTestId('ally-row');
      await expect(listed).toContainText('Griffin GRF-1N');
      await expect(listed).toContainText('Employer, played by the computer');
      await page.getByTestId('play-manually-btn').click();
      await page.waitForURL(/\/gameplay\/games\//, { timeout: 30_000 });

      await page.getByTestId('compact-focus').click();
      await expect(
        page.getByRole('button', {
          name: /^Focus on Griffin GRF-1N, played by the computer, /,
        }),
      ).toContainText('Griffin (AI)');
      await page.keyboard.press('Escape');
      const ally = page.getByRole('group', { name: /^Unit Griffin GRF-1N;/ });
      const start = (await ally.getAttribute('aria-label'))!;
      expect(start).toContain('position');
      // Passing whatever is asked ends the round, and the Griffin has moved.
      const choices = goFirst(page)
        .or(declineActivation(page))
        .or(battleAdvance(page));
      await expect(async () => {
        const status = await phaseLine(page);
        if (!/^Round 2 /.test(status))
          await choices.first().click({ timeout: 1_000 });
        expect(status).toMatch(/^Round 2 /);
      }).toPass({ timeout: 60_000, intervals: [100] });
      await expect(ally).not.toHaveAttribute('aria-label', start);
    },
  );

  test(
    'fights with hidden information until an enemy is found',
    { tag: ['@campaign', '@strict'] },
    async ({ page }) => {
      const { missions } = await contractWithBattle(page, 300);
      await page.goto(missions);
      await page.locator('[data-testid^="mission-launch-"]').click();
      await page.getByTestId('launch-mission-direct').click();
      await page.waitForURL(/\/gameplay\/encounters\//, { timeout: 30_000 });

      // The choice is off, and once made it stays with the battle.
      const choice = page.getByLabel('Hidden Information', { exact: true });
      await expect(choice).toHaveValue('');
      await choice.selectOption('exact');
      await expect(page.getByText(/An enemy shows once/)).toBeVisible();
      const play = page.getByTestId('play-manually-btn');
      await expect(play).toBeEnabled();
      await page.reload();
      await expect(choice).toHaveValue('exact');
      await play.click();
      await page.waitForURL(/\/gameplay\/games\//, { timeout: 30_000 });

      const nobodyFound = async () => {
        await expect(page.locator('[data-battle-root]')).toBeVisible();
        await page.waitForFunction(
          () =>
            !!window.__ZUSTAND_STORES__?.gameplay.getState().interactiveSession,
        );
        const { contacts, detail, enemies, units } =
          await readHiddenBattle(page);
        expect(detail).toBe('exact');
        // The own Locust and the employer's Griffin.
        expect(units).toHaveLength(2);
        expect(enemies).toBe(0);
        expect(contacts).toEqual([]);
      };
      await nobodyFound();
      await page.reload();
      await nobodyFound();

      await expect(async () => {
        await playStep(page);
        const { contacts } = await readHiddenBattle(page);
        expect(contacts.some(({ seen }) => seen)).toBe(true);
      }).toPass({ intervals: [50], timeout: 60_000 });
      const { enemies } = await readHiddenBattle(page);
      expect(enemies).toBeGreaterThan(0);
    },
  );

  test(
    'fights a battle on the ground its offer names, also after a reload',
    { tag: ['@campaign', '@strict'] },
    async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      const campaignId = await createCampaignViaWizard(page, 2);
      await page.goto(`/gameplay/campaigns/${campaignId}/contract-market`);
      const accept = page.locator('[data-testid^="offer-accept-"]').first();
      await expect(accept).toBeVisible();
      await placeOffers(page);
      await accept.click();
      await saveCampaignInContext(page);

      // A new campaign has Planet Maps, and a convoy needs no dice to be offered.
      await page.goto(`/gameplay/campaigns/${campaignId}/missions`);
      await page.locator('[data-testid^="contract-interdict-"]').click();
      await page.getByTestId('contract-interdict-confirm').click();
      const offer = page.locator('[data-testid^="contract-battle-scn-"]');
      await expect(offer).toContainText(
        /(Plain|Hills|Mountains|Valley|Canyon|Coast|Islands)/,
      );
      await saveCampaignInContext(page);

      await page.locator('[data-testid^="mission-launch-"]').click();
      // The map is on the page before the launch, a tap from the goal.
      const site = page.getByTestId('mission-site');
      const map = site.getByTestId('deployment-zone-svg');
      await expect(map).toBeVisible();
      await expect(site).toContainText('Set by the contract.');
      await page.getByRole('link', { name: 'See the Map' }).click();
      await expect(map).toBeInViewport();
      const second = page
        .getByTestId('mission-readiness-panel')
        .getByRole('checkbox')
        .nth(1);
      await second.uncheck();
      await expect(page.getByText('1 / 2')).toBeVisible();
      await second.check();
      await expect(page.getByText('2 / 2')).toBeVisible();
      await expect(page.getByTestId('launch-waiting-for-map')).toHaveCount(0);
      const seen = await shownGround(site);
      const launchPage = page.url();
      await page.getByTestId('launch-mission-direct').click();
      await page.waitForURL(/\/gameplay\/encounters\//, { timeout: 30_000 });
      const encounterId = page.url().match(/encounters\/([^/?#]+)/)![1];
      const { encounter } = await (
        await page.request.get(`/api/encounters/${encounterId}`)
      ).json();
      const { board, origin } = encounter.mapConfig;
      expect(board.hexes.length).toBeGreaterThan(0);
      expect(origin.recipe.radius).toBe(board.radius);
      expect(groundOf(board.hexes)).toEqual(seen);

      // Back before the battle, the page shows the encounter's own map, which
      // the player can have edited.
      const edited = {
        ...board,
        name: 'My Own Hill',
        hexes: board.hexes.map((hex: object, at: number) =>
          at === 0 ? { ...hex, features: [{ type: 'rubble', level: 1 }] } : hex,
        ),
      };
      const saved = await page.request.patch(`/api/encounters/${encounterId}`, {
        data: { mapConfig: { ...encounter.mapConfig, board: edited } },
      });
      expect(saved.ok()).toBe(true);
      const prebattle = page.url();
      await page.goto(launchPage);
      await expect(site).toContainText('My Own Hill');
      await expect(site).toContainText('its map is kept');
      expect(await shownGround(site)).toEqual(groundOf(edited.hexes));
      await page.getByTestId('launch-mission-direct').click();
      await page.waitForURL(prebattle, { timeout: 30_000 });
      board.hexes = edited.hexes;

      await page.getByTestId('play-manually-btn').click();
      await page.waitForURL(/\/gameplay\/games\//, { timeout: 30_000 });
      type Hex = {
        coordinate: { q: number; r: number };
        elevation: number;
        features: { type: string }[];
      };
      const ground = (hexes: readonly Hex[]) =>
        hexes
          .map(({ coordinate: { q, r }, elevation, features }) => {
            const on = features
              .map(({ type }) => type)
              .filter((type) => type !== 'clear')
              .sort();
            return `${q},${r} ${elevation} ${on.join(' ')}`;
          })
          .filter((hex) => !hex.endsWith(' 0 '))
          .sort();
      const fought = async () => {
        await expect(page.locator('[data-battle-root]')).toBeVisible();
        await page.waitForFunction(
          () => !!window.__ZUSTAND_STORES__?.gameplay.getState().session,
        );
        const hexes = await page.evaluate(() => {
          const { session } = window.__ZUSTAND_STORES__!.gameplay.getState();
          const first = session!.events.find(
            ({ payload }) => 'hexTerrain' in payload,
          )!.payload as { hexTerrain?: unknown };
          return first.hexTerrain;
        });
        return ground(hexes as Hex[]);
      };
      expect(await fought()).toEqual(ground(board.hexes));
      await page.reload();
      expect(await fought()).toEqual(ground(board.hexes));
    },
  );

  test(
    'a contract signed far away has no battle until the company is there',
    { tag: ['@campaign', '@starmap', '@strict'] },
    async ({ page }) => {
      const campaignId = await createCampaignViaWizard(page);
      const missions = `/gameplay/campaigns/${campaignId}/missions`;
      await page.goto(`/gameplay/campaigns/${campaignId}/contract-market`);
      const accept = page.locator('[data-testid^="offer-accept-"]').first();
      await expect(accept).toBeVisible();
      await placeOffers(page, 'Dieron');
      // The offer tells before the player signs.
      await expect(
        page.locator('[data-testid^="offer-start-"]').first(),
      ).toHaveText(/^18 days of travel, starts \d/);
      const id = (await accept.getAttribute('data-testid'))!.replace(
        'offer-accept-',
        '',
      );
      await accept.click();
      await expect(page.getByTestId(`offer-card-${id}`)).toHaveCount(0);
      await saveCampaignInContext(page);

      const status = page.getByTestId(`mission-status-${id}`);
      const launch = page.getByTestId(`mission-launch-${id}`);
      await page.goto(missions);
      await expect(status).toHaveText('Not Started');
      await expect(page.getByTestId(`contract-start-${id}`)).toContainText(
        'Dieron is 18 days of travel away.',
      );
      await expect(launch).toHaveCount(0);
      // The launch page refuses it too.
      await page.goto(`${missions}/${id}/launch`);
      await expect(
        page.getByText('This contract has not started.').first(),
      ).toBeVisible({ timeout: 20_000 });
      await expect(page.getByTestId('launch-mission-direct')).toBeDisabled();

      await page.goto(missions);
      await page.getByRole('link', { name: 'Open the Star Map' }).click();
      const search = page.getByRole('combobox', { name: 'Destination' });
      await search.fill('Dieron');
      await page.getByRole('option', { name: 'Dieron' }).first().click();
      await expect(page.getByTestId('starmap-elapsed-days')).toContainText(
        '18 days',
      );
      await page.getByTestId('starmap-travel-btn').click();
      await expect(page.getByTestId('starmap-current-system')).toContainText(
        'Dieron',
      );
      await saveCampaignInContext(page);

      await page.goto(missions);
      await expect(status).toHaveText('Active');
      await launch.click();
      await page.getByTestId('launch-mission-direct').click();
      await page.waitForURL(/\/gameplay\/encounters\//, { timeout: 30_000 });
      await expect(page.getByTestId('auto-resolve-btn')).toBeEnabled({
        timeout: 20_000,
      });
    },
  );

  test.describe('beside another window', () => {
    test.use({ serviceWorkers: 'block' });

    test(
      'a battle only this browser counted waits again after Use Server Version and counts once',
      { tag: ['@campaign', '@strict'] },
      async ({ page, browser, baseURL }) => {
        const { campaignId, missions } = await contractWithBattle(page);
        const dashboard = `/gameplay/campaigns/${campaignId}`;
        const server = async () => {
          const response = await page.request.get(
            `/api/campaigns/${campaignId}`,
            { headers: { 'X-MekStation-Lifecycle-Rules': '3' } },
          );
          expect(response.status()).toBe(200);
          return readCampaignRecord(await response.json());
        };
        const battles = async () => {
          const { body } = await server();
          return {
            waiting:
              (body.pendingBattleOutcomes as unknown[] | undefined) ?? [],
            counted: (body.processedBattleIds as string[] | undefined) ?? [],
          };
        };
        await page.goto(missions);
        await expect(
          page.getByTestId('contract-battle-settle-e2e-battle'),
        ).toBeVisible();

        // The save that carries the battle's result is held on its way.
        let arrived!: () => void;
        let letGo!: () => void;
        const held = new Promise<void>((resolve) => (arrived = resolve));
        const gate = new Promise<void>((resolve) => (letGo = resolve));
        await page.route(`**/api/campaigns/${campaignId}`, async (route) => {
          const sent = route.request();
          if (
            sent.method() === 'PUT' &&
            sentText(sent)?.includes('"pendingBattleOutcomes":[{')
          ) {
            arrived();
            await gate;
          }
          await route.continue();
        });
        const settled = settleBattle(page);
        await held;

        // Another window saves a day first, so the server refuses the result.
        const other = await browser.newContext({
          baseURL,
          serviceWorkers: 'block',
        });
        let serverDate: string;
        try {
          const writer = await other.newPage();
          await openDashboard(writer, campaignId);
          serverDate = await advanceDayInUi(writer);
          await saveCampaignInContext(writer);
        } finally {
          await other.close();
        }
        const moved = await server();

        // Count the battle here all the same.
        letGo();
        await settled;
        const matchId = new URL(page.url()).pathname.split('/')[3];
        const review = page.getByRole('link', { name: 'Review Result' });
        await page.goto(missions);
        await review.click();
        await page.getByTestId('apply-outcome-cta').click();
        await page.waitForURL(/\/gameplay\/campaigns\//);

        await page.goto(missions);
        await expect(page.getByText('Battles Won / Lost')).toBeVisible();
        await expect(review).toHaveCount(0);

        await page.goto(dashboard);
        const kept = page.getByTestId('campaign-conflict-kept-battles');
        await expect(kept).toContainText(
          'Only this browser has the result of 1 battle. Use Server Version keeps it',
        );
        expect(await server()).toEqual(moved);

        await page.getByRole('button', { name: 'Use Server Version' }).click();
        await page.getByTestId('campaign-conflict-confirm-server-btn').click();
        await expect.poll(() => campaignDateText(page)).toBe(serverDate);
        await expect(kept).toBeHidden();
        await expect
          .poll(async () => (await battles()).waiting, { timeout: 20_000 })
          .toHaveLength(1);
        expect(await battles()).toEqual({
          waiting: [expect.objectContaining({ matchId })],
          counted: [],
        });

        // It waits on the server's version, over a reload too.
        const record = page
          .locator('dt', { hasText: 'Battles Won / Lost' })
          .locator('xpath=following-sibling::dd');
        await page.goto(missions);
        await page.reload();
        await expect(record).toHaveText('0 / 0');
        await expect(review).toHaveCount(1);
        await review.click();
        await page.getByTestId('apply-outcome-cta').click();
        await page.waitForURL(/\/gameplay\/campaigns\//);
        await expect.poll(battles, { timeout: 20_000 }).toEqual({
          waiting: [],
          counted: [matchId],
        });

        await page.goto(missions);
        await page.reload();
        await expect(record).toBeVisible();
        await expect(review).toHaveCount(0);
        expect((await battles()).counted).toEqual([matchId]);
      },
    );
  });
});
