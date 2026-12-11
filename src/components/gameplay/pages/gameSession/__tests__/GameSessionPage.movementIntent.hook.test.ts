/**
 * The facing picker prices the picked facing into the composer ledger
 * (row 2.5.27 F2): `handleFacingSelect` stores the turning MP the facing adds
 * past the path end, so the ledger total and budgets match what Lock In charges.
 */
import { describe, expect, it, beforeEach } from '@jest/globals';
import { act, renderHook } from '@testing-library/react';

import type { IMovementCapability, IUnitGameState } from '@/types/gameplay';

import { useGameplayStore } from '@/stores/useGameplayStore';
import {
  INITIAL_MOVEMENT_INTENT_STATE,
  appendWaypointReducer,
  selectLedgerTotalMp,
} from '@/stores/useGameplayStore.movementIntent';
import { Facing, GameSide, LockState, MovementType } from '@/types/gameplay';
import { createHexGrid } from '@/utils/gameplay/hexGrid';
import { routeLeg } from '@/utils/gameplay/movement/intentRouting';

import { useIntentComposerMap } from '../GameSessionPage.movementIntent.hook';

const grid = createHexGrid({ radius: 6 });
const capability: IMovementCapability = { walkMP: 4, runMP: 6, jumpMP: 0 };
const unit: IUnitGameState = {
  id: 'unit-a',
  side: GameSide.Player,
  position: { q: 0, r: 0 },
  facing: Facing.North,
  heat: 0,
  movementThisTurn: MovementType.Stationary,
  hexesMovedThisTurn: 0,
  armor: {},
  structure: {},
  destroyedLocations: [],
  destroyedEquipment: [],
  ammo: {},
  pilotWounds: 0,
  pilotConscious: true,
  destroyed: false,
  lockState: LockState.Pending,
};

describe('useIntentComposerMap facing picker', () => {
  beforeEach(() => {
    const leg = routeLeg({
      unitId: unit.id,
      grid,
      from: { hex: unit.position, facing: unit.facing },
      to: { q: 0, r: -4 },
      mode: MovementType.Walk,
      capability,
      currentHeat: 0,
      consumedMp: 0,
      startsMove: true,
    });
    if (!leg) throw new Error('no leg');
    useGameplayStore.setState({
      movementIntent: appendWaypointReducer(
        INITIAL_MOVEMENT_INTENT_STATE,
        leg,
        Facing.North,
      ),
    });
  });

  it('prices a facing past the path end into the ledger (Walk 4 straight, then Northeast: 5)', () => {
    const { result } = renderHook(() =>
      useIntentComposerMap({
        active: true,
        unitId: unit.id,
        unit,
        capability,
        grid,
        environmentalConditions: undefined,
        optionalRules: [],
      }),
    );

    act(() => result.current.handleFacingSelect(Facing.Northeast));

    expect(
      selectLedgerTotalMp(useGameplayStore.getState().movementIntent),
    ).toBe(5);
  });

  it.each([
    [
      'free turns (BattleArmor)',
      unit,
      { ...capability, turnsAreFree: true },
      4,
    ],
    ['a tripod', { ...unit, isTripod: true }, capability, 5],
  ])(
    'prices the picked facing with the unit turn rules: %s',
    (_label, ruledUnit, ruledCapability, ledger) => {
      const { result } = renderHook(() =>
        useIntentComposerMap({
          active: true,
          unitId: unit.id,
          unit: ruledUnit,
          capability: ruledCapability,
          grid,
          environmentalConditions: undefined,
          optionalRules: [],
        }),
      );

      act(() => result.current.handleFacingSelect(Facing.South));

      expect(
        selectLedgerTotalMp(useGameplayStore.getState().movementIntent),
      ).toBe(ledger);
    },
  );
});
