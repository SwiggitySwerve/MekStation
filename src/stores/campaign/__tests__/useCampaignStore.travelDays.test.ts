/**
 * A travel day is a campaign day. A committed journey runs every registered
 * day processor once per day, in the day pipeline's order, exactly as
 * Advance Day does; the preview is an estimate and writes nothing.
 */

import type { ICampaignWithCommand } from '@/types/campaign/CampaignCommandExtensions';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';

import { getDayPipeline } from '@/lib/campaign/dayPipeline';
import { registerBuiltinProcessors } from '@/lib/campaign/processors';
import { STANDARD_50_TON_CONFIGURATION } from '@/lib/campaign/refit/__tests__/standardConfiguration.test-helpers';
import { createLoan } from '@/lib/finances/loanService';
import { loadStarMap } from '@/lib/starmap/starMap';
import { campaignDayStores } from '@/stores/campaign/campaignDayStores';
import { usePilotStore } from '@/stores/usePilotStore';
import { AvailabilityRating } from '@/types/campaign/acquisition/acquisitionTypes';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { createGuestCoopSession } from '@/types/campaign/CoopSession';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';
import { TransactionType } from '@/types/campaign/enums/TransactionType';
import { Money } from '@/types/campaign/Money';
import { type IRefitOrder, RefitClass } from '@/types/campaign/Refit';

import { useCampaignRosterStore } from '../useCampaignRosterStore';
import { createCampaignStore } from '../useCampaignStore';

jest.mock('@/components/shared/Toast', () => ({ toast: jest.fn() }));

// 25 January: the shortest journey crosses the 1 February pay day.
const DEPARTURE = new Date('3025-01-25T00:00:00.000Z');
const DESTINATION = 'outreach';
const CAMPAIGN_ID = 'campaign-travel-days';

// Twenty hours at eight a day: the third day of the journey finishes it.
const REFIT: IRefitOrder = {
  id: 'refit-1',
  unitId: 'unit-1',
  targetConfiguration: STANDARD_50_TON_CONFIGURATION,
  targetDesign: {
    unitRef: 'custom-atlas',
    sourceVersion: 1,
    chassis: 'Atlas',
    variant: 'Refit',
    limits: {
      unitId: 'unit-1',
      maxArmorPerLocation: { left_arm: 30 },
      maxStructurePerLocation: { left_arm: 17 },
      maxAmmoPerBin: {},
    },
  },
  refitClass: RefitClass.VariantUpgrade,
  estimatedCost: 1,
  estimatedHours: 20,
  hoursCompleted: 0,
  status: 'in-progress',
  createdAt: DEPARTURE.toISOString(),
};

const BANK_LOAN = createLoan(new Money(120_000), 0.05, 12, DEPARTURE);

const pilot = (
  overrides: Partial<ICampaignRosterEntry>,
): ICampaignRosterEntry => ({
  pilotId: 'pilot-1',
  pilotName: 'Ace',
  status: CampaignPilotStatus.Active,
  wounds: 0,
  recoveryTime: 0,
  xp: 0,
  campaignXpEarned: 0,
  campaignKills: 0,
  campaignMissions: 0,
  hireDate: new Date('3020-01-01T00:00:00.000Z'),
  primaryRole: CampaignPersonnelRole.PILOT,
  rankIndex: 0,
  ...overrides,
});

/**
 * A paid company with one wounded pilot, a part on order, a refit that takes
 * three days, and both kinds of loan.
 */
function company() {
  const store = createCampaignStore();
  store.getState().createCampaign('Travel Days Co.', 'mercenary', {
    startingFunds: 5_000_000,
    useRoleBasedSalaries: true,
    payForSalaries: true,
    useTaxes: true,
    useAcquisitionSystem: true,
  });
  const campaign = store.getState().campaign!;
  const ready: ICampaignWithCommand = {
    ...campaign,
    id: CAMPAIGN_ID,
    currentDate: DEPARTURE,
    currentSystemId: 'terra',
    // Four million above the starting capital is a taxable profit.
    options: {
      ...campaign.options,
      startingFunds: 1_000_000,
      taxFrequency: 'monthly',
      useLoanSystem: true,
      useFoodAndHousing: true,
    },
    finances: {
      ...campaign.finances,
      loans: [BANK_LOAN],
    },
    loans: [
      {
        id: 'daily',
        principal: 100_000,
        interestRate: 0.1,
        termDays: 110,
        takenOnDate: DEPARTURE.toISOString(),
        remainingBalance: 110_000,
        dailyRepayment: 1_000,
        status: 'active',
      },
    ],
    refitOrders: [REFIT],
    shoppingList: {
      items: [
        {
          id: 'req-1',
          partId: 'medium-laser',
          partName: 'Medium Laser',
          quantity: 1,
          availability: AvailabilityRating.C,
          isConsumable: false,
          status: 'in_transit',
          orderedDate: '3025-01-20T00:00:00.000Z',
          deliveryDate: '3025-01-28T00:00:00.000Z',
          attempts: 1,
        },
      ],
    },
  };
  store.setState({ campaign: ready });
  useCampaignRosterStore.getState().initRoster(CAMPAIGN_ID);
  useCampaignRosterStore.getState().addUnit({
    unitId: 'unit-1',
    unitRef: 'atlas-as7-d',
    unitSource: 'canonical',
    unitName: 'Atlas AS7-D',
    chassisVariant: 'AS7-D',
    readiness: 'Ready',
  });
  useCampaignRosterStore.getState().addPilot(pilot({}));
  useCampaignRosterStore.getState().addPilot(
    pilot({
      pilotId: 'pilot-2',
      pilotName: 'Patch',
      status: CampaignPilotStatus.Wounded,
      wounds: 1,
      recoveryTime: 5,
    }),
  );
  return store;
}

function result(store: ReturnType<typeof company>) {
  const campaign: ICampaignWithCommand = store.getState().campaign!;
  return {
    date: campaign.currentDate.toISOString(),
    balance: campaign.finances.balance.amount,
    paid: campaign.finances.transactions
      .filter((tx) => !tx.description.startsWith('Travel fee'))
      .map((tx) => [tx.id, tx.type, tx.amount.amount]),
    deliveries: campaign.shoppingList?.items,
    inventory: campaign.partsInventory,
    roster: useCampaignRosterStore.getState().pilots,
    units: useCampaignRosterStore.getState().units,
    refits: campaign.refitOrders,
    dailyLoan: campaign.loans?.[0].remainingBalance,
    bankLoan: campaign.finances.loans,
  };
}

beforeAll(loadStarMap);

describe('travel days are campaign days', () => {
  beforeEach(() => {
    localStorage.clear();
    usePilotStore.setState({ pilots: [], vaultLoaded: true });
    useCampaignRosterStore.getState().reset();
    registerBuiltinProcessors(campaignDayStores);
    // Every die shows its top face: nobody quits on pay day, and two
    // companies that live the same days roll the same.
    jest.spyOn(Math, 'random').mockReturnValue(0.99);
  });
  afterEach(() => jest.restoreAllMocks());

  it('ends where advancing the same days ends, less the travel fee', () => {
    const travelled = company();
    const preview = travelled.getState().previewTravelToSystem(DESTINATION)!;
    expect(preview.status).toBe('ready');
    expect(travelled.getState().travelToSystem(DESTINATION)).toBe(true);
    const afterTravel = result(travelled);
    expect(travelled.getState().campaign!.currentSystemId).toBe(DESTINATION);

    useCampaignRosterStore.getState().reset();
    const waited = company();
    waited.getState().advanceDays(preview.elapsedDays);
    const afterWaiting = result(waited);

    // The fee also lowers the taxed balance, so money is compared by ledger.
    const untaxed = (paid: typeof afterTravel.paid) =>
      paid.filter(([, type]) => type !== TransactionType.Tax);
    expect(afterTravel.date).toBe(preview.arrivalDate);
    expect(afterTravel.date).toBe(afterWaiting.date);
    expect(untaxed(afterTravel.paid)).toEqual(untaxed(afterWaiting.paid));
    expect(afterTravel.roster).toEqual(afterWaiting.roster);
    expect(afterTravel.deliveries).toEqual(afterWaiting.deliveries);
    expect(afterTravel.units).toEqual(afterWaiting.units);
    expect(afterTravel.refits).toEqual(afterWaiting.refits);
    expect(afterTravel.dailyLoan).toBe(afterWaiting.dailyLoan);
    expect(afterTravel.bankLoan).toEqual(afterWaiting.bankLoan);

    // And those days did the things the old journey skipped.
    // One pay day: each monthly bill once. The daily loan is paid every day
    // and the bank loan on pay day.
    const times = (wanted: TransactionType) =>
      afterTravel.paid.filter(([, type]) => type === wanted).length;
    expect({
      salary: times(TransactionType.Salary),
      food: times(TransactionType.FoodAndHousing),
      tax: times(TransactionType.Tax),
      loans: times(TransactionType.LoanPayment),
    }).toEqual({
      salary: 1,
      food: 1,
      tax: 1,
      loans: preview.elapsedDays + 1,
    });
    expect(afterTravel.dailyLoan).toBe(110_000 - 1_000 * preview.elapsedDays);
    expect(afterTravel.refits).toEqual([
      expect.objectContaining({ status: 'completed', hoursCompleted: 20 }),
    ]);
    expect(afterTravel.units).toEqual([
      expect.objectContaining({
        unitRef: 'custom-atlas',
        unitSource: 'custom',
        unitName: 'Atlas Refit',
      }),
    ]);
    expect(
      afterTravel.roster.find((p) => p.pilotId === 'pilot-2'),
    ).toMatchObject({ recoveryTime: 0, status: CampaignPilotStatus.Active });
    expect(afterTravel.inventory).toHaveLength(1);
  });

  it('runs every processor once per day, in the pipeline order', () => {
    const store = company();
    const days = store
      .getState()
      .previewTravelToSystem(DESTINATION)!.elapsedDays;
    const processDay = jest.spyOn(getDayPipeline(), 'processDay');

    store.getState().travelToSystem(DESTINATION);

    const order = getDayPipeline()
      .getProcessors()
      .map((processor) => processor.id);
    expect(processDay).toHaveBeenCalledTimes(days);
    processDay.mock.results.forEach((call) =>
      expect(
        (call.value as { processorsRun: readonly string[] }).processorsRun,
      ).toEqual(order),
    );
  });

  it('estimates the pay day in the preview and writes nothing', () => {
    const store = company();
    const before = {
      campaign: store.getState().campaign,
      log: store.getState().activityLog,
      roster: useCampaignRosterStore.getState().pilots,
      vault: usePilotStore.getState().pilots,
      cache: JSON.stringify({ ...localStorage }),
    };

    const preview = store.getState().previewTravelToSystem(DESTINATION)!;

    expect(store.getState().campaign).toBe(before.campaign);
    expect(store.getState().activityLog).toBe(before.log);
    expect(useCampaignRosterStore.getState().pilots).toBe(before.roster);
    expect(usePilotStore.getState().pilots).toBe(before.vault);
    expect(JSON.stringify({ ...localStorage })).toBe(before.cache);

    // Nothing random costs money on this journey, so the estimate is exact.
    store.getState().travelToSystem(DESTINATION);
    expect(preview.projectedFunds.amount).toBe(
      store.getState().campaign!.finances.balance.amount,
    );
    expect(
      5_000_000 - preview.travelFees.amount - preview.dailyCosts.amount,
    ).toBeCloseTo(preview.projectedFunds.amount, 2);
  });

  it('puts the whole journey back when a day on the way fails', () => {
    const store = company();
    const before = result(store);
    const pipeline = getDayPipeline();
    const processDay = pipeline.processDay;
    let day = 0;
    jest.spyOn(pipeline, 'processDay').mockImplementation((campaign) => {
      day += 1;
      if (day === 4) throw new Error('day four broke');
      return processDay(campaign);
    });

    expect(store.getState().travelToSystem(DESTINATION)).toBe(false);

    expect(result(store)).toEqual(before);
    expect(store.getState().campaign!.currentSystemId).toBe('terra');
    expect(store.getState().activityLog).toHaveLength(0);
  });

  it('refuses a co-op guest: only the host moves the day', () => {
    const store = company();
    const campaign = {
      ...store.getState().campaign!,
      coopSession: createGuestCoopSession('match-1', 'ROOM-1'),
    };
    store.setState({ campaign });

    expect(store.getState().travelToSystem(DESTINATION)).toBe(false);
    expect(store.getState().campaign).toBe(campaign);
  });
});
