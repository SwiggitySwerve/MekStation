/**
 * Maintenance and repair invariant tests (spec "Maintenance and Repair
 * Invariants Across a Fast-Forwarded Run").
 */
import { describe, expect, it } from '@jest/globals';

import type { IRepairTicket } from '@/types/campaign/RepairTicket';
import type {
  IUnitCombatState,
  IUnitMaxState,
} from '@/types/campaign/UnitCombatState';

import {
  assertNoDuplicateRepairTickets,
  assertRepairsWithinMaxCaps,
} from './maintenance.test-helpers';

function makeTicket(overrides: Partial<IRepairTicket> = {}): IRepairTicket {
  return {
    ticketId: 'ticket-1',
    unitId: 'unit-1',
    kind: 'armor',
    location: 'CT',
    pointsToRestore: 10,
    expectedHours: 4,
    partsRequired: [],
    source: 'combat',
    matchId: 'match-1',
    createdAt: '3025-06-15T00:00:00.000Z',
    status: 'queued',
    ...overrides,
  };
}

describe('assertRepairsWithinMaxCaps', () => {
  const maxStates: Record<string, IUnitMaxState> = {
    'unit-1': {
      unitId: 'unit-1',
      maxArmorPerLocation: { CT: 20 },
      maxStructurePerLocation: { CT: 10 },
      maxAmmoPerBin: { 'bin-1': 20 },
    },
  };

  function makeState(
    overrides: Partial<IUnitCombatState> = {},
  ): IUnitCombatState {
    return {
      unitId: 'unit-1',
      currentArmorPerLocation: { CT: 20 },
      currentStructurePerLocation: { CT: 10 },
      destroyedLocations: [],
      destroyedComponents: [],
      heatEnd: 0,
      ammoRemaining: { 'bin-1': 20 },
      combatReady: true,
      lastCombatOutcomeId: null,
      lastUpdated: null,
      ...overrides,
    };
  }

  it('passes when every value is at or below its declared max', () => {
    const states = { 'unit-1': makeState() };
    expect(() => assertRepairsWithinMaxCaps(states, maxStates)).not.toThrow();
  });

  it('fails loud on a deliberately-violated fixture where armor exceeds the max cap', () => {
    const states = {
      'unit-1': makeState({ currentArmorPerLocation: { CT: 25 } }),
    };
    expect(() => assertRepairsWithinMaxCaps(states, maxStates)).toThrow(
      /armor 25 exceeds max 20/,
    );
  });

  it('fails loud on a deliberately-violated fixture where structure exceeds the max cap', () => {
    const states = {
      'unit-1': makeState({ currentStructurePerLocation: { CT: 15 } }),
    };
    expect(() => assertRepairsWithinMaxCaps(states, maxStates)).toThrow(
      /structure 15 exceeds max 10/,
    );
  });

  it('fails loud on a deliberately-violated fixture where ammo exceeds the max cap', () => {
    const states = {
      'unit-1': makeState({ ammoRemaining: { 'bin-1': 30 } }),
    };
    expect(() => assertRepairsWithinMaxCaps(states, maxStates)).toThrow(
      /ammo bin bin-1 rounds 30 exceeds max 20/,
    );
  });

  it('skips units with no declared max state', () => {
    const states = { 'unit-unknown': makeState({ unitId: 'unit-unknown' }) };
    expect(() => assertRepairsWithinMaxCaps(states, maxStates)).not.toThrow();
  });
});

describe('assertNoDuplicateRepairTickets', () => {
  it('passes when every ticketId is unique', () => {
    const queue = [
      makeTicket({ ticketId: 't1' }),
      makeTicket({ ticketId: 't2' }),
    ];
    expect(() => assertNoDuplicateRepairTickets(queue)).not.toThrow();
  });

  it('fails loud on a deliberately-violated fixture with a duplicate ticketId', () => {
    const queue = [
      makeTicket({ ticketId: 't1' }),
      makeTicket({ ticketId: 't1' }),
    ];
    expect(() => assertNoDuplicateRepairTickets(queue)).toThrow(/t1 \(x2\)/);
  });
});
