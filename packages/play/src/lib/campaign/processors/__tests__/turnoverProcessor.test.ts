import { describe, it, expect, beforeEach, jest } from '@jest/globals';

import type { ICampaign } from '@/types/campaign/Campaign';
import type { TurnoverFrequency } from '@/types/campaign/Campaign';

import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { Money } from '@/types/campaign/Money';

import type { TurnoverReport } from '../../turnover/turnoverCheck';

import {
  campaignDayStores,
  useCampaignRosterStore,
} from '../../__tests__/campaignDayStores.test-helpers';
import { runTurnoverChecks } from '../../turnover/turnoverCheck';
import {
  createTurnoverProcessor,
  shouldRunTurnover,
  applyTurnoverResults,
} from '../turnoverProcessor';
import { createTestCampaign as createProcessorCampaign } from './processorSuite.test-helpers';
import { makeRosterPilot } from './rosterPilot.test-helpers';

const turnoverProcessor = createTurnoverProcessor(campaignDayStores);

const createTestCampaign = (): ICampaign =>
  createProcessorCampaign({
    createdAt: '3020-01-01T00:00:00Z',
    updatedAt: '3025-06-15T00:00:00Z',
  });

function seedRoster(pilotId: string): void {
  useCampaignRosterStore.setState({
    campaignId: 'campaign-001',
    units: [],
    pilots: [makeRosterPilot(pilotId, { pilotName: pilotId })],
    missions: [],
    activeMissionId: null,
    missionCount: 0,
  });
}

describe('shouldRunTurnover', () => {
  // 3025-06-20 is a Monday and 3025-06-21 a Tuesday (UTC).
  it.each<[TurnoverFrequency, string, boolean]>([
    ['weekly', '3025-06-20', true],
    ['weekly', '3025-06-21', false],
    ['monthly', '3025-07-01', true],
    ['monthly', '3025-06-15', false],
    ['quarterly', '3025-01-01', true],
    ['quarterly', '3025-04-01', true],
    ['quarterly', '3025-02-01', false],
    ['annually', '3025-01-01', true],
    ['annually', '3025-06-15', false],
    ['never', '3025-06-16', false],
  ])('checks %s turnover on %s: %s', (turnoverCheckFrequency, day, due) => {
    const date = new Date(`${day}T00:00:00Z`);
    expect(shouldRunTurnover({ turnoverCheckFrequency }, date)).toBe(due);
  });

  it('should default to monthly when frequency not set', () => {
    const firstOfMonth = new Date('3025-07-01T00:00:00Z');
    const options = {};
    expect(shouldRunTurnover(options, firstOfMonth)).toBe(true);
  });
});

const departure: TurnoverReport['results'][number] = {
  personId: 'p1',
  personName: 'Alice',
  roll: 2,
  targetNumber: 5,
  modifiers: [],
  passed: false,
  departureType: 'retired',
  payout: new Money(12000),
};
const report: TurnoverReport = {
  results: [departure],
  totalChecked: 1,
  totalDepartures: 1,
  totalPayout: departure.payout,
};

describe('applyTurnoverResults', () => {
  beforeEach(() => seedRoster('p1'));
  it('should mark departed personnel with departureReason=retired', () => {
    const campaign = createTestCampaign();

    const date = new Date('3025-06-15T00:00:00Z');
    applyTurnoverResults(campaign, report, date, campaignDayStores);
    const person = useCampaignRosterStore
      .getState()
      .pilots.find((p) => p.pilotId === 'p1');
    expect(person).toBeDefined();
    expect(person!.status).toBe('retired');
    expect(person!.departureReason).toBe('retired');
  });

  it('should mark departed personnel with departureReason=deserted', () => {
    const campaign = createTestCampaign();

    const report: TurnoverReport = {
      results: [
        {
          personId: 'p1',
          personName: 'Bob',
          roll: 2,
          targetNumber: 10,
          modifiers: [],
          passed: false,
          departureType: 'deserted',
          payout: Money.ZERO,
        },
      ],
      totalChecked: 1,
      totalDepartures: 1,
      totalPayout: Money.ZERO,
    };

    const date = new Date('3025-06-15T00:00:00Z');
    const updated = applyTurnoverResults(
      campaign,
      report,
      date,
      campaignDayStores,
    );
    const person = useCampaignRosterStore
      .getState()
      .pilots.find((p) => p.pilotId === 'p1');
    expect(person!.departureReason).toBe('deserted');
    expect(person!.status).toBe('deserted');
    expect(updated.finances).toEqual(campaign.finances);
  });

  it('should record payout as financial transaction', () => {
    const campaign = createTestCampaign();

    const date = new Date('3025-06-15T00:00:00Z');
    const updated = applyTurnoverResults(
      campaign,
      report,
      date,
      campaignDayStores,
    );
    expect(updated.finances.transactions.length).toBe(1);
    expect(updated.finances.transactions[0].amount.amount).toBe(12000);
    expect(updated.finances.balance.amount).toBe(1000000 - 12000);
  });

  it('should not modify personnel who passed the check', () => {
    const campaign = createTestCampaign();

    const report: TurnoverReport = {
      results: [
        {
          personId: 'p1',
          personName: 'Alice',
          roll: 12,
          targetNumber: 5,
          modifiers: [],
          passed: true,
          departureType: null,
          payout: Money.ZERO,
        },
      ],
      totalChecked: 1,
      totalDepartures: 0,
      totalPayout: Money.ZERO,
    };

    const date = new Date('3025-06-15T00:00:00Z');
    applyTurnoverResults(campaign, report, date, campaignDayStores);
    const person = useCampaignRosterStore
      .getState()
      .pilots.find((p) => p.pilotId === 'p1');
    expect(person!.status).toBe(CampaignPilotStatus.Active);
    expect(person!.departureReason).toBeUndefined();
  });
});

describe('departure settlement lifecycle', () => {
  const date = new Date('3025-07-01T00:00:00Z');
  const nextMonth = new Date('3025-08-01T00:00:00Z');
  beforeEach(() => seedRoster('p1'));

  it('does not pay again when the original departure report is replayed', () => {
    const settled = applyTurnoverResults(
      createTestCampaign(),
      report,
      date,
      campaignDayStores,
    );
    const replayed = applyTurnoverResults(
      settled,
      report,
      nextMonth,
      campaignDayStores,
    );
    expect(replayed.finances.transactions).toHaveLength(1);
    expect(replayed.finances.balance.amount).toBe(988000);
  });

  it('settles duplicate entries in one report once', () => {
    const settled = applyTurnoverResults(
      createTestCampaign(),
      {
        ...report,
        results: [departure, departure],
      },
      date,
      campaignDayStores,
    );
    expect(settled.finances.transactions).toHaveLength(1);
    expect(settled.finances.balance.amount).toBe(988000);
  });

  it('ignores a missing roster entry', () => {
    useCampaignRosterStore.getState().removePilot('p1');
    const campaign = createTestCampaign();
    expect(
      applyTurnoverResults(campaign, report, date, campaignDayStores),
    ).toBe(campaign);
  });

  it.each(['retired', 'deserted'] as const)(
    'does not roll, emit a departure, or pay again the next month after %s',
    (departureType) => {
      const settled = applyTurnoverResults(
        createTestCampaign(),
        {
          ...report,
          results: [
            {
              ...departure,
              departureType,
              payout:
                departureType === 'retired' ? departure.payout : Money.ZERO,
            },
          ],
        },
        date,
        campaignDayStores,
      );
      const random = jest.fn(() => 0);
      const nextReport = runTurnoverChecks(
        useCampaignRosterStore.getState().pilots,
        new Map(),
        settled,
        random,
      );
      expect(random).not.toHaveBeenCalled();
      expect(nextReport.totalChecked).toBe(0);
      expect(nextReport.totalDepartures).toBe(0);
      expect(nextReport.totalPayout.amount).toBe(0);
      const next = turnoverProcessor.process(settled, nextMonth);
      expect(next.events).toEqual([]);
      expect(next.campaign.finances).toEqual(settled.finances);
    },
  );

  it('does not settle a legacy Active departure again', () => {
    useCampaignRosterStore
      .getState()
      .applyPilotPatches(new Map([['p1', { departureReason: 'retired' }]]));
    const campaign = createTestCampaign();
    expect(
      applyTurnoverResults(campaign, report, date, campaignDayStores),
    ).toBe(campaign);
  });
});
