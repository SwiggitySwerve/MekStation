/**
 * Behavior-class coverage for runner physical attacks that are supported by
 * the shared physical-attack rules but historically skipped by the runner.
 */

import {
  GameEventType,
  type IUnitDestroyedPayload,
  MovementType,
} from '@/types/gameplay';

import {
  createPhysicalGrid,
  runPhase,
  resolvedPayload,
} from './physicalAttackRunner.behavior.test-helpers';

it('destroys the DFA attacker when miss displacement is impossible', () => {
  const { events, result } = runPhase('dfa', {
    attacker: {
      movementThisTurn: MovementType.Jump,
      hexesMovedThisTurn: 4,
      piloting: 12,
    },
    target: {
      piloting: 12,
    },
    grid: createPhysicalGrid({ blockDfaDisplacement: true }),
  });
  const destroyed = events.find(
    (event) =>
      event.type === GameEventType.UnitDestroyed &&
      (event.payload as IUnitDestroyedPayload).unitId === 'player-1',
  );
  const psrEvents = events.filter(
    (event) => event.type === GameEventType.PSRTriggered,
  );
  const payload = destroyed?.payload as IUnitDestroyedPayload | undefined;

  expect(resolvedPayload(events)).toMatchObject({
    attackType: 'dfa',
    hit: false,
    roll: 8,
    toHitNumber: 15,
  });
  expect(resolvedPayload(events).displacements).toBeUndefined();
  expect(payload).toMatchObject({
    unitId: 'player-1',
    cause: 'impossible_displacement',
  });
  expect(payload?.killerUnitId).toBeUndefined();
  expect(psrEvents).toHaveLength(0);
  expect(result.units['player-1'].destroyed).toBe(true);
  expect(result.units['player-1'].position).toEqual({ q: 0, r: 0 });
});
