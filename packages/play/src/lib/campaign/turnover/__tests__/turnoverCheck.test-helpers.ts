import { describe, it, expect, jest } from '@jest/globals';

import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IPilot } from '@/types/pilot/PilotInterfaces';

import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';

import type { RandomFn } from '../turnoverCheck';

import { roll2d6 } from '../../utils/campaignDice';
import { checkTurnover, runTurnoverChecks } from '../turnoverCheck';
import {
  createPermanentInjury,
  createTestCampaign,
  createTestEntry,
  createTestPilot,
} from './turnover.fixtures';

// Deterministic random that returns fixed values from a sequence
function createSeededRandom(values: number[]): RandomFn {
  let index = 0;
  return () => {
    const val = values[index % values.length];
    index++;
    return val;
  };
}

// A 2d6 result: roll2d6 gets the lower endpoint of each die's bucket.
function randomFor2d6(die1: number, die2: number): RandomFn {
  return createSeededRandom([(die1 - 1) / 6, (die2 - 1) / 6]);
}

describe('roll2d6', () => {
  it('should return sum of two dice (minimum 2)', () => {
    const random = randomFor2d6(1, 1);
    expect(roll2d6(random)).toBe(2);
  });

  it('should return sum of two dice (maximum 12)', () => {
    const random = randomFor2d6(6, 6);
    expect(roll2d6(random)).toBe(12);
  });

  it('should return 7 for 3+4', () => {
    const random = randomFor2d6(3, 4);
    expect(roll2d6(random)).toBe(7);
  });
});

describe('checkTurnover', () => {
  it('should return passed=true when roll >= targetNumber (person stays)', () => {
    const entry = createTestEntry();
    const pilot = createTestPilot();
    const campaign = createTestCampaign();
    // Base target = 3, regular pilot modifiers sum to ~3
    // Roll high (12) to guarantee staying
    const random = randomFor2d6(6, 6);
    const result = checkTurnover(entry, pilot, campaign, random);
    expect(result.passed).toBe(true);
    expect(result.departureType).toBeNull();
    expect(result.payout.amount).toBe(0);
  });

  it.each([
    CampaignPilotStatus.MIA,
    CampaignPilotStatus.Wounded,
    CampaignPilotStatus.Critical,
    CampaignPilotStatus.KIA,
  ])('should skip %s roster entries', (status) => {
    const entry = createTestEntry({ status });
    const pilot = createTestPilot();
    const campaign = createTestCampaign();
    const random = randomFor2d6(1, 1);
    const result = checkTurnover(entry, pilot, campaign, random);
    expect(result.passed).toBe(true);
    expect(result.departureType).toBeNull();
  });

  it('should skip commander when commanderImmune option is true', () => {
    const entry = createTestEntry({ isCommander: true });
    const pilot = createTestPilot();
    const campaign = createTestCampaign();
    const random = randomFor2d6(1, 1);
    const result = checkTurnover(entry, pilot, campaign, random);
    expect(result.passed).toBe(true);
    expect(result.departureType).toBeNull();
  });

  it('should set departureType to deserted when roll < targetNumber - 4', () => {
    const entry = createTestEntry({
      injuries: ['Arm', 'Leg', 'Torso', 'Head', 'Back'].map((location, index) =>
        createPermanentInjury(`i${index + 1}`, location),
      ),
    });
    const pilot = createTestPilot();
    const campaign = createTestCampaign();
    // Five permanent injuries: a roll of 2 is more than 4 under the target.
    const random = randomFor2d6(1, 1);
    const result = checkTurnover(entry, pilot, campaign, random);
    expect(result.passed).toBe(false);
    expect(result.departureType).toBe('deserted');
    expect(result.payout.amount).toBe(0);
  });

  it('should set departureType to retired when roll < targetNumber but >= targetNumber - 4', () => {
    const entry = createTestEntry({
      injuries: [createPermanentInjury('i1', 'Arm')],
    });
    const pilot = createTestPilot();
    const campaign = createTestCampaign();
    // One permanent injury: a roll of 3 misses the target by 4 or less.
    const random = randomFor2d6(1, 2);
    const result = checkTurnover(entry, pilot, campaign, random);
    expect(result.passed).toBe(false);
    expect(result.departureType).toBe('retired');
  });

  it('should include modifier breakdown in result', () => {
    const entry = createTestEntry({ isFounder: true });
    const pilot = createTestPilot();
    const campaign = createTestCampaign();
    const random = randomFor2d6(6, 6);
    const result = checkTurnover(entry, pilot, campaign, random);
    expect(result.modifiers).toContainEqual(
      expect.objectContaining({ modifierId: 'founder', value: -2 }),
    );
  });

  it('pays three months and a tenth for every year served', () => {
    const result = checkTurnover(
      createTestEntry(),
      createTestPilot(),
      createTestCampaign(),
      randomFor2d6(1, 1),
    );
    expect(result.departureType).toBe('retired');
    // 50 a day for 30 days; 25 years of service.
    expect(result.payout.amount).toBe(50 * 30 * 5.5);
  });

  it('pays someone whose permanent injury ends their contract', () => {
    const permanent = {
      id: 'i1',
      type: 'Broken Bone',
      location: 'Arm',
      severity: 3,
      daysToHeal: 0,
      permanent: true,
      acquired: new Date('3025-01-01'),
    };
    const campaign = createTestCampaign();
    const result = checkTurnover(
      createTestEntry({
        hireDate: new Date('3024-01-01'),
        injuries: [permanent],
      }),
      null,
      {
        ...campaign,
        options: { ...campaign.options, turnoverFixedTargetNumber: 5 },
      },
      randomFor2d6(1, 1),
    );
    expect(result.departureType).toBe('retired');
    expect(result.payout.amount).toBe(50 * 30 * 12);
  });

  it('should include personId and personName in result', () => {
    const entry = createTestEntry({ pilotId: 'p-42', pilotName: 'Jane Doe' });
    const pilot = createTestPilot({ id: 'p-42', name: 'Jane Doe' });
    const campaign = createTestCampaign();
    const random = randomFor2d6(6, 6);
    const result = checkTurnover(entry, pilot, campaign, random);
    expect(result.personId).toBe('p-42');
    expect(result.personName).toBe('Jane Doe');
  });
});

describe('runTurnoverChecks', () => {
  it('should process all Active entries', () => {
    const entries: ICampaignRosterEntry[] = [
      createTestEntry({ pilotId: 'p1', pilotName: 'Alice' }),
      createTestEntry({ pilotId: 'p2', pilotName: 'Bob' }),
      createTestEntry({
        pilotId: 'p3',
        pilotName: 'Charlie',
        status: CampaignPilotStatus.MIA,
      }),
    ];
    const pilotsByPilotId = new Map<string, IPilot>([
      ['p1', createTestPilot({ id: 'p1', name: 'Alice' })],
      ['p2', createTestPilot({ id: 'p2', name: 'Bob' })],
    ]);
    const campaign = createTestCampaign();
    const random = randomFor2d6(6, 6);
    const report = runTurnoverChecks(
      entries,
      pilotsByPilotId,
      campaign,
      random,
    );
    expect(report.results.length).toBe(3);
    const activeResults = report.results.filter(
      (r) => r.personId === 'p1' || r.personId === 'p2',
    );
    activeResults.forEach((r) => expect(r.passed).toBe(true));
  });

  it('should return empty results for empty entries array', () => {
    const entries: ICampaignRosterEntry[] = [];
    const pilotsByPilotId = new Map<string, IPilot>();
    const campaign = createTestCampaign();
    const random = randomFor2d6(6, 6);
    const report = runTurnoverChecks(
      entries,
      pilotsByPilotId,
      campaign,
      random,
    );
    expect(report.results).toHaveLength(0);
    expect(report.totalChecked).toBe(0);
    expect(report.totalDepartures).toBe(0);
  });

  it('should resolve NPC entries (no vault counterpart) to null pilot', () => {
    // NPC entry: pilotId not in vault map → pilot resolves to null → still rolls
    const entries: ICampaignRosterEntry[] = [
      createTestEntry({ pilotId: 'npc-001', pilotName: 'NPC Grunt' }),
    ];
    const pilotsByPilotId = new Map<string, IPilot>(); // empty vault
    const campaign = createTestCampaign();
    const random = randomFor2d6(6, 6);
    const report = runTurnoverChecks(
      entries,
      pilotsByPilotId,
      campaign,
      random,
    );
    expect(report.results).toHaveLength(1);
    expect(report.results[0].personId).toBe('npc-001');
    expect(report.results[0].passed).toBe(true);
  });
});

describe('departed roster turnover exclusion', () => {
  it.each(['retired', 'deserted', 'unknown-legacy-reason', ''])(
    'does not roll for an Active pilot with departureReason=%s',
    (departureReason) => {
      const random = jest.fn(() => 0);
      const result = checkTurnover(
        createTestEntry({ departureReason }),
        null,
        createTestCampaign(),
        random,
      );
      expect(random).not.toHaveBeenCalled();
      expect(result).toMatchObject({
        passed: true,
        roll: 0,
        departureType: null,
      });
      expect(result.payout.amount).toBe(0);
    },
  );
});
