import {
  GameEventType,
  MovementType,
  PSRTrigger,
  type IMovementDeclaredPayload,
} from '@/types/gameplay';

import { resetTurnState } from '../SimulationRunnerState';
import { createMinimalGrid } from '../SimulationRunnerSupport';
import {
  runScriptedMove,
  psrPayloads,
  expectMovementEnhancementPsrBeforeMovementCommit,
} from './movementPhase.behavior.test-helpers';

it('applies combined active MASC and Supercharger run MP after both failure checks', () => {
  const target = { q: 10, r: 0 };
  const { next, events } = runScriptedMove(
    createMinimalGrid(11),
    target,
    {
      hasMASC: true,
      hasSupercharger: true,
      activeMASC: true,
      activeSupercharger: true,
    },
    {
      movementType: MovementType.Run,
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
    mpUsed: 10,
  });
  expect(next.units['player-1'].position).toEqual(target);
  expect(next.units['player-1'].pendingPSRs).toEqual([]);
  expect(payloads).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        fixedTargetNumber: 3,
        reasonCode: PSRTrigger.MASCFailure,
      }),
      expect.objectContaining({
        fixedTargetNumber: 3,
        reasonCode: PSRTrigger.SuperchargerFailure,
      }),
    ]),
  );
  expectMovementEnhancementPsrBeforeMovementCommit(
    events,
    PSRTrigger.MASCFailure,
  );
  expectMovementEnhancementPsrBeforeMovementCommit(
    events,
    PSRTrigger.SuperchargerFailure,
  );
});

it('uses explicit prior booster use counts for MASC/Supercharger failure target numbers', () => {
  const target = { q: 10, r: 0 };
  const { next, events } = runScriptedMove(
    createMinimalGrid(11),
    target,
    {
      hasMASC: true,
      hasSupercharger: true,
      activeMASC: true,
      activeSupercharger: true,
      mascTurnsUsed: 2,
      superchargerTurnsUsed: 3,
    },
    {
      movementType: MovementType.Run,
      capability: { walkMP: 4, runMP: 6, jumpMP: 0 },
    },
  );
  const payloads = psrPayloads(events);

  expect(next.units['player-1'].pendingPSRs).toEqual([]);
  expect(payloads).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        fixedTargetNumber: 7,
        reasonCode: PSRTrigger.MASCFailure,
      }),
      expect.objectContaining({
        fixedTargetNumber: 11,
        reasonCode: PSRTrigger.SuperchargerFailure,
      }),
    ]),
  );
});

it('advances and decays MASC/Supercharger prior-use counters at turn reset', () => {
  const target = { q: 10, r: 0 };
  const { next } = runScriptedMove(
    createMinimalGrid(11),
    target,
    {
      hasMASC: true,
      hasSupercharger: true,
      activeMASC: true,
      activeSupercharger: true,
      mascTurnsUsed: 1,
      superchargerTurnsUsed: 2,
    },
    {
      movementType: MovementType.Run,
      capability: { walkMP: 4, runMP: 6, jumpMP: 0 },
    },
  );

  const afterUsedTurn = resetTurnState({ ...next, turn: 2 });

  expect(afterUsedTurn.units['player-1']).toMatchObject({
    activeMASC: false,
    activeSupercharger: false,
    mascTurnsUsed: 2,
    superchargerTurnsUsed: 3,
    mascFailureLevelIncreasedLastTurn: true,
    superchargerFailureLevelIncreasedLastTurn: true,
  });

  const afterIdleTurn = resetTurnState({ ...afterUsedTurn, turn: 3 });

  expect(afterIdleTurn.units['player-1']).toMatchObject({
    mascTurnsUsed: 0,
    superchargerTurnsUsed: 1,
    mascFailureLevelIncreasedLastTurn: false,
    superchargerFailureLevelIncreasedLastTurn: false,
  });
});

it('applies explicit Partial Wing jump MP and jump heat support', () => {
  const target = { q: 5, r: 0 };
  const { next, events } = runScriptedMove(
    createMinimalGrid(6),
    target,
    { partialWingJumpBonus: 2 },
    {
      movementType: MovementType.Jump,
      capability: { walkMP: 4, runMP: 6, jumpMP: 3 },
    },
  );
  const payload = events.find(
    (event) => event.type === GameEventType.MovementDeclared,
  )?.payload as IMovementDeclaredPayload | undefined;

  expect(payload).toMatchObject({
    unitId: 'player-1',
    to: target,
    mpUsed: 5,
    heatGenerated: 3,
  });
  expect(next.units['player-1'].position).toEqual(target);
});
