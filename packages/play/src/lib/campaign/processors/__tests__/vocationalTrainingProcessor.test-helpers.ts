import { describe, it, expect, afterEach } from '@jest/globals';

import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IPilot } from '@/types/pilot/PilotInterfaces';

import { createDefaultCampaignOptions } from '@/types/campaign/Campaign';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { CampaignType } from '@/types/campaign/CampaignType';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';
import { Money } from '@/types/campaign/Money';

import {
  campaignDayStores,
  useCampaignRosterStore,
  usePilotStore,
} from '../../__tests__/campaignDayStores.test-helpers';
import { DayPhase } from '../../dayPipeline';
import {
  createVocationalTrainingProcessor,
  processVocationalTraining,
} from '../vocationalTrainingProcessor';
import { vaultPilot } from './planBattleOutcome.scenarios';
import { makeProcessorCampaign } from './processorCampaign.test-helpers';
import { makeRosterPilot } from './rosterPilot.test-helpers';

const vocationalTrainingProcessor =
  createVocationalTrainingProcessor(campaignDayStores);

type RandomFn = () => number;

function createRosterEntry(
  id: string,
  overrides: Partial<ICampaignRosterEntry> = {},
): ICampaignRosterEntry {
  return makeRosterPilot(id, {
    pilotName: 'Test Person',
    xp: 100,
    campaignXpEarned: 200,
    campaignKills: 3,
    campaignMissions: 5,
    hireDate: new Date('3000-01-01'),
    ...overrides,
  });
}

/** A roster entry with its vocational timer already at `vocationalXPTimer`. */
function trainee(
  id: string,
  vocationalXPTimer: number,
  overrides: Partial<ICampaignRosterEntry> = {},
): ICampaignRosterEntry {
  return createRosterEntry(id, {
    traits: { vocationalXPTimer },
    ...overrides,
  });
}

function buildVaultPilot(id: string, birthDate?: Date): IPilot {
  return {
    ...vaultPilot(id),
    name: 'Test Person',
    awards: [],
    createdAt: '3000-01-01T00:00:00Z',
    updatedAt: '3025-06-15T00:00:00Z',
    ...(birthDate ? { birthDate } : {}),
  };
}

/** Put these entries on the roster, each with a matching vault pilot. */
function seed(
  entries: readonly ICampaignRosterEntry[],
  birthDate?: Date,
): void {
  useCampaignRosterStore.setState({
    pilots: [...entries],
    campaignId: 'campaign-001',
  });
  usePilotStore.setState({
    pilots: entries.map(({ pilotId }) => buildVaultPilot(pilotId, birthDate)),
  });
}

function createTestCampaign(overrides: Partial<ICampaign> = {}): ICampaign {
  return {
    ...makeProcessorCampaign(),
    id: 'campaign-001',
    name: 'Test Campaign',
    rootForceId: 'force-root',
    finances: { transactions: [], balance: new Money(1000000) },
    createdAt: '3020-01-01T00:00:00Z',
    updatedAt: '3025-06-15T00:00:00Z',
    ...overrides,
    campaignType: CampaignType.MERCENARY,
    // Per canonicalize-unit-combat-state PR-A: required ICampaign field.
    unitCombatStates: overrides.unitCombatStates ?? {},
  };
}

/**
 * Helper to rolls 2d6 using injectable random function.
 * Maps die values (1-6) to random() inputs via (die-1)/6.
 */
function randomFor2d6(die1: number, die2: number): RandomFn {
  let callCount = 0;
  return () => {
    const die = callCount === 0 ? die1 : die2;
    callCount++;
    return (die - 1) / 6;
  };
}

// Both stores are shared, so empty them after every test.
afterEach(() => {
  useCampaignRosterStore.getState().reset();
  usePilotStore.setState({ pilots: [] });
});

describe('vocationalTrainingProcessor', () => {
  it('should have correct id, phase, and displayName', () => {
    expect(vocationalTrainingProcessor.id).toBe('vocational-training');
    expect(vocationalTrainingProcessor.phase).toBe(DayPhase.EVENTS);
    expect(vocationalTrainingProcessor.displayName).toBe('Vocational Training');
  });
});

describe('processVocationalTraining', () => {
  it('should increment timer for eligible person', () => {
    const campaign = createTestCampaign({});

    // Populate stores: entry matches the person, vault pilot is present so
    // the NPC-null guard passes.
    seed([trainee('person-001', 28)]);

    const { updatedCampaign } = processVocationalTraining(
      campaign,
      () => 0,
      campaignDayStores,
    );
    const updated = useCampaignRosterStore
      .getState()
      .pilots.find((__p) => __p.pilotId === 'person-001');

    expect(updated?.traits?.vocationalXPTimer).toBe(29);
  });

  it('should award vocational XP when roll >= TN', () => {
    const campaign = createTestCampaign({
      options: {
        ...createDefaultCampaignOptions(),
        vocationalXP: 1,
        vocationalXPTargetNumber: 7,
        vocationalXPCheckFrequency: 30,
      },
    });

    seed([trainee('person-001', 29)]);

    // Roll 7 (3+4) vs TN 7 = success
    const random = randomFor2d6(3, 4);
    const { updatedCampaign, events } = processVocationalTraining(
      campaign,
      random,
      campaignDayStores,
    );

    expect(events).toHaveLength(1);
    expect(events[0].type).toBe('vocational');
    expect(events[0].description).toContain('rolled 7');
    expect(events[0].description).toContain('TN 7');

    const updated = useCampaignRosterStore
      .getState()
      .pilots.find((__p) => __p.pilotId === 'person-001');
    expect(updated?.traits?.vocationalXPTimer).toBe(0);
  });

  it('should not award XP when roll < TN', () => {
    const campaign = createTestCampaign({
      options: {
        ...createDefaultCampaignOptions(),
        vocationalXP: 1,
        vocationalXPTargetNumber: 7,
        vocationalXPCheckFrequency: 30,
      },
    });

    seed([trainee('person-001', 29)]);

    // Roll 6 (2+4) vs TN 7 = failure
    const random = randomFor2d6(2, 4);
    const { updatedCampaign, events } = processVocationalTraining(
      campaign,
      random,
      campaignDayStores,
    );

    expect(events).toHaveLength(0);

    const updated = useCampaignRosterStore
      .getState()
      .pilots.find((__p) => __p.pilotId === 'person-001');
    expect(updated?.traits?.vocationalXPTimer).toBe(0);
  });

  it.each([CampaignPilotStatus.KIA, CampaignPilotStatus.MIA])(
    'should skip inactive personnel (%s)',
    (status) => {
      const campaign = createTestCampaign({});

      // Any roster status but Active makes the processor skip the entry.
      seed([trainee('person-001', 29, { status })]);

      const { updatedCampaign, events } = processVocationalTraining(
        campaign,
        () => 0,
        campaignDayStores,
      );

      expect(events).toHaveLength(0);
      const updated = useCampaignRosterStore
        .getState()
        .pilots.find((__p) => __p.pilotId === 'person-001');
      expect(updated?.traits?.vocationalXPTimer).toBe(29);
    },
  );

  it('should skip child personnel', () => {
    const birthDate = new Date('3020-01-01'); // 5 years old
    const campaign = createTestCampaign({
      currentDate: new Date('3025-06-15'),
    });

    // The child check reads vault pilot birthDate; push a vault pilot with
    // birthDate set so isEligibleForVocational returns false for age < 13.
    seed([trainee('person-001', 29)], birthDate);

    const { updatedCampaign, events } = processVocationalTraining(
      campaign,
      () => 0,
      campaignDayStores,
    );

    expect(events).toHaveLength(0);
    const updated = useCampaignRosterStore
      .getState()
      .pilots.find((__p) => __p.pilotId === 'person-001');
    expect(updated?.traits?.vocationalXPTimer).toBe(29);
  });

  it('should skip dependent personnel', () => {
    const campaign = createTestCampaign({});

    // Roster entry role is DEPENDENT so processor skips.
    seed([
      trainee('person-001', 29, {
        primaryRole: CampaignPersonnelRole.DEPENDENT,
      }),
    ]);

    const { updatedCampaign, events } = processVocationalTraining(
      campaign,
      () => 0,
      campaignDayStores,
    );

    expect(events).toHaveLength(0);
    const updated = useCampaignRosterStore
      .getState()
      .pilots.find((__p) => __p.pilotId === 'person-001');
    expect(updated?.traits?.vocationalXPTimer).toBe(29);
  });

  it('should use default values when options not set', () => {
    const campaign = createTestCampaign({
      options: createDefaultCampaignOptions(),
    });

    seed([trainee('person-001', 29)]);

    // Roll 7 (3+4) vs default TN 7 = success
    const random = randomFor2d6(3, 4);
    const { events } = processVocationalTraining(
      campaign,
      random,
      campaignDayStores,
    );

    expect(events).toHaveLength(1);
    expect(events[0].description).toContain('rolled 7');
  });

  it('should handle multiple personnel', () => {
    const campaign = createTestCampaign({
      options: {
        ...createDefaultCampaignOptions(),
        vocationalXPTargetNumber: 7,
        vocationalXPCheckFrequency: 30,
      },
    });

    seed([trainee('person-001', 29), trainee('person-002', 15)]);

    // Roll 7 (3+4) vs TN 7 = success for person 1
    const random = randomFor2d6(3, 4);
    const { updatedCampaign, events } = processVocationalTraining(
      campaign,
      random,
      campaignDayStores,
    );

    expect(events).toHaveLength(1);
    expect(events[0].data?.personId).toBe('person-001');

    const updated1 = useCampaignRosterStore
      .getState()
      .pilots.find((__p) => __p.pilotId === 'person-001');
    const updated2 = useCampaignRosterStore
      .getState()
      .pilots.find((__p) => __p.pilotId === 'person-002');
    expect(updated1?.traits?.vocationalXPTimer).toBe(0);
    expect(updated2?.traits?.vocationalXPTimer).toBe(16);
  });

  it('should be deterministic with seeded random', () => {
    const campaign = createTestCampaign({
      options: {
        ...createDefaultCampaignOptions(),
        vocationalXPTargetNumber: 7,
      },
    });

    seed([trainee('person-001', 29)]);

    const random1 = randomFor2d6(3, 4);
    const { events: events1 } = processVocationalTraining(
      campaign,
      random1,
      campaignDayStores,
    );

    // The first run resets the timer and grants XP, so start the second from
    // the same roster.
    seed([trainee('person-001', 29)]);

    const random2 = randomFor2d6(3, 4);
    const { events: events2 } = processVocationalTraining(
      campaign,
      random2,
      campaignDayStores,
    );

    expect(events1).toEqual(events2);
  });
});

describe('vocationalTrainingProcessor.process', () => {
  it('should process vocational training on each day', () => {
    const campaign = createTestCampaign({});

    seed([trainee('person-001', 28)]);

    const result = vocationalTrainingProcessor.process(
      campaign,
      new Date('3025-06-15'),
    );

    expect(
      useCampaignRosterStore
        .getState()
        .pilots.find((__p) => __p.pilotId === 'person-001')?.traits
        ?.vocationalXPTimer,
    ).toBe(29);
  });
});
