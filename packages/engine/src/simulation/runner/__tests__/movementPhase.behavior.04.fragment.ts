import {
  GameEventType,
  MovementType,
  PSRTrigger,
  type IMovementDeclaredPayload,
} from '@/types/gameplay';

import { createMinimalGrid } from '../SimulationRunnerSupport';
import {
  fixedRandom,
  runScriptedMove,
  psrPayloads,
  expectMovementEnhancementPsrBeforeMovementCommit,
  expectSingleMovementInvalid,
} from './movementPhase.behavior.test-helpers';

it('applies explicit active MASC run MP after its failure check', () => {
  const target = { q: 8, r: 0 };
  const { next, events } = runScriptedMove(
    createMinimalGrid(9),
    target,
    { hasMASC: true, activeMASC: true },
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
    mpUsed: 8,
  });
  expect(next.units['player-1'].position).toEqual(target);
  expect(next.units['player-1'].pendingPSRs).toEqual([]);
  expect(payloads).toContainEqual(
    expect.objectContaining({
      fixedTargetNumber: 3,
      unitId: 'player-1',
      reasonCode: PSRTrigger.MASCFailure,
      triggerSource: PSRTrigger.MASCFailure,
    }),
  );
  expectMovementEnhancementPsrBeforeMovementCommit(
    events,
    PSRTrigger.MASCFailure,
  );
});

it('damages the legs and plans again when an active MASC fails its check', () => {
  const { next, events } = runScriptedMove(
    createMinimalGrid(9),
    { q: 8, r: 0 },
    { hasMASC: true, activeMASC: true },
    {
      movementType: MovementType.Run,
      capability: { walkMP: 4, runMP: 6, jumpMP: 0 },
      random: fixedRandom(0),
    },
  );
  expect(
    events
      .filter((event) => event.type === GameEventType.CriticalHitResolved)
      .map((event) => (event.payload as { location: string }).location),
  ).toEqual(['left_leg', 'right_leg']);
  // Hip or leg hits left too little MP for the same move, so nothing moves.
  expect(psrPayloads(events)[0]).toMatchObject({
    reasonCode: PSRTrigger.MASCFailure,
  });
  expect(next.units['player-1']).toMatchObject({
    mascUsedThisTurn: true,
    prone: false,
  });
});

it('keeps inactive MASC from expanding run MP', () => {
  const target = { q: 8, r: 0 };
  const { next, events } = runScriptedMove(
    createMinimalGrid(9),
    target,
    { hasMASC: true },
    {
      movementType: MovementType.Run,
      capability: { walkMP: 4, runMP: 6, jumpMP: 0 },
    },
  );

  expectSingleMovementInvalid(events, 'InsufficientMP');
  expect(next.units['player-1'].position).toEqual({ q: 0, r: 0 });
});

it('does not queue MASC or Supercharger failure PSRs for validation-rejected boosted run movement', () => {
  const target = { q: 11, r: 0 };
  const { next, events } = runScriptedMove(
    createMinimalGrid(12),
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

  expectSingleMovementInvalid(events, 'InsufficientMP');
  expect(psrPayloads(events)).toEqual([]);
  expect(next.units['player-1']).toMatchObject({
    position: { q: 0, r: 0 },
    movementThisTurn: MovementType.Stationary,
    hexesMovedThisTurn: 0,
    heat: 0,
    damageThisPhase: 0,
    pendingPSRs: [],
  });
  expect(
    events.some((event) => event.type === GameEventType.MovementDeclared),
  ).toBe(false);
  expect(
    events.some(
      (event) =>
        event.type === GameEventType.PSRTriggered ||
        event.type === GameEventType.PSRResolved,
    ),
  ).toBe(false);
});
