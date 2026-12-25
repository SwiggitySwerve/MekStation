import type { IRepairTicket } from '@/types/campaign/RepairTicket';
import type {
  IUnitCombatState,
  IUnitMaxState,
} from '@/types/campaign/UnitCombatState';

import {
  cancelSurplusRepairTickets,
  subtractOutstandingRepairWork,
} from '../repairQueueBuilder.reconcile';

const MAX: IUnitMaxState = {
  unitId: 'u1',
  maxArmorPerLocation: { LT: 18, RL: 26 },
  maxStructurePerLocation: { LT: 12 },
  maxAmmoPerBin: { bin: 8 },
};

const STATE: IUnitCombatState = {
  unitId: 'u1',
  currentArmorPerLocation: { LT: 10, XX: 1 },
  currentStructurePerLocation: { LT: 12 },
  destroyedLocations: [],
  destroyedComponents: [],
  heatEnd: 0,
  ammoRemaining: { bin: 0 },
  combatReady: true,
  lastCombatOutcomeId: null,
  lastUpdated: null,
};

function armor(
  location: string,
  points: number,
  status: IRepairTicket['status'] = 'queued',
): IRepairTicket {
  return {
    ticketId: `t-${location}-${points}-${status}`,
    unitId: 'u1',
    kind: 'armor',
    location,
    pointsToRestore: points,
    expectedHours: points / 10,
    partsRequired: [],
    source: 'combat',
    matchId: 'd1',
    createdAt: '3025-01-02T00:00:00.000Z',
    status,
  };
}

describe('subtractOutstandingRepairWork', () => {
  it('returns the same state when no active ticket commits work', () => {
    expect(
      subtractOutstandingRepairWork(STATE, MAX, [
        armor('LT', 8, 'completed'),
        armor('LT', 8, 'cancelled'),
        { ...armor('LT', 8), unitId: 'u2' },
      ]),
    ).toBe(STATE);
  });

  it('adds committed points but never above the maximum', () => {
    const next = subtractOutstandingRepairWork(STATE, MAX, [
      armor('LT', 5),
      armor('LT', 5),
    ]);
    expect(next.currentArmorPerLocation).toEqual({ LT: 18, XX: 1 });
    expect(STATE.currentArmorPerLocation).toEqual({ LT: 10, XX: 1 });
  });

  it('leaves absent, unbounded and non-positive commitments alone', () => {
    const next = subtractOutstandingRepairWork(STATE, MAX, [
      armor('RL', 4),
      armor('XX', 4),
      armor('LT', -3),
      { ...armor('LT', 0), pointsToRestore: undefined },
    ]);
    expect(next.currentArmorPerLocation).toEqual({ LT: 10, XX: 1 });
  });
});

describe('cancelSurplusRepairTickets', () => {
  /** The left torso armour is whole, so every ticket for it is surplus. */
  const surplus = (...queue: IRepairTicket[]) =>
    cancelSurplusRepairTickets({
      repairQueue: queue,
      unitCombatStates: {
        u1: { ...STATE, currentArmorPerLocation: { LT: 18, RL: 26 } },
        u2: STATE,
      },
      unitMaxStates: { u1: MAX, u2: MAX },
    })?.map(({ status }) => status);
  const first = armor('LT', 8);
  const again = { ...first, matchId: 'd2' };

  it('cancels tickets that repeat the repair of another battle', () => {
    expect(surplus(first, again)).toEqual(['cancelled', 'cancelled']);
  });

  it.each<[string, IRepairTicket]>([
    ['the same battle', first],
    ['another place', { ...again, location: 'RL', status: 'completed' }],
    ['another unit', { ...again, unitId: 'u2' }],
    ['another kind', { ...again, kind: 'structure', status: 'completed' }],
    ['a manual order', { ...again, source: 'manual' }],
  ])('leaves a ticket alone beside one for %s', (_what, other) => {
    expect(surplus(first, other)).toEqual(['queued', other.status]);
  });
});
