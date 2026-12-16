/**
 * The composer drafts a same-hex turn from the facing picker while no waypoint
 * is placed: `useIntentComposerMap` exposes the unit's current or picked
 * facing for a ready unit, prices the turn with the shared turning owner, and
 * Lock In declares it through the real `InteractiveSession`.
 *
 * @spec openspec/specs/tactical-movement-intent/spec.md
 */

import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';
import { act, renderHook } from '@testing-library/react';

import type {
  IMovementCapability,
  IMovementDeclaredPayload,
  IUnitGameState,
} from '@/types/gameplay';

import { catalogTurnUnit } from '@/engine/adapters/__tests__/catalogTurnUnit.test-support';
import { InteractiveSession } from '@/engine/InteractiveSession';
import { SeededD6Roller, SeededRandom } from '@/simulation/core';
import { useAnimationQueue } from '@/stores/useAnimationQueue';
import { useGameplayStore } from '@/stores/useGameplayStore';
import {
  selectBudgetOptions,
  selectLedgerTotalMp,
  selectRouteCheckedAffordableBudgets,
} from '@/stores/useGameplayStore.movementIntent';
import {
  Facing,
  GameEventType,
  GamePhase,
  GameSide,
  LockState,
  MovementType,
} from '@/types/gameplay';
import { createHexGrid } from '@/utils/gameplay/hexGrid';

import { useIntentComposerMap } from '../GameSessionPage.movementIntent.hook';

const grid = createHexGrid({ radius: 6 });
const jumper: IMovementCapability = { walkMP: 4, runMP: 6, jumpMP: 4 };
const baseUnit: IUnitGameState = {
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

function renderComposer(
  unit: IUnitGameState,
  capability: IMovementCapability = jumper,
  active = true,
) {
  return renderHook(() =>
    useIntentComposerMap({
      active,
      unitId: unit.id,
      unit,
      capability,
      grid,
      environmentalConditions: undefined,
      optionalRules: [],
    }),
  );
}

const intent = () => useGameplayStore.getState().movementIntent;

describe('useIntentComposerMap same-hex turn', () => {
  beforeEach(() => {
    useGameplayStore.getState().reset();
    useAnimationQueue.getState().reset();
  });
  afterEach(() => useAnimationQueue.getState().reset());

  it('exposes the facing of a ready unit without a waypoint and drafts a priced turn', () => {
    const { result } = renderComposer(baseUnit);
    expect(result.current.finalFacing).toBe(Facing.North);
    expect(result.current.lastWaypointHex).toBeNull();

    act(() => result.current.handleFacingSelect(Facing.Southeast));
    expect(result.current.finalFacing).toBe(Facing.Southeast);
    expect(result.current.lastWaypointHex).toBeNull();
    expect(intent().items).toEqual([
      {
        kind: 'locomotion',
        legs: [],
        finalFacing: Facing.Southeast,
        finalFacingMpCost: 2,
      },
    ]);

    act(() => result.current.handleFacingSelect(Facing.North));
    expect(intent().items).toEqual([]);
    expect(result.current.finalFacing).toBe(Facing.North);
  });

  it('does nothing for an inactive composer', () => {
    const { result } = renderComposer(baseUnit, jumper, false);
    expect(result.current.finalFacing).toBeNull();
    act(() => result.current.handleFacingSelect(Facing.South));
    expect(intent().items).toEqual([]);
  });

  it('prices a ground turn even after a Jump was locked in', () => {
    useGameplayStore.setState({
      movementIntent: { items: [], lockedMode: MovementType.Jump },
    });
    const { result } = renderComposer(baseUnit);
    act(() => result.current.handleFacingSelect(Facing.South));
    expect(selectLedgerTotalMp(intent())).toBe(3);
  });

  it('turns a prone unit free after its implicit stand, and charges the stand', () => {
    const prone = { ...baseUnit, prone: true };
    const { result } = renderComposer(prone);
    act(() => result.current.handleFacingSelect(Facing.South));
    expect(selectLedgerTotalMp(intent())).toBe(0);
    expect(
      selectBudgetOptions(intent(), {
        capability: jumper,
        currentHeat: 0,
        unit: prone,
      }).find((o) => o.mode === MovementType.Walk)?.ledgerMp,
    ).toBe(2);
  });

  it('routes waypoints as if the drafted turn were absent, then replaces it', () => {
    const { result } = renderComposer(baseUnit);
    act(() => result.current.handleFacingSelect(Facing.South));
    // A 3 MP turn would leave Walk 1 and Run 3: four hexes north fit only
    // because appending replaces the turn.
    expect(
      result.current.envelopeHexes.some(
        (hex) => hex.hex.q === 0 && hex.hex.r === -4,
      ),
    ).toBe(true);
    let handled = false;
    act(() => {
      handled = result.current.handleComposerHexClick({ q: 0, r: -4 });
    });
    expect(handled).toBe(true);
    expect(selectLedgerTotalMp(intent())).toBe(4);
    expect(result.current.lastWaypointHex).toEqual({ q: 0, r: -4 });
  });

  it('Backspace clears the drafted turn', () => {
    const { result } = renderComposer(baseUnit);
    act(() => result.current.handleFacingSelect(Facing.South));
    act(() => result.current.handleBackspace());
    expect(intent().items).toEqual([]);
  });
});

/** A Marauder MAD-3R in the Movement phase of a real session. */
function marauderSession(): InteractiveSession {
  const player = {
    ...catalogTurnUnit(
      'battlemechs/3-succession-wars/standard/Marauder MAD-3R.json',
    ),
    id: 'p0',
  };
  const opponent = {
    ...catalogTurnUnit(
      'battlemechs/3-succession-wars/standard/Marauder MAD-3R.json',
      GameSide.Opponent,
    ),
    id: 'o1',
  };
  const units = [player, opponent].map((unit) => ({
    id: unit.id,
    name: unit.id,
    side: unit.side,
    unitRef: unit.id,
    pilotRef: 'Veteran',
    gunnery: 4,
    piloting: 5,
  }));
  const dice = new SeededD6Roller(8);
  const session = new InteractiveSession(
    7,
    30,
    new SeededRandom(8),
    createHexGrid({ radius: 7 }),
    [player],
    [opponent],
    units,
    {},
    () => dice.rollD6(),
    [],
    ['elimination'],
    8,
  );
  for (let i = 0; i < 6 && session.getState().phase !== GamePhase.Movement; i++)
    session.advancePhase();
  expect(session.getState().phase).toBe(GamePhase.Movement);
  return session;
}

describe('same-hex turn through InteractiveSession', () => {
  beforeEach(() => {
    useGameplayStore.getState().reset();
    useAnimationQueue.getState().reset();
  });
  afterEach(() => useAnimationQueue.getState().reset());

  it('declares Turn in place as a zero-hex Walk with the chosen facing and its turning MP', () => {
    const session = marauderSession();
    const unit = session.getState().units.p0;
    const capability = session.getMovementCapability('p0');
    if (!capability) throw new Error('no capability');
    const startFacing = unit.facing;
    const target = ((startFacing + 2) % 6) as Facing;

    const { result } = renderComposer(unit, capability);
    act(() => result.current.handleFacingSelect(target));
    const drafted = intent();
    const checked = selectRouteCheckedAffordableBudgets(
      drafted,
      { capability, currentHeat: unit.heat, unit },
      { grid: createHexGrid({ radius: 7 }) },
    );
    expect(checked.map((o) => o.mode)).toEqual([
      MovementType.Walk,
      MovementType.Run,
    ]);

    const before = session.getSession().events.length;
    act(() => {
      useGameplayStore.setState({
        interactiveSession: session,
        ui: { ...useGameplayStore.getState().ui, selectedUnitId: 'p0' },
      });
      useGameplayStore.getState().lockIn(MovementType.Walk);
      useGameplayStore
        .getState()
        .commitComposedMovement(drafted, MovementType.Walk);
    });

    const declared = session
      .getSession()
      .events.slice(before)
      .find((event) => event.type === GameEventType.MovementDeclared);
    expect(declared?.payload).toMatchObject({
      unitId: 'p0',
      from: unit.position,
      to: unit.position,
      facing: target,
      movementType: MovementType.Walk,
      mpUsed: 2,
      hexesMoved: 0,
    } satisfies Partial<IMovementDeclaredPayload>);
    expect(session.getState().units.p0.facing).toBe(target);
    expect(intent()).toEqual({ items: [], lockedMode: null });
  });
});
