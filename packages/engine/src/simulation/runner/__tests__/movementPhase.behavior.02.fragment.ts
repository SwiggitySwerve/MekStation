import {
  Facing,
  GameEventType,
  MovementType,
  PSRTrigger,
  type IMovementDeclaredPayload,
} from '@/types/gameplay';
import { TerrainType } from '@/types/gameplay/TerrainTypes';

import { resetTurnState } from '../SimulationRunnerState';
import { createMinimalGrid } from '../SimulationRunnerSupport';
import {
  setTerrain,
  runScriptedMove,
  psrPayloads,
  expectSingleMovementInvalid,
} from './movementPhase.behavior.test-helpers';

it('commits QuadMek Maneuvering Ace lateral steps at entry cost', () => {
  const target = { q: 1, r: -1 };
  const grid = setTerrain(createMinimalGrid(3), target, TerrainType.LightWoods);
  const { next, events } = runScriptedMove(
    grid,
    target,
    {
      facing: Facing.North,
      secondaryFacing: Facing.North,
      abilities: ['maneuvering_ace'],
      isQuad: true,
    },
    {
      facing: Facing.North,
      capability: { walkMP: 2, runMP: 3, jumpMP: 0 },
    },
  );
  const payload = events.find(
    (event) => event.type === GameEventType.MovementDeclared,
  )?.payload as IMovementDeclaredPayload | undefined;

  expect(payload).toMatchObject({
    unitId: 'player-1',
    to: target,
    facing: Facing.North,
    movementType: MovementType.Walk,
    mpUsed: 2,
    hexesMoved: 1,
    straightHexes: 1,
    turningMpCost: 0,
  });
  expect(payload?.steps).toEqual([
    expect.objectContaining({
      kind: 'lateral',
      direction: 'right',
      from: { q: 0, r: 0 },
      to: target,
      mpCost: 2,
    }),
  ]);
  expect(next.units['player-1']).toMatchObject({
    position: target,
    facing: Facing.North,
    movementThisTurn: MovementType.Walk,
    hexesMovedThisTurn: 1,
  });
});

it('commits TacOps Evade as run-based movement with source-backed evasion state', () => {
  const target = { q: 2, r: 0 };
  const { next, events } = runScriptedMove(
    createMinimalGrid(4),
    target,
    {},
    {
      movementType: MovementType.Evade,
      capability: { walkMP: 2, runMP: 3, jumpMP: 0 },
    },
  );
  const payload = events.find(
    (event) => event.type === GameEventType.MovementDeclared,
  )?.payload as IMovementDeclaredPayload | undefined;

  expect(payload).toMatchObject({
    unitId: 'player-1',
    to: target,
    movementType: MovementType.Evade,
    mode: MovementType.Run,
    mpUsed: 2,
    heatGenerated: 4,
    hexesMoved: 2,
  });
  expect(next.units['player-1']).toMatchObject({
    position: target,
    movementThisTurn: MovementType.Evade,
    isEvading: true,
    evasionBonus: 1,
    hexesMovedThisTurn: 2,
  });

  const reset = resetTurnState(next);
  expect(reset.units['player-1']).toMatchObject({
    sprintedThisTurn: false,
    isEvading: false,
    evasionBonus: undefined,
  });
});

it('does not allow MASC or Supercharger boosted MP to extend TacOps Evade reach', () => {
  const target = { q: 4, r: 0 };
  const { next, events } = runScriptedMove(
    createMinimalGrid(5),
    target,
    {
      hasMASC: true,
      activeMASC: true,
    },
    {
      movementType: MovementType.Evade,
      capability: { walkMP: 2, runMP: 3, jumpMP: 0 },
    },
  );

  expectSingleMovementInvalid(events, 'InsufficientMP');
  expect(next.units['player-1']).toMatchObject({
    position: { q: 0, r: 0 },
    movementThisTurn: MovementType.Stationary,
  });
  expect(next.units['player-1'].isEvading).not.toBe(true);
  expect(next.units['player-1'].evasionBonus).toBeUndefined();
});

it('commits TacOps Sprint as run-based movement with source-backed sprint state', () => {
  const target = { q: 4, r: 0 };
  const { next, events } = runScriptedMove(
    createMinimalGrid(5),
    target,
    {},
    {
      movementType: MovementType.Sprint,
      capability: { walkMP: 2, runMP: 3, jumpMP: 0 },
    },
  );
  const payload = events.find(
    (event) => event.type === GameEventType.MovementDeclared,
  )?.payload as IMovementDeclaredPayload | undefined;

  expect(payload).toMatchObject({
    unitId: 'player-1',
    to: target,
    movementType: MovementType.Sprint,
    mode: MovementType.Run,
    mpUsed: 4,
    heatGenerated: 3,
    hexesMoved: 4,
  });
  expect(next.units['player-1']).toMatchObject({
    position: target,
    movementThisTurn: MovementType.Sprint,
    sprintedThisTurn: true,
    isEvading: false,
    hexesMovedThisTurn: 4,
  });

  const reset = resetTurnState(next);
  expect(reset.units['player-1']).toMatchObject({
    sprintedThisTurn: false,
    isEvading: false,
    evasionBonus: undefined,
  });
});

it('applies active MASC/Supercharger sprint MP after their failure checks', () => {
  const target = { q: 12, r: 0 };
  const { next, events } = runScriptedMove(
    createMinimalGrid(13),
    target,
    {
      hasMASC: true,
      hasSupercharger: true,
      activeMASC: true,
      activeSupercharger: true,
    },
    {
      movementType: MovementType.Sprint,
      capability: { walkMP: 4, runMP: 6, jumpMP: 0 },
    },
  );
  const movementPayload = events.find(
    (event) => event.type === GameEventType.MovementDeclared,
  )?.payload as IMovementDeclaredPayload | undefined;
  const payloads = psrPayloads(events);

  expect(movementPayload).toMatchObject({
    unitId: 'player-1',
    to: target,
    movementType: MovementType.Sprint,
    mpUsed: 12,
    heatGenerated: 3,
  });
  expect(next.units['player-1']).toMatchObject({
    position: target,
    sprintedThisTurn: true,
  });
  expect(payloads).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        fixedTargetNumber: 3,
        reasonCode: PSRTrigger.MASCFailure,
        triggerSource: PSRTrigger.MASCFailure,
      }),
      expect.objectContaining({
        fixedTargetNumber: 3,
        reasonCode: PSRTrigger.SuperchargerFailure,
        triggerSource: PSRTrigger.SuperchargerFailure,
      }),
    ]),
  );
});

it('applies Terrain Master: Mountaineer movement relief before committing runner movement', () => {
  const target = { q: 1, r: 0 };
  const grid = setTerrain(createMinimalGrid(3), target, TerrainType.Rubble);

  const { next, events } = runScriptedMove(
    grid,
    target,
    { abilities: ['tm_mountaineer'] },
    {
      movementType: MovementType.Walk,
      capability: { walkMP: 1, runMP: 1, jumpMP: 0 },
    },
  );
  const payload = events.find(
    (event) => event.type === GameEventType.MovementDeclared,
  )?.payload as IMovementDeclaredPayload | undefined;

  expect(payload).toMatchObject({
    unitId: 'player-1',
    to: target,
    mpUsed: 1,
    heatGenerated: 1,
  });
  expect(next.units['player-1'].position).toEqual(target);
});
