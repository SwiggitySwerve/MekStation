/**
 * An old hosted match sends an enemy's move after the phase that locked it. A
 * walk that was to end prone has then ended.
 */
import {
  GameEventType,
  GamePhase,
  MovementType,
  type IGameEvent,
  type IMovementDeclaredPayload,
} from '@/types/gameplay';

import { createGameSession } from '../gameSession';
import { applyEvent } from '../gameState';
import { makeConfig, makeUnits } from './gameSessionMovementUnits.test-helpers';

const UNIT = 'player-1';

function afterWalk(phase: GamePhase, stuck = false) {
  const { currentState } = createGameSession(makeConfig(), makeUnits());
  const unit = currentState.units[UNIT]!;
  const from = unit.position;
  const to = { q: from.q, r: from.r - 1 };
  const payload = {
    unitId: UNIT,
    from,
    to,
    path: [from, to],
    facing: unit.facing,
    movementType: MovementType.Walk,
    mpUsed: 2,
    heatGenerated: 1,
    goProneAttempt: true,
  } as unknown as IMovementDeclaredPayload;
  return applyEvent(
    {
      ...currentState,
      phase,
      units: {
        ...currentState.units,
        [UNIT]: { ...unit, ...(stuck ? { isStuck: true } : {}) },
      },
    },
    {
      id: 'late',
      gameId: 'g',
      sequence: 9,
      timestamp: '',
      turn: 1,
      phase: GamePhase.Movement,
      type: GameEventType.MovementDeclared,
      actorId: UNIT,
      payload,
    } as IGameEvent,
  ).units[UNIT]!;
}

it('leaves the drop for the lock while the move is under way', () => {
  expect(afterWalk(GamePhase.Movement)).toMatchObject({
    prone: false,
    goingProne: true,
  });
});

it('drops the unit when the move arrives after its phase', () => {
  const unit = afterWalk(GamePhase.WeaponAttack);
  expect(unit.prone).toBe(true);
  expect(unit.goingProne).toBeUndefined();
});

it('keeps a unit up that bogged down on the way', () => {
  expect(afterWalk(GamePhase.WeaponAttack, true).prone).toBeFalsy();
});
