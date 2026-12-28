/**
 * Focused UI tests for `MovementIntentComposer` rendering of G2 (implicit
 * hull-down exit / prone stand-up in the route price, Walk/Run affordability,
 * and Forced Run / Lock-In gating).
 *
 * Pinned MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`:
 * - `megamek/src/megamek/common/moves/MoveStep.java:2433-2447, 3177-3186`
 * - `megamek/src/megamek/common/moves/GetUpStep.java:62-63`
 */

import '@testing-library/jest-dom';
import { act, render, renderHook, screen } from '@testing-library/react';
import React from 'react';

import type {
  ILocomotionLeg,
  IMovementCapability,
  ITacticalCommandContext,
  IUnitGameState,
} from '@/types/gameplay';

import { useIntentComposerMap } from '@/components/gameplay/battleMovement/useIntentComposerMap';
import {
  appendWaypointReducer,
  INITIAL_MOVEMENT_INTENT_STATE,
  setFinalFacingReducer,
} from '@/lib/battle-session/planning/movementIntent';
import { useGameplayStore } from '@/stores/useGameplayStore';
import {
  Facing,
  GamePhase,
  GameSide,
  LockState,
  MovementType,
} from '@/types/gameplay';
import { createHexGrid } from '@/utils/gameplay/hexGrid';

import type { IMovementComposerContext } from '../composer.types';

import { MovementIntentComposer } from '../MovementIntentComposer';
import { routePrices } from './routePrices.test-helpers';

const ORIGIN = { q: 0, r: 0 };
const N1 = { q: 0, r: -1 };

function makeUnit(overrides: Partial<IUnitGameState> = {}): IUnitGameState {
  return {
    id: 'unit-a',
    side: GameSide.Player,
    position: ORIGIN,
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
    prone: false,
    hullDown: false,
    lockState: LockState.Pending,
    ...overrides,
  };
}

function makeCommandContext(
  capability: IMovementCapability,
  unit: IUnitGameState,
): ITacticalCommandContext {
  return {
    activeUnitId: unit.id,
    selectedUnitId: unit.id,
    targetUnitId: null,
    hoveredHex: null,
    phase: GamePhase.Movement,
    canAct: true,
    activeUnitProne: unit.prone ?? false,
    activeUnitHullDown: unit.hullDown ?? false,
    activeUnitHeat: unit.heat,
    movementCapability: capability,
  };
}

function makeComposerContext(
  unit: IUnitGameState,
  capability: IMovementCapability,
): IMovementComposerContext {
  return {
    active: true,
    capability,
    unit,
    commandContext: makeCommandContext(capability, unit),
    startHex: ORIGIN,
    startFacing: Facing.North,
    movementHeatProfile: capability.movementHeatProfile,
  };
}

describe('MovementIntentComposer — G2 hull-down exit price & budget parity', () => {
  const cap: IMovementCapability = {
    walkMP: 3,
    runMP: 5,
    jumpMP: 0,
    movementMode: 'walk',
    movementHeatProfile: 'mek',
  };

  beforeEach(() => {
    useGameplayStore.getState().reset();
  });

  it('prices the hull-down exit (2 MP) with N1 and a 2-hexside final turn: 5 MP, too much for Walk, so Forced Run', () => {
    const hullDownUnit = makeUnit({ hullDown: true, prone: false });
    const leg: ILocomotionLeg = {
      from: { hex: ORIGIN, facingChange: 0 },
      to: { hex: N1, facingChange: 0 },
      path: [N1],
      mpCost: 1,
    };
    const composed = setFinalFacingReducer(
      appendWaypointReducer(INITIAL_MOVEMENT_INTENT_STATE, leg, Facing.North),
      Facing.Southeast,
      2,
    );
    useGameplayStore.setState({ movementIntent: composed });

    render(
      <MovementIntentComposer
        context={makeComposerContext(hullDownUnit, cap)}
      />,
    );

    expect(routePrices()).toEqual({ run: '5 of 5 MP' });
    expect(screen.queryByTestId('budget-option-walk')).not.toBeInTheDocument();
    expect(screen.getByTestId('budget-forced-badge-run')).toBeInTheDocument();
  });

  it('keeps Walk affordable (not Forced Run) in MovementIntentComposer after useIntentComposerMap click + North facing on QuadMek (G1)', () => {
    const grid = createHexGrid({ radius: 3 });
    const quadUnit = makeUnit({ isQuad: true });
    const quadCap: IMovementCapability = {
      walkMP: 2,
      runMP: 3,
      jumpMP: 0,
      movementMode: 'walk',
      movementHeatProfile: 'mek',
    };

    const { result } = renderHook(() =>
      useIntentComposerMap({
        active: true,
        unitId: quadUnit.id,
        unit: quadUnit,
        capability: quadCap,
        grid,
        environmentalConditions: undefined,
        optionalRules: [],
      }),
    );

    act(() => {
      expect(result.current.handleComposerHexClick({ q: 1, r: -1 })).toBe(true);
    });
    act(() => {
      result.current.handleFacingSelect(Facing.North);
    });

    render(
      <MovementIntentComposer
        context={makeComposerContext(quadUnit, quadCap)}
      />,
    );

    expect(routePrices()).toEqual({ walk: '2 of 2 MP', run: '2 of 3 MP' });
    expect(
      screen.queryByTestId('budget-forced-badge-run'),
    ).not.toBeInTheDocument();
  });
});
