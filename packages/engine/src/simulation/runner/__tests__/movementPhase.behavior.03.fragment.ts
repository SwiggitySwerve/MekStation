import {
  Facing,
  GameEventType,
  MovementType,
  type IMovementDeclaredPayload,
  type IMovementInvalidPayload,
} from '@/types/gameplay';
import { createEnvironmentalConditions } from '@/utils/gameplay/environmentalModifiers';

import { createMinimalGrid } from '../SimulationRunnerSupport';
import {
  runScriptedMove,
  expectSingleMovementInvalid,
} from './movementPhase.behavior.test-helpers';

it('commits same-hex facing changes with authoritative turn MP', () => {
  const { next, events } = runScriptedMove(
    createMinimalGrid(3),
    { q: 0, r: 0 },
    { facing: Facing.North },
    {
      movementType: MovementType.Walk,
      facing: Facing.Northeast,
      capability: { walkMP: 1, runMP: 2, jumpMP: 0 },
    },
  );
  const payload = events.find(
    (event) => event.type === GameEventType.MovementDeclared,
  )?.payload as IMovementDeclaredPayload | undefined;

  expect(payload).toMatchObject({
    unitId: 'player-1',
    from: { q: 0, r: 0 },
    to: { q: 0, r: 0 },
    facing: Facing.Northeast,
    mpUsed: 1,
    heatGenerated: 1,
    hexesMoved: 0,
    straightHexes: 0,
    turningMpCost: 1,
    netDisplacement: 0,
  });
  expect(payload?.steps).toEqual([
    expect.objectContaining({
      kind: 'turn',
      fromFacing: Facing.North,
      toFacing: Facing.Northeast,
    }),
  ]);
  expect(next.units['player-1'].position).toEqual({ q: 0, r: 0 });
  expect(next.units['player-1'].facing).toBe(Facing.Northeast);
});

it('applies strong wind jump-distance reduction during runner movement validation', () => {
  const target = { q: 3, r: 0 };
  const capability = { walkMP: 4, runMP: 6, jumpMP: 4 };
  const calm = createEnvironmentalConditions({ wind: 'none' });
  const strongWind = createEnvironmentalConditions({ wind: 'strong' });

  const calmMove = runScriptedMove(
    createMinimalGrid(4),
    target,
    {},
    {
      movementType: MovementType.Jump,
      capability,
      environmentalConditions: calm,
    },
  );
  const windyMove = runScriptedMove(
    createMinimalGrid(4),
    target,
    {},
    {
      movementType: MovementType.Jump,
      capability,
      environmentalConditions: strongWind,
    },
  );

  expect(calmMove.events).toHaveLength(1);
  expect(calmMove.next.units['player-1'].position).toEqual(target);
  expectSingleMovementInvalid(windyMove.events, 'InsufficientMP');
  expect(windyMove.next.units['player-1'].position).toEqual({ q: 0, r: 0 });
});

it('applies represented low-light movement penalties and Nightwalker relief before committing runner movement', () => {
  const target = { q: 1, r: 0 };
  const grid = createMinimalGrid(3);
  const night = createEnvironmentalConditions({ light: 'night' });
  const capability = { walkMP: 1, runMP: 2, jumpMP: 0 };

  const blockedWithoutAbility = runScriptedMove(
    grid,
    target,
    {},
    {
      movementType: MovementType.Walk,
      capability,
      environmentalConditions: night,
    },
  );
  const allowedWithNightwalker = runScriptedMove(
    grid,
    target,
    { abilities: ['tm_nightwalker'] },
    {
      movementType: MovementType.Walk,
      capability,
      environmentalConditions: night,
    },
  );
  const payload = allowedWithNightwalker.events.find(
    (event) => event.type === GameEventType.MovementDeclared,
  )?.payload as IMovementDeclaredPayload | undefined;

  expectSingleMovementInvalid(blockedWithoutAbility.events, 'InsufficientMP');
  expect(payload).toMatchObject({
    unitId: 'player-1',
    to: target,
    mpUsed: 1,
    heatGenerated: 1,
  });
  expect(allowedWithNightwalker.next.units['player-1'].position).toEqual(
    target,
  );
});

it('prohibits Nightwalker run-derived runner movement in represented low light', () => {
  const target = { q: 1, r: 0 };
  const night = createEnvironmentalConditions({ light: 'night' });
  const run = runScriptedMove(
    createMinimalGrid(3),
    target,
    { abilities: ['tm_nightwalker'] },
    {
      movementType: MovementType.Run,
      capability: { walkMP: 4, runMP: 6, jumpMP: 0 },
      environmentalConditions: night,
    },
  );
  const invalid = run.events[0]?.payload as IMovementInvalidPayload | undefined;

  expectSingleMovementInvalid(run.events, 'TerrainBlocked');
  expect(invalid?.details).toContain('Nightwalker prohibits running');
  expect(run.next.units['player-1'].position).toEqual({ q: 0, r: 0 });
});

it('applies active TSM walk MP before runner movement validation', () => {
  const target = { q: 5, r: 0 };
  const { next, events } = runScriptedMove(
    createMinimalGrid(6),
    target,
    { hasTSM: true, heat: 9 },
    {
      movementType: MovementType.Walk,
      capability: { walkMP: 4, runMP: 6, jumpMP: 0 },
    },
  );
  const payload = events.find(
    (event) => event.type === GameEventType.MovementDeclared,
  )?.payload as IMovementDeclaredPayload | undefined;

  expect(payload).toMatchObject({
    unitId: 'player-1',
    to: target,
    mpUsed: 5,
    heatGenerated: 1,
  });
  expect(next.units['player-1'].position).toEqual(target);
});

it('keeps TSM dormant below the heat-9 activation threshold', () => {
  const target = { q: 5, r: 0 };
  const { next, events } = runScriptedMove(
    createMinimalGrid(6),
    target,
    { hasTSM: true, heat: 8 },
    {
      movementType: MovementType.Walk,
      capability: { walkMP: 4, runMP: 6, jumpMP: 0 },
    },
  );

  expectSingleMovementInvalid(events, 'InsufficientMP');
  expect(next.units['player-1'].position).toEqual({ q: 0, r: 0 });
});
