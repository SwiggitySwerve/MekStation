import {
  Facing,
  GameEventType,
  MovementType,
  PSRTrigger,
  type IMovementDeclaredPayload,
} from '@/types/gameplay';
import { TerrainType } from '@/types/gameplay/TerrainTypes';

import { createMinimalGrid } from '../SimulationRunnerSupport';
import {
  setTerrain,
  setElevation,
  runScriptedMove,
  psrPayloads,
} from './movementPhase.behavior.test-helpers';

it('rejects invalid ground movement before committing the bot payload', () => {
  const target = { q: 1, r: 0 };
  const grid = setElevation(createMinimalGrid(3), target, 3);

  const { next, events } = runScriptedMove(grid, target);

  expect(events).toHaveLength(1);
  expect(events[0]).toMatchObject({
    type: GameEventType.MovementInvalid,
    payload: {
      unitId: 'player-1',
      to: target,
      reason: 'TerrainBlocked',
    },
  });
  expect(next.units['player-1'].position).toEqual({ q: 0, r: 0 });
  expect(next.units['player-1'].movementThisTurn).toBe(MovementType.Stationary);
});

it('replaces bot-reported MP and heat with authoritative movement validation', () => {
  const target = { q: 1, r: 0 };
  const grid = setTerrain(createMinimalGrid(3), target, TerrainType.LightWoods);

  const { next, events } = runScriptedMove(grid, target);
  const payload = events.find(
    (event) => event.type === GameEventType.MovementDeclared,
  )?.payload as IMovementDeclaredPayload | undefined;

  expect(payload).toMatchObject({
    unitId: 'player-1',
    to: target,
    mpUsed: 2,
    heatGenerated: 1,
    hexesMoved: 1,
  });
  expect(next.units['player-1'].position).toEqual(target);
  expect(next.units['player-1'].hexesMovedThisTurn).toBe(1);
  expect(next.units['player-1'].heat).toBe(0);
});

it('commits Maneuvering Ace biped lateral shifts through movement validation and event steps', () => {
  const target = { q: 1, r: -1 };
  const { next, events } = runScriptedMove(
    createMinimalGrid(3),
    target,
    {
      facing: Facing.North,
      secondaryFacing: Facing.North,
      abilities: ['maneuvering_ace'],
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
  expect(psrPayloads(events)).not.toContainEqual(
    expect.objectContaining({
      reasonCode: PSRTrigger.ControlledSideslip,
    }),
  );
});

// MegaMek 48fcb2f64 `Entity.checkSideSlip` (Entity.java L14083-L14123) is
// called only for VTOL, hover and WiGE movement (MovePathHandler.java
// L3715-L3727), so a BattleMech never rolls a controlled-sideslip or
// flanking-and-turning check.
it('queues no controlled-sideslip PSR for a BattleMech running lateral shift', () => {
  const target = { q: 1, r: -1 };
  const { next, events } = runScriptedMove(
    createMinimalGrid(3),
    target,
    {
      facing: Facing.North,
      secondaryFacing: Facing.North,
      abilities: ['maneuvering_ace'],
    },
    {
      movementType: MovementType.Run,
      facing: Facing.North,
      capability: { walkMP: 2, runMP: 3, jumpMP: 0 },
    },
  );

  const movementPayload = events.find(
    (event) => event.type === GameEventType.MovementDeclared,
  )?.payload as IMovementDeclaredPayload | undefined;

  expect(movementPayload?.steps).toEqual([
    expect.objectContaining({ kind: 'lateral', direction: 'right' }),
  ]);
  expect(next.units['player-1'].position).toEqual(target);
  expect(next.units['player-1'].pendingPSRs ?? []).toEqual([]);
  expect(psrPayloads(events)).toEqual([]);
});

it('queues no flanking-and-turning PSR for a BattleMech run that turns after moving', () => {
  const target = { q: 1, r: -2 };
  const { next, events } = runScriptedMove(
    createMinimalGrid(4),
    target,
    {
      abilities: ['maneuvering_ace'],
      facing: Facing.North,
      secondaryFacing: Facing.North,
    },
    {
      movementType: MovementType.Run,
      facing: Facing.Northeast,
      capability: { walkMP: 2, runMP: 3, jumpMP: 0 },
    },
  );
  const movementPayload = events.find(
    (event) => event.type === GameEventType.MovementDeclared,
  )?.payload as IMovementDeclaredPayload | undefined;

  expect(movementPayload).toMatchObject({
    unitId: 'player-1',
    to: target,
    facing: Facing.Northeast,
    movementType: MovementType.Run,
    mpUsed: 3,
    hexesMoved: 2,
    straightHexes: 2,
    turningMpCost: 1,
  });
  expect(movementPayload?.steps).toEqual([
    expect.objectContaining({
      kind: 'forward',
      index: 0,
      from: { q: 0, r: 0 },
      to: { q: 0, r: -1 },
    }),
    expect.objectContaining({
      kind: 'turn',
      index: 1,
      at: { q: 0, r: -1 },
      fromFacing: Facing.North,
      toFacing: Facing.Northeast,
    }),
    expect.objectContaining({
      kind: 'forward',
      index: 2,
      from: { q: 0, r: -1 },
      to: target,
    }),
  ]);
  expect(next.units['player-1'].position).toEqual(target);
  expect(next.units['player-1'].pendingPSRs ?? []).toEqual([]);
  expect(psrPayloads(events)).toEqual([]);
});
