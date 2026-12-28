import type { ICampaign } from '@/types/campaign/Campaign';
import type { IRepairTicket } from '@/types/campaign/RepairTicket';
import type {
  IUnitCombatState,
  IUnitMaxState,
} from '@/types/campaign/UnitCombatState';
import type { ICombatOutcome } from '@/types/combat/CombatOutcome';

import type { ICampaignWithBattleState } from '../planBattleOutcome';

import { repairQueueBuilderProcessor } from '../repairQueueBuilderProcessor';
import { outcomeFixture, unitDelta } from './planBattleOutcome.scenarios';
import { makeBaseCampaign } from './repairQueueCampaign.test-helpers';

const TEST_DATE = new Date('2026-04-17T00:00:00.000Z');
const TEST_MATCH_ID = 'match-1';
const UNIT_ID = 'unit-1';

function makeMaxState(): IUnitMaxState {
  return {
    unitId: UNIT_ID,
    maxArmorPerLocation: { LT: 18, CT: 25 },
    maxStructurePerLocation: { LT: 12, CT: 18 },
    maxAmmoPerBin: { 'ac20-rt': 5 },
  };
}

function makeDamagedState(): IUnitCombatState {
  return {
    unitId: UNIT_ID,
    currentArmorPerLocation: { LT: 13, CT: 25 },
    currentStructurePerLocation: { LT: 12, CT: 18 },
    destroyedLocations: [],
    destroyedComponents: [],
    heatEnd: 4,
    ammoRemaining: { 'ac20-rt': 5 },
    combatReady: true,
    lastCombatOutcomeId: TEST_MATCH_ID,
    lastUpdated: TEST_DATE.toISOString(),
  };
}

function makePendingOutcome(
  unitIds: readonly string[] = [UNIT_ID],
): ICombatOutcome {
  return outcomeFixture({
    matchId: TEST_MATCH_ID,
    unitDeltas: unitIds.map((unitId) => unitDelta(unitId)),
  });
}

function damagedPendingCampaign(): ICampaignWithBattleState {
  return {
    ...makeBaseCampaign(TEST_DATE),
    pendingBattleOutcomes: [makePendingOutcome()],
    unitCombatStates: { [UNIT_ID]: makeDamagedState() },
    unitMaxStates: { [UNIT_ID]: makeMaxState() },
  };
}

describe('repairQueueBuilderProcessor', () => {
  it('returns the campaign unchanged when there are no pending outcomes', () => {
    const base = makeBaseCampaign(TEST_DATE);
    const result = repairQueueBuilderProcessor.process(base, TEST_DATE);
    expect(result.events).toEqual([]);
    expect(result.campaign).toBe(base);
  });

  it('appends tickets for a damaged unit and emits a creation event', () => {
    const base = damagedPendingCampaign();
    const result = repairQueueBuilderProcessor.process(base, TEST_DATE);
    const queue = result.campaign.repairQueue ?? [];
    expect(queue).toHaveLength(1);
    expect(queue[0].kind).toBe('armor');
    expect(queue[0].location).toBe('LT');
    expect(queue[0].matchId).toBe(TEST_MATCH_ID);
    expect(result.events).toHaveLength(1);
    expect(result.events[0].type).toBe('repair-tickets-created');
    expect(result.events[0].data?.matchId).toBe(TEST_MATCH_ID);
    expect(result.events[0].data?.ticketCount).toBe(1);
  });

  it('is idempotent on (matchId, ticketId) — second run adds no tickets', () => {
    const base = damagedPendingCampaign();
    const first = repairQueueBuilderProcessor.process(base, TEST_DATE);
    const firstQueue = first.campaign.repairQueue ?? [];
    expect(firstQueue).toHaveLength(1);

    // Re-run with the queue carried forward; the same ticket IDs must
    // be filtered out so the queue length stays at 1.
    const second = repairQueueBuilderProcessor.process(
      first.campaign,
      TEST_DATE,
    );
    const secondQueue = second.campaign.repairQueue ?? [];
    expect(secondQueue).toHaveLength(1);
    // No new events on the second pass.
    expect(second.events).toEqual([]);
  });

  it('skips units that lack either current state or max state', () => {
    const base: ICampaignWithBattleState = {
      ...damagedPendingCampaign(),
      pendingBattleOutcomes: [makePendingOutcome([UNIT_ID, 'missing-unit'])],
    };
    const result = repairQueueBuilderProcessor.process(base, TEST_DATE);
    const queue = result.campaign.repairQueue ?? [];
    expect(queue).toHaveLength(1);
    expect(queue.every((t) => t.unitId === UNIT_ID)).toBe(true);
  });

  it('preserves existing repair queue entries from prior days', () => {
    const priorTicket: IRepairTicket = {
      ticketId: 'prior-ticket',
      unitId: 'another-unit',
      kind: 'armor',
      location: 'RA',
      pointsToRestore: 3,
      expectedHours: 0.3,
      partsRequired: [
        { partId: 'standard-armor-pt', quantity: 3, matched: false },
      ],
      source: 'manual',
      matchId: null,
      createdAt: TEST_DATE.toISOString(),
      status: 'queued',
    };
    const base: ICampaignWithBattleState = {
      ...damagedPendingCampaign(),
      repairQueue: [priorTicket],
    };
    const result = repairQueueBuilderProcessor.process(base, TEST_DATE);
    const queue = result.campaign.repairQueue ?? [];
    // Existing ticket preserved + 1 new combat ticket = 2 total.
    expect(queue).toHaveLength(2);
    expect(queue[0].ticketId).toBe('prior-ticket');
  });
});
