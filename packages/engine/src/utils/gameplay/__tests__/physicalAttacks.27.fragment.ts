import { createPhysicalAttackDeclaredEvent } from '../gameEvents/statusPhysical';
import { applyEvent, createInitialGameState } from '../gameState';
import { runtimeMovementUnit } from '../gameState/__tests__/runtimeMovementState.helpers';
import {
  Facing,
  GameEventType,
  GamePhase,
  GameSide,
  LockState,
} from './physicalAttacks.test-helpers';

describe('physicalAttacks', () => {
  describe('event reducers (via gameState)', () => {
    function makeState() {
      return {
        ...createInitialGameState('test-game'),
        units: {
          'unit-1': runtimeMovementUnit({
            id: 'unit-1',
            damageThisPhase: 0,
          }),
          'unit-2': runtimeMovementUnit({
            id: 'unit-2',
            side: GameSide.Opponent,
            position: { q: 1, r: 0 },
            facing: Facing.South,
            damageThisPhase: 0,
          }),
        },
      };
    }

    const resolvedHeader = {
      gameId: 'test-game',
      type: GameEventType.PhysicalAttackResolved,
      turn: 1,
      phase: GamePhase.PhysicalAttack,
      actorId: 'unit-1',
    };
    const participants = { attackerId: 'unit-1', targetId: 'unit-2' };

    it('PhysicalAttackDeclared should set attacker to Planning', () => {
      const state = makeState();
      const event = createPhysicalAttackDeclaredEvent(
        'test-game',
        1,
        1,
        'unit-1',
        'unit-2',
        'punch',
        5,
      );
      const newState = applyEvent(state, event);
      expect(newState.units['unit-1'].lockState).toBe(LockState.Planning);
    });

    it('PhysicalAttackResolved (hit) should accumulate damageThisPhase on target', () => {
      const state = makeState();
      const event = {
        ...resolvedHeader,
        id: 'evt-2',
        sequence: 2,
        timestamp: new Date().toISOString(),
        payload: {
          ...participants,
          attackType: 'punch',
          roll: 8,
          toHitNumber: 5,
          hit: true,
          damage: 8,
          location: 'center_torso',
        },
      };
      const newState = applyEvent(state, event);
      expect(newState.units['unit-2'].damageThisPhase).toBe(8);
    });

    it('PhysicalAttackResolved should replay physical displacement payloads', () => {
      const state = makeState();
      const event = {
        ...resolvedHeader,
        id: 'evt-2b',
        sequence: 3,
        timestamp: new Date().toISOString(),
        payload: {
          ...participants,
          attackType: 'push',
          roll: 8,
          toHitNumber: 4,
          hit: true,
          damage: 0,
          displacements: [
            {
              unitId: 'unit-2',
              from: { q: 1, r: 0 },
              to: { q: 1, r: 1 },
              reason: 'push',
            },
            {
              unitId: 'unit-1',
              from: { q: 0, r: 0 },
              to: { q: 1, r: 0 },
              reason: 'push',
            },
          ],
        },
      };
      const newState = applyEvent(state, event);
      expect(newState.units['unit-2'].position).toEqual({ q: 1, r: 1 });
      expect(newState.units['unit-1'].position).toEqual({ q: 1, r: 0 });
    });

    it('PhysicalAttackResolved (miss) should not change state', () => {
      const state = makeState();
      const event = {
        ...resolvedHeader,
        id: 'evt-3',
        sequence: 3,
        timestamp: new Date().toISOString(),
        payload: {
          ...participants,
          attackType: 'punch',
          roll: 3,
          toHitNumber: 5,
          hit: false,
        },
      };
      const newState = applyEvent(state, event);
      expect(newState.units['unit-2'].damageThisPhase).toBe(0);
    });
  });
});
