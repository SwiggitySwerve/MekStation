/**
 * A travel day is a campaign day. A committed journey runs every registered
 * day processor once per day, in the day pipeline's order, exactly as
 * Advance Day does; the preview is an estimate and writes nothing.
 */

import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';

import { getDayPipeline } from '@/lib/campaign/dayPipeline';
import { registerBuiltinProcessors } from '@/lib/campaign/processors';
import { usePilotStore } from '@/stores/usePilotStore';
import { AvailabilityRating } from '@/types/campaign/acquisition/acquisitionTypes';
import { CampaignPilotStatus } from '@/types/campaign/CampaignInterfaces.types';
import { createGuestCoopSession } from '@/types/campaign/CoopSession';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';
import { TransactionType } from '@/types/campaign/enums/TransactionType';

import { useCampaignRosterStore } from '../useCampaignRosterStore';
import { createCampaignStore } from '../useCampaignStore';

jest.mock('@/components/shared/Toast', () => ({ toast: jest.fn() }));

// 25 January: the shortest journey crosses the 1 February pay day.
const DEPARTURE = new Date('3025-01-25T00:00:00.000Z');
const DESTINATION = 'outreach';
const CAMPAIGN_ID = 'campaign-travel-days';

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

/** A paid company with one wounded pilot and a part on order. */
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
  store.setState({
    campaign: {
      ...campaign,
      id: CAMPAIGN_ID,
      currentDate: DEPARTURE,
      currentSystemId: 'terra',
      // Four million above the starting capital is a taxable profit.
      options: { ...campaign.options, startingFunds: 1_000_000 },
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
    },
  });
  useCampaignRosterStore.getState().initRoster(CAMPAIGN_ID);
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
  const campaign = store.getState().campaign!;
  return {
    date: campaign.currentDate.toISOString(),
    balance: campaign.finances.balance.amount,
    paid: campaign.finances.transactions
      .filter((tx) => !tx.description.startsWith('Travel fee'))
      .map((tx) => [tx.id, tx.type, tx.amount.amount]),
    deliveries: campaign.shoppingList?.items,
    inventory: campaign.partsInventory,
    roster: useCampaignRosterStore.getState().pilots,
  };
}

describe('travel days are campaign days', () => {
  beforeEach(() => {
    localStorage.clear();
    usePilotStore.setState({ pilots: [] });
    useCampaignRosterStore.getState().reset();
    registerBuiltinProcessors();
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

    // And those days did the things the old journey skipped.
    expect(
      afterTravel.paid.filter(([, type]) => type === TransactionType.Salary),
    ).toHaveLength(1);
    expect(
      afterTravel.paid.filter(([, type]) => type === TransactionType.Tax),
    ).toHaveLength(1);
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
