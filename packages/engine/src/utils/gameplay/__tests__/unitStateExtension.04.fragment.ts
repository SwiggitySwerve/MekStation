import {
  GameEventType,
  type IUnitGameState,
  type INeuralInterfaceStateChangedPayload,
  type IStartupAttemptPayload,
  type IAmmoConsumedPayload,
} from '@/types/gameplay';

import { applyEvent } from '../gameState';
import {
  createStateWithUnit,
  makeEvent,
} from './unitStateExtension.test-helpers';

describe('Phase 4: IUnitGameState Extension', () => {
  describe('StartupAttempt reducer', () => {
    it.each([
      ['clears shutdown on successful startup', 9, true, false],
      ['keeps shutdown on failed startup', 3, false, true],
    ])('%s', (_name, roll, success, shutdown) => {
      const state = createStateWithUnit({ shutdown: true });
      const event = makeEvent(GameEventType.StartupAttempt, {
        unitId: 'unit-1',
        targetNumber: 6,
        roll,
        success,
      } satisfies IStartupAttemptPayload);

      const result = applyEvent(state, event);
      expect(result.units['unit-1'].shutdown).toBe(shutdown);
    });
  });

  describe('AmmoConsumed reducer', () => {
    it('decrements ammo bin rounds', () => {
      const state = createStateWithUnit({
        ammoState: {
          'bin-1': {
            binId: 'bin-1',
            weaponType: 'SRM 6',
            location: 'left_torso',
            remainingRounds: 15,
            maxRounds: 15,
            isExplosive: true,
          },
        },
      });

      const event = makeEvent(GameEventType.AmmoConsumed, {
        unitId: 'unit-1',
        binId: 'bin-1',
        weaponType: 'SRM 6',
        roundsConsumed: 1,
        roundsRemaining: 14,
      } satisfies IAmmoConsumedPayload);

      const result = applyEvent(state, event);
      expect(result.units['unit-1'].ammoState?.['bin-1'].remainingRounds).toBe(
        14,
      );
    });

    it('handles non-existent bin gracefully', () => {
      const state = createStateWithUnit();
      const event = makeEvent(GameEventType.AmmoConsumed, {
        unitId: 'unit-1',
        binId: 'nonexistent',
        weaponType: 'SRM 6',
        roundsConsumed: 1,
        roundsRemaining: 14,
      } satisfies IAmmoConsumedPayload);

      const result = applyEvent(state, event);
      expect(result).toBe(state);
    });
  });

  describe('PhysicalAttack reducers', () => {
    it('PhysicalAttackResolved miss returns state unchanged', () => {
      const state = createStateWithUnit();
      const event = makeEvent(GameEventType.PhysicalAttackResolved, {
        attackerId: 'unit-1',
        targetId: 'unit-2',
        attackType: 'kick',
        roll: 3,
        toHitNumber: 7,
        hit: false,
      });

      const result = applyEvent(state, event);
      expect(result).toBe(state);
    });
  });

  describe('NeuralInterfaceStateChanged reducer', () => {
    it.each([
      [
        'records represented jack-out state for VDNI/BVDNI combat gates',
        'vdni',
        true,
        false,
        'pilot_jacked_out',
        false,
      ],
      [
        'records represented jack-in state after a disconnected seed',
        'bvdni',
        false,
        true,
        'pilot_jacked_in',
        true,
      ],
    ] as const)('%s', (_name, ability, before, active, reason, expected) => {
      const state = createStateWithUnit({
        abilities: [ability],
        neuralInterfaceActive: before,
      });
      const event = makeEvent(GameEventType.NeuralInterfaceStateChanged, {
        unitId: 'unit-1',
        active,
        turn: 1,
        reason,
      } satisfies INeuralInterfaceStateChangedPayload);

      const result = applyEvent(state, event);

      expect(result.units['unit-1'].neuralInterfaceActive).toBe(expected);
    });

    it('ignores neural-interface state changes for unknown units', () => {
      const state = createStateWithUnit({ neuralInterfaceActive: true });
      const event = makeEvent(GameEventType.NeuralInterfaceStateChanged, {
        unitId: 'missing-unit',
        active: false,
        turn: 1,
        reason: 'test_fixture',
      } satisfies INeuralInterfaceStateChangedPayload);

      const result = applyEvent(state, event);

      expect(result).toBe(state);
    });
  });

  describe('weaponsFiredThisTurn reset', () => {
    it('resets on TurnStarted', () => {
      const state = createStateWithUnit({
        weaponsFiredThisTurn: ['medium_laser_1', 'ac20'],
      });

      const event = makeEvent(GameEventType.TurnStarted, {}, { turn: 2 });

      const result = applyEvent(state, event);
      expect(result.units['unit-1'].weaponsFiredThisTurn).toEqual([]);
    });
  });

  describe('9 new GameEventType values exist', () => {
    const expectedTypes = [
      'critical_hit_resolved',
      'psr_triggered',
      'psr_resolved',
      'unit_fell',
      'physical_attack_declared',
      'physical_attack_resolved',
      'shutdown_check',
      'startup_attempt',
      'ammo_consumed',
    ];

    it.each(expectedTypes)('GameEventType includes %s', (typeValue) => {
      const allValues = Object.values(GameEventType);
      expect(allValues).toContain(typeValue);
    });
  });
});
