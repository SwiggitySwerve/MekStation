import {
  GameEventType,
  GamePhase,
  GameSide,
  GameStatus,
  PSRTrigger,
  type IPSRResolvedPayload,
  type IPSRTriggeredPayload,
  type IUnitStoodPayload,
} from '@/types/gameplay';
import { UnitType } from '@/types/unit';

import { InvariantRunner } from '../../invariants/InvariantRunner';
import { runMovementPhase } from '../phases/movement';
import {
  createMinimalGrid,
  createMinimalUnitState,
} from '../SimulationRunnerSupport';
import {
  ScriptedGoPronePlayer,
  ScriptedMovePlayer,
  fixedRandom,
  runScriptedMove,
  expectSingleMovementInvalid,
} from './movementPhase.behavior.test-helpers';

it('blocks leaving a large support tank at the start but allows same-hex go-prone', () => {
  const grid = createMinimalGrid(3);
  const unit = createMinimalUnitState('player-1', GameSide.Player, {
    q: 0,
    r: 0,
  });
  const state = {
    gameId: 'runner-enemy-occupied-start-go-prone',
    status: GameStatus.Active,
    turn: 1,
    phase: GamePhase.Movement,
    activationIndex: 0,
    units: {
      'player-1': unit,
      'enemy-1': {
        ...createMinimalUnitState('enemy-1', GameSide.Opponent, unit.position),
        unitType: 'LargeSupportTank',
      },
    },
    turnEvents: [],
  };
  const events: Parameters<typeof runMovementPhase>[0]['events'] = [];
  const violations: Parameters<typeof runMovementPhase>[0]['violations'] = [];

  const movementEvents: typeof events = [];
  const moved = runMovementPhase({
    state,
    botPlayer: new ScriptedMovePlayer('player-1', { q: 1, r: 0 }),
    grid,
    invariantRunner: new InvariantRunner(),
    violations,
    events: movementEvents,
    gameId: state.gameId,
  });
  expect(moved.units['player-1'].position).toEqual(unit.position);

  const prone = runMovementPhase({
    state,
    botPlayer: new ScriptedGoPronePlayer('player-1'),
    grid,
    invariantRunner: new InvariantRunner(),
    violations,
    events,
    gameId: state.gameId,
  });

  expectSingleMovementInvalid(movementEvents, 'InvalidDestination');
  expect(movementEvents[0]?.payload).toMatchObject({
    details:
      'Unit cannot make follow-up movement from a start hex occupied by another unit',
  });
  expect(events).toContainEqual(
    expect.objectContaining({
      type: GameEventType.MovementDeclared,
      payload: expect.objectContaining({
        unitId: 'player-1',
        steps: [expect.objectContaining({ kind: 'goProne' })],
      }),
    }),
  );
  expect(prone.units['player-1'].prone).toBe(true);
});

it('rejects scripted go-prone for explicit non-Mek units', () => {
  const unit = {
    ...createMinimalUnitState('player-1', GameSide.Player, { q: 0, r: 0 }),
    unitType: UnitType.VEHICLE,
  };
  const state = {
    gameId: 'runner-non-mek-go-prone-validation',
    status: GameStatus.Active,
    turn: 1,
    phase: GamePhase.Movement,
    activationIndex: 0,
    units: {
      'player-1': unit,
    },
    turnEvents: [],
  };
  const events: Parameters<typeof runMovementPhase>[0]['events'] = [];
  const violations: Parameters<typeof runMovementPhase>[0]['violations'] = [];

  const next = runMovementPhase({
    state,
    botPlayer: new ScriptedGoPronePlayer('player-1'),
    grid: createMinimalGrid(3),
    invariantRunner: new InvariantRunner(),
    violations,
    events,
    gameId: state.gameId,
  });

  expect(
    events.some((event) => event.type === GameEventType.MovementDeclared),
  ).toBe(false);
  expect(next.units['player-1'].prone).toBe(false);
});

it('records a successful stand-up in place of the planned movement', () => {
  const target = { q: 1, r: 0 };

  const { next, events } = runScriptedMove(
    createMinimalGrid(3),
    target,
    {
      prone: true,
      piloting: 5,
      pilotWounds: 1,
    },
    { random: fixedRandom(0.99) },
  );
  const triggered = events.find(
    (event) => event.type === GameEventType.PSRTriggered,
  )?.payload as IPSRTriggeredPayload | undefined;
  const resolved = events.find(
    (event) => event.type === GameEventType.PSRResolved,
  )?.payload as IPSRResolvedPayload | undefined;
  const stood = events.find((event) => event.type === GameEventType.UnitStood)
    ?.payload as IUnitStoodPayload | undefined;

  // The try is the unit's order; the planned move to another hex is not.
  expect(
    events
      .filter((event) => event.type === GameEventType.MovementDeclared)
      .map((event) => event.payload),
  ).toMatchObject([
    { from: { q: 0, r: 0 }, to: { q: 0, r: 0 }, standUpSucceeded: true },
  ]);
  expect(triggered).toMatchObject({
    unitId: 'player-1',
    reasonCode: PSRTrigger.StandingUp,
    basePilotingSkill: 5,
  });
  expect(resolved).toMatchObject({
    unitId: 'player-1',
    reasonCode: PSRTrigger.StandingUp,
    targetNumber: 5,
    passed: true,
  });
  expect(stood).toMatchObject({
    unitId: 'player-1',
    roll: 12,
    targetNumber: 5,
  });
  expect(next.units['player-1'].position).toEqual({ q: 0, r: 0 });
  expect(next.units['player-1'].prone).toBe(false);
  expect(next.units['player-1'].pendingPSRs ?? []).toEqual([]);
});

it('applies Animal Mimicry to runner quad Mek stand-up PSRs', () => {
  const { events } = runScriptedMove(
    createMinimalGrid(3),
    { q: 1, r: 0 },
    {
      abilities: ['animal_mimic'],
      isQuad: true,
      piloting: 5,
      prone: true,
    },
    { random: fixedRandom(0.5) },
  );
  const resolved = events.find(
    (event) => event.type === GameEventType.PSRResolved,
  )?.payload as IPSRResolvedPayload | undefined;

  expect(resolved).toMatchObject({
    unitId: 'player-1',
    reasonCode: PSRTrigger.StandingUp,
    targetNumber: 2,
    modifiers: -3,
    roll: 8,
    passed: true,
  });
});

it('suppresses VDNI piloting target-number relief when neural interface is disconnected', () => {
  const { events } = runScriptedMove(
    createMinimalGrid(3),
    { q: 1, r: 0 },
    {
      abilities: ['vdni'],
      neuralInterfaceActive: false,
      piloting: 5,
      prone: true,
      unitType: UnitType.BATTLEMECH,
    },
    { random: fixedRandom(0.5) },
  );
  const resolved = events.find(
    (event) => event.type === GameEventType.PSRResolved,
  )?.payload as IPSRResolvedPayload | undefined;

  expect(resolved).toMatchObject({
    unitId: 'player-1',
    reasonCode: PSRTrigger.StandingUp,
    targetNumber: 5,
    modifiers: 0,
    roll: 8,
    passed: true,
  });
});
