import {
  GameEventType,
  GamePhase,
  GameSide,
  GameStatus,
  MovementType,
  type IMovementDeclaredPayload,
  type ISwarmDismountedPayload,
} from '@/types/gameplay';
import { UnitType } from '@/types/unit';

import { InvariantRunner } from '../../invariants/InvariantRunner';
import { runMovementPhase } from '../phases/movement';
import {
  createMinimalGrid,
  createMinimalUnitState,
} from '../SimulationRunnerSupport';
import {
  fixedRandom,
  ScriptedGoPronePlayer,
} from './movementPhase.behavior.test-helpers';

it('commits scripted voluntary go-prone as a same-hex movement step', () => {
  const unit = createMinimalUnitState('player-1', GameSide.Player, {
    q: 0,
    r: 0,
  });
  const state = {
    gameId: 'runner-go-prone-validation',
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
  const payload = events.find(
    (event) => event.type === GameEventType.MovementDeclared,
  )?.payload as IMovementDeclaredPayload | undefined;

  expect(payload).toMatchObject({
    unitId: 'player-1',
    from: { q: 0, r: 0 },
    to: { q: 0, r: 0 },
    movementType: MovementType.Stationary,
    mpUsed: 1,
    heatGenerated: 0,
    hexesMoved: 0,
    straightHexes: 0,
    turningMpCost: 1,
    netDisplacement: 0,
    steps: [
      expect.objectContaining({
        kind: 'goProne',
        at: { q: 0, r: 0 },
        mpCost: 1,
      }),
    ],
  });
  expect(next.units['player-1'].position).toEqual({ q: 0, r: 0 });
  expect(next.units['player-1'].prone).toBe(true);
});

it("throws swarming infantry off when the 'Mech drops prone on them", () => {
  const host = {
    ...createMinimalUnitState('player-1', GameSide.Player, { q: 0, r: 0 }),
    piloting: 5,
    swarmedByUnitId: 'opponent-1',
  };
  const swarmer = {
    ...createMinimalUnitState('opponent-1', GameSide.Opponent, {
      q: 0,
      r: 0,
    }),
    unitType: UnitType.INFANTRY,
    isSwarming: true,
    combatState: {
      kind: 'squad',
      state: {
        unitId: 'opponent-1',
        squadSize: 0,
        troopers: [],
        swarmingUnitId: 'player-1',
        legAttackCommitted: false,
        mimeticActiveThisTurn: true,
        stealthKind: 'mimetic',
        hasMagneticClamp: true,
        hasVibroClaws: false,
        vibroClawCount: 0,
        destroyed: false,
      },
    },
  } as const;
  const state = {
    gameId: 'runner-go-prone-swarmer-dislodge',
    status: GameStatus.Active,
    turn: 1,
    phase: GamePhase.Movement,
    activationIndex: 0,
    units: {
      'player-1': host,
      'opponent-1': swarmer,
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
    random: fixedRandom(0.6),
  });
  const movementPayload = events.find(
    (event) => event.type === GameEventType.MovementDeclared,
  )?.payload as IMovementDeclaredPayload | undefined;
  const dismountPayload = events.find(
    (event) => event.type === GameEventType.SwarmDismounted,
  )?.payload as ISwarmDismountedPayload | undefined;

  expect(movementPayload).toMatchObject({
    unitId: 'player-1',
    from: { q: 0, r: 0 },
    to: { q: 0, r: 0 },
    movementType: MovementType.Stationary,
    steps: [expect.objectContaining({ kind: 'goProne' })],
  });
  expect(dismountPayload).toEqual({
    unitId: 'opponent-1',
    targetUnitId: 'player-1',
    cause: 'host_fell',
    dismountDamage: expect.any(Number),
  });
  expect(next.units['player-1'].prone).toBe(true);
  expect(next.units['opponent-1'].isSwarming).toBe(false);
  expect(
    next.units['opponent-1'].combatState?.kind === 'squad'
      ? next.units['opponent-1'].combatState.state.swarmingUnitId
      : undefined,
  ).toBeUndefined();
  expect(
    next.units['opponent-1'].combatState?.kind === 'squad'
      ? next.units['opponent-1'].combatState.state.mimeticActiveThisTurn
      : undefined,
  ).toBe(true);
});

it('commits hull-down go-prone at zero MP and clears hull-down posture', () => {
  const unit = {
    ...createMinimalUnitState('player-1', GameSide.Player, { q: 0, r: 0 }),
    hullDown: true,
    infernoBurning: true,
  };
  const state = {
    gameId: 'runner-hull-down-go-prone-validation',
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
  const payload = events.find(
    (event) => event.type === GameEventType.MovementDeclared,
  )?.payload as IMovementDeclaredPayload | undefined;

  expect(payload).toMatchObject({
    unitId: 'player-1',
    mpUsed: 0,
    turningMpCost: 0,
    steps: [
      expect.objectContaining({
        kind: 'goProne',
        mpCost: 0,
      }),
    ],
  });
  expect(next.units['player-1'].prone).toBe(true);
  expect(next.units['player-1'].hullDown).toBe(false);
  expect(next.units['player-1'].infernoBurning).toBe(false);
});
