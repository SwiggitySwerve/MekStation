/**
 * W6 Group 4 — Loans + Interest subsystem write-flow validation
 *
 * Drives the full take-loan write flow at /gameplay/campaigns/[id]/finances:
 * renders the take-loan form (the original render assertion), fills the
 * principal, submits, and hard-asserts the observable effects of
 * `campaignCommandActions.takeLoan`:
 *   - a `loan-row-*` renders (UI proof the submit applied)
 *   - the campaign balance is credited by exactly the entered principal
 *   - a `loan_disbursement` transaction posts for the principal
 *   - the appended loan carries a fixed positive `dailyRepayment`
 *
 * An overdue loan is defaulted on: the lender takes a unit and parts, once.
 *
 * Two more ways money moves, each read from the server and again after a
 * reload: a loan paid back over Advance Week and Advance Month, and a ransom
 * taken for a prisoner and one paid for a captured pilot.
 *
 * Store reads go through `e2e/helpers/store.ts` over the exposed campaign
 * store — never a private store write (spec: Subsystem Tag Taxonomy).
 */

import { test, expect } from '@playwright/test';

import {
  createTestCampaign,
  deleteCampaign,
  saveCampaignInContext,
  savedCampaign,
} from './fixtures/campaign';
import { ATLAS_AS7_D_E2E_UNIT_ID as UNIT_ID } from './fixtures/campaignUnits';
import { seedCampaignWithRoster } from './helpers/campaignSeeders';
import { waitForCampaignStoreExposure } from './helpers/gmLedger';
import { gotoWithRetry } from './helpers/navigation';
import { getStoreState } from './helpers/store';

test.setTimeout(120_000);

/** Principal driven through the form — asserted exactly on the balance. */
const LOAN_PRINCIPAL = 250_000;

/** Serialized (page-evaluate) view of the campaign store's finances slice. */
interface ICampaignFinancesState {
  readonly campaign: {
    readonly finances: {
      readonly balance: { readonly cents: number };
      readonly transactions: ReadonlyArray<{
        readonly type: string;
        readonly amount: { readonly cents: number };
      }>;
    };
    readonly loans?: ReadonlyArray<{
      readonly id: string;
      readonly principal: number;
      readonly dailyRepayment: number;
    }>;
  } | null;
}

test.describe(
  'Wave 6.1.C — Loans subsystem',
  { tag: ['@subsystem:economy'] },
  () => {
    test('take-loan write flow credits the balance and records the loan', async ({
      page,
    }) => {
      await page.goto('/gameplay/campaigns');
      await page.waitForLoadState('domcontentloaded');

      const campaignId = await createTestCampaign(page, {
        name: 'Subsystem Loans',
      });

      try {
        await gotoWithRetry(page, `/gameplay/campaigns/${campaignId}/finances`);

        const form = page.getByTestId('take-loan-form');
        await expect(form, 'take-loan form SHALL render').toBeVisible({
          timeout: 10_000,
        });

        const before = await getStoreState<ICampaignFinancesState>(
          page,
          'campaign',
        );
        expect(
          before.campaign,
          'campaign SHALL be loaded before the loan',
        ).not.toBeNull();
        const balanceBefore = before.campaign!.finances.balance.cents;
        const loansBefore = before.campaign!.loans?.length ?? 0;

        await page
          .getByTestId('loan-input-principal')
          .fill(String(LOAN_PRINCIPAL));
        // This company owns nothing, so no lender gives it a C-bill.
        await expect(page.getByTestId('loan-most')).toContainText(
          'you can borrow up to 0 C-bills',
        );
        await expect(page.getByTestId('loan-submit')).toBeDisabled();
        await page.getByTestId('loan-without-limits').check();
        await page.getByTestId('loan-submit').click();

        await expect(
          page.locator('[data-testid^="loan-row-"]').first(),
          'a loan row SHALL render after submit',
        ).toBeVisible({ timeout: 10_000 });

        const after = await getStoreState<ICampaignFinancesState>(
          page,
          'campaign',
        );
        const balanceAfter = after.campaign!.finances.balance.cents;
        expect(
          balanceAfter - balanceBefore,
          'balance SHALL be credited by exactly the principal',
        ).toBe(LOAN_PRINCIPAL * 100);

        const loans = after.campaign!.loans ?? [];
        expect(loans.length, 'exactly one loan SHALL be appended').toBe(
          loansBefore + 1,
        );
        const loan = loans[loans.length - 1];
        expect(loan.principal, 'the loan SHALL record the principal').toBe(
          LOAN_PRINCIPAL,
        );
        expect(
          loan.dailyRepayment,
          'dailyRepayment SHALL be fixed positive at creation',
        ).toBeGreaterThan(0);

        const disbursements = after.campaign!.finances.transactions.filter(
          (tx) => tx.type === 'loan_disbursement',
        );
        expect(
          disbursements.length,
          'a LoanDisbursement transaction SHALL post',
        ).toBeGreaterThan(0);
        expect(
          disbursements[disbursements.length - 1].amount.cents,
          'the disbursement SHALL carry the principal',
        ).toBe(LOAN_PRINCIPAL * 100);
      } finally {
        await deleteCampaign(page, campaignId);
      }
    });

    test('Advance Week and Advance Month pay the loan back day by day', async ({
      page,
    }) => {
      await page.goto('/gameplay/campaigns');
      const id = await createTestCampaign(page, {
        name: 'Borrowed Time',
        persist: true,
      });
      const finances = `/gameplay/campaigns/${id}/finances`;
      await gotoWithRetry(page, finances);
      await page
        .getByTestId('loan-input-principal')
        .fill(String(LOAN_PRINCIPAL));
      await page.getByTestId('loan-without-limits').check();
      await page.getByTestId('loan-submit').click();
      const loansOnServer = async () =>
        ((await savedCampaign(page, id)).loans ?? []) as readonly unknown[];
      await expect.poll(async () => (await loansOnServer()).length).toBe(1);
      const start = await savedCampaign(page, id);

      await page.reload();
      await expect(page.locator('[data-testid^="loan-row-"]')).toHaveCount(1);

      const payments = async () =>
        (await savedCampaign(page, id)).finances.transactions.filter(
          ({ type }) => type === 'loan_payment',
        ).length;
      const dayOnServer = async () =>
        (await savedCampaign(page, id)).currentDate.slice(0, 10);
      const later = (days: number): string => {
        const date = new Date(start.currentDate);
        date.setUTCDate(date.getUTCDate() + days);
        return date.toISOString().slice(0, 10);
      };
      await page.goto(`/gameplay/campaigns/${id}`);
      await page.getByTestId('advance-week-btn').click();
      await expect.poll(dayOnServer, { timeout: 30_000 }).toBe(later(7));
      expect(await payments()).toBe(7);
      await page.getByTestId('advance-month-btn').click();
      await expect.poll(dayOnServer, { timeout: 60_000 }).toBe(later(37));
      expect(await payments()).toBe(37);

      const end = await savedCampaign(page, id);
      await page.reload();
      await expect(
        page.getByTestId('day-advance-current-date'),
      ).toHaveAttribute('datetime', new RegExp(later(37)));
      expect(await savedCampaign(page, id)).toEqual(end);
    });

    test('an overdue loan is defaulted on with a unit and parts, once', async ({
      page,
    }) => {
      await page.goto('/gameplay/campaigns');
      await waitForCampaignStoreExposure(page);
      const { campaignId: id } = await seedCampaignWithRoster(page, {
        name: 'Broken Promise',
      });
      await page.evaluate((unitId) => {
        type Store = {
          getState: () => Record<string, any>;
          setState: (state: Record<string, unknown>) => void;
        };
        const { campaign, campaignRoster } = (
          window as unknown as {
            __ZUSTAND_STORES__: Record<'campaign' | 'campaignRoster', Store>;
          }
        ).__ZUSTAND_STORES__;
        campaignRoster.setState({
          pilots: [
            {
              pilotId: 'driver',
              pilotName: 'Ada Voss',
              primaryRole: 'Pilot',
              status: 'active',
              wounds: 0,
              recoveryTime: 0,
              xp: 0,
              campaignXpEarned: 0,
              campaignKills: 0,
              campaignMissions: 0,
              rankIndex: 0,
              hireDate: new Date('3024-01-01T00:00:00.000Z'),
            },
          ],
        });
        campaignRoster.getState().assignPilot(unitId, 'driver');
        campaign.getState().updateCampaign({
          unitMaxStates: {
            [unitId]: {
              unitId,
              maxArmorPerLocation: {},
              maxStructurePerLocation: {},
              maxAmmoPerBin: {},
              newPrice: { cBills: 9_626_000 },
            },
          },
          partsInventory: [
            {
              partId: 'medium-laser',
              partName: 'Medium Laser',
              quantity: 6,
            },
          ],
          loans: [
            {
              id: 'loan-overdue',
              principal: 8_000_000,
              interestRate: 0.1,
              termDays: 365,
              // More than the 2,500,000 the company has.
              dailyRepayment: 2_600_000,
              remainingBalance: 5_200_000,
              takenOnDate: '3024-06-01',
              status: 'active',
              overdue: true,
              collateral: 4_850_000,
            },
          ],
        });
      }, UNIT_ID);
      await saveCampaignInContext(page);

      const finances = `/gameplay/campaigns/${id}/finances`;
      await gotoWithRetry(page, finances);
      const open = page.getByTestId('loan-default-loan-overdue');
      await open.click();
      const dialog = page.getByTestId('loan-default');
      await expect(page.getByTestId('loan-default-hand-over')).toBeDisabled();
      await dialog.getByLabel(/^Atlas/).check();
      await dialog.getByLabel(/^Medium Laser/).fill('4');
      await page.getByTestId('loan-default-hand-over').click();
      await expect(page.getByTestId('loan-default-list')).toContainText(
        '4 × Medium Laser',
      );
      await page.getByTestId('loan-default-confirm').click();
      await expect(dialog).toHaveCount(0);
      await expect(open).toHaveCount(0);

      const loan = async () =>
        ((await savedCampaign(page, id)).loans as readonly unknown[])[0];
      await expect
        .poll(loan)
        .toMatchObject({ status: 'defaulted', remainingBalance: 0 });
      await page.reload();
      await expect(page.getByTestId('finances-balance')).toContainText(
        '2,500,000',
      );
      await expect(open).toHaveCount(0);
      const saved = (await savedCampaign(page, id)) as unknown as {
        readonly rosterProjection: {
          readonly units: readonly unknown[];
          readonly pilots: readonly { readonly assignedUnitId?: string }[];
        };
        readonly partsInventory: readonly { readonly quantity: number }[];
      };
      expect(saved.rosterProjection.units).toEqual([]);
      expect(saved.rosterProjection.pilots).toHaveLength(1);
      expect(saved.rosterProjection.pilots[0].assignedUnitId).toBeUndefined();
      expect(saved.partsInventory).toMatchObject([{ quantity: 2 }]);
      await page.goto(`/gameplay/campaigns/${id}/log`);
      await expect(
        page.getByText(/8,000,000 C-bills: handed over Atlas/),
      ).toBeVisible();
    });

    test('a ransom taken and a ransom paid are each counted once, also after a reload', async ({
      page,
    }) => {
      await page.goto('/gameplay/campaigns');
      const id = await createTestCampaign(page, {
        name: 'Fair Exchange',
        cBills: 1_000_000,
      });
      await page.evaluate((campaignId) => {
        type Store = {
          getState: () => Record<string, any>;
          setState: (state: Record<string, unknown>) => void;
        };
        const stores = (
          window as unknown as {
            __ZUSTAND_STORES__: Record<'campaign' | 'campaignRoster', Store>;
          }
        ).__ZUSTAND_STORES__;
        const today = stores.campaign
          .getState()
          .campaign.currentDate.toISOString()
          .slice(0, 10);
        stores.campaignRoster.setState({
          campaignId,
          units: [],
          pilots: [
            {
              pilotId: 'captive',
              pilotName: 'Cora Held',
              primaryRole: 'Pilot',
              status: 'mia',
              wounds: 0,
              recoveryTime: 0,
              xp: 0,
              campaignXpEarned: 0,
              campaignKills: 0,
              campaignMissions: 0,
              rankIndex: 0,
              hireDate: new Date('3025-01-01T00:00:00.000Z'),
            },
          ],
          missions: [],
          activeMissionId: null,
          missionCount: 0,
        });
        // The enemy's offer stands only while the contract of its captives runs.
        const contract = {
          id: 'contract-running',
          name: 'Border Watch',
          status: 'Active',
          type: 'mission',
          systemId: 'terra',
          scenarioIds: [],
          description: 'The contract both people were taken on.',
          briefing: '',
          startDate: today,
          createdAt: `${today}T00:00:00.000Z`,
          updatedAt: `${today}T00:00:00.000Z`,
        };
        stores.campaign.getState().updateCampaign({
          missions: new Map([[contract.id, contract]]),
          prisoners: [
            {
              id: 'prisoner',
              name: 'Pell Taken',
              faction: 'Draconis Combine',
              gunnery: 4,
              piloting: 5,
              capturedOn: today,
              matchId: 'match-past',
              contractId: 'contract-running',
              willingToDefect: false,
            },
          ],
          prisonerRansomOffer: {
            prisonerIds: ['prisoner'],
            amount: 60_000,
            offeredOn: today,
          },
          capturedPeople: [
            {
              pilotId: 'captive',
              faction: 'Draconis Combine',
              capturedOn: today,
              contractId: 'contract-running',
            },
          ],
          capturedRansomOffer: {
            pilotIds: ['captive'],
            amount: 45_000,
            offeredOn: today,
          },
        });
      }, id);
      await saveCampaignInContext(page);
      const balance = async () =>
        (await savedCampaign(page, id)).finances.balance;
      const before = await balance();

      await page.goto(`/gameplay/campaigns/${id}/personnel`);
      await page.getByRole('button', { name: 'Accept Ransom' }).click();
      await expect(page.getByTestId('prisoners-card')).toHaveCount(0);
      await page.getByRole('button', { name: 'Pay Ransom' }).click();
      await expect(page.getByTestId('captured-people-card')).toHaveCount(0);
      await expect.poll(balance).toBe(before + 60_000 - 45_000);

      await page.reload();
      await expect(page.getByText('Cora Held').first()).toBeVisible();
      await expect(page.getByTestId('prisoners-card')).toHaveCount(0);
      await expect(page.getByTestId('captured-people-card')).toHaveCount(0);
      const saved = await savedCampaign(page, id);
      expect(saved.finances.balance).toBe(before + 60_000 - 45_000);
      expect(
        saved.finances.transactions.filter(({ description }) =>
          /ransom/i.test(description),
        ),
      ).toHaveLength(2);
      const roster = saved.rosterProjection as {
        readonly pilots: readonly {
          readonly pilotId: string;
          status: string;
        }[];
      };
      expect(roster.pilots).toEqual([
        expect.objectContaining({ pilotId: 'captive', status: 'active' }),
      ]);
    });
  },
);
