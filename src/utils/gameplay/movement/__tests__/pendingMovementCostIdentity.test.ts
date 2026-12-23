/**
 * Clearing a pending cost that is not there returns the same unit, so a
 * reset copies each unit once. The reset itself still returns a new unit.
 */

import { describe, expect, it } from '@jest/globals';

import { GameSide, type IUnitGameState } from '@/types/gameplay';
import { createInitialUnitState } from '@/utils/gameplay/gameState';

import { clearPendingAltitudeControlMovementCost } from '../altitudeControlAccounting';
import { clearPendingConversionMovementCost } from '../conversionAccounting';
import {
  clearPendingMovementCosts,
  resetPerTurnMovementState,
} from '../perTurnMovementState';

const unit: IUnitGameState = createInitialUnitState(
  {
    id: 'player-1',
    name: 'player-1',
    side: GameSide.Player,
    unitRef: 'atlas-as7-d',
    pilotRef: 'pilot',
    gunnery: 4,
    piloting: 5,
  },
  { q: 0, r: 0 },
);

describe('pending movement cost clearing', () => {
  it('returns the unit itself when no cost is pending', () => {
    expect(clearPendingConversionMovementCost(unit)).toBe(unit);
    expect(clearPendingAltitudeControlMovementCost(unit)).toBe(unit);
    expect(clearPendingMovementCosts(unit)).toBe(unit);
  });

  it('removes a pending cost from a copy, even one held as undefined', () => {
    const pending: IUnitGameState = {
      ...unit,
      pendingConversionMpCost: undefined,
      pendingAltitudeControlMpCost: 2,
    };
    const cleared = clearPendingMovementCosts(pending);
    expect(cleared).not.toBe(pending);
    expect(cleared).not.toHaveProperty('pendingConversionMpCost');
    expect(cleared).not.toHaveProperty('pendingAltitudeControlMpCost');
    expect(pending.pendingAltitudeControlMpCost).toBe(2);
  });

  it('still returns a new unit from a movement reset', () => {
    expect(resetPerTurnMovementState(unit)).not.toBe(unit);
  });
});
