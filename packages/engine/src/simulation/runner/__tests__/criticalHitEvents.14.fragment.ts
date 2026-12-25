/**
 * Phase 3 of `add-combat-fidelity-suite` — per-event-type unit tests
 * for `runAttackPhase`'s critical-hit event chain plus direct
 * `resolveDamage` dispatch tests.
 *
 * Determinism strategy:
 *   - Layer 1 (resolveDamage): a custom `D6Roller` closure returns a
 *     scripted sequence so the 2d6 trigger + slot-selection roll are
 *     fully predictable.
 *   - Layer 2 (runAttackPhase): a fixed `SeededRandom` seed picks the
 *     to-hit + hit-location rolls; the test asserts on the structural
 *     event chain (causal ordering, count parity) rather than which
 *     specific slot is destroyed.
 */

import type { CriticalHitEvent } from '@/utils/gameplay/criticalHitResolution/types';

import { type IGameEvent, type IGameState } from '@/types/gameplay';
import {
  electronicWarfareFromUnits,
  isStealthArmorActive,
} from '@/utils/gameplay/electronicWarfare';
import { applyEvent } from '@/utils/gameplay/gameState/gameStateReducer';

import { emitCritEvents } from '../phases/weaponAttackHelpers';
// =============================================================================
// Scripted-roller helpers
// =============================================================================
/**
 * Build a `D6Roller` that returns a scripted sequence of d6 values.
 * After the scripted values are exhausted, the roller falls back to
 * the supplied `tail` value (default: 1) so cluster cascades that
 * out-roll the script don't crash.
 *
 * Example: `scriptedRoller([4, 4, 1])` returns 4, 4, 1, 1, 1, ...
 *   - first two calls: roll1=4, roll2=4 → 2d6 sum = 8 (crit triggers)
 *   - third call: slot-selection d6 = 1 → idx (1-1) % 7 = 0 (engine slot)
 */
import { buildPrimedRunnerScenario } from './criticalHitEvents.test-helpers';

it('replay deactivates same-unit ECM suites from represented ECM equipment critical events', () => {
  const scenario = buildPrimedRunnerScenario();
  const state: IGameState = {
    ...scenario.state,
    units: {
      ...scenario.state.units,
      'opponent-1': {
        ...scenario.state.units['opponent-1'],
        ecmSuites: [
          {
            type: 'guardian' as const,
            sourceEquipmentId: 'ISGuardianECMSuite',
          },
          { type: 'angel' as const, sourceEquipmentId: 'ISAngelECMSuite' },
        ],
      },
      'player-1': {
        ...scenario.state.units['player-1'],
        ecmSuites: [
          {
            type: 'guardian' as const,
            sourceEquipmentId: 'ISGuardianECMSuite',
          },
        ],
      },
    },
  };
  const criticalEvents: CriticalHitEvent[] = [
    {
      type: 'critical_hit_resolved',
      payload: {
        unitId: 'opponent-1',
        location: 'right_torso',
        slotIndex: 0,
        componentType: 'equipment',
        componentName: 'Guardian ECM Suite',
        effect: 'Equipment destroyed: Guardian ECM Suite',
        destroyed: true,
      },
    },
  ];
  const events: IGameEvent[] = [];

  emitCritEvents({
    events,
    gameId: state.gameId,
    turn: state.turn,
    attackerId: 'player-1',
    targetId: 'opponent-1',
    critEvents: criticalEvents,
    targetAlreadyDestroyed: false,
  });

  const replayed = events.reduce(applyEvent, state);

  expect(replayed.units['opponent-1'].destroyedEquipment).toContain(
    'Guardian ECM Suite',
  );
  expect(
    electronicWarfareFromUnits(replayed.units)
      .ecmSuites.map((suite) => suite.entityId)
      .sort(),
  ).toEqual(['opponent-1:ISAngelECMSuite:1', 'player-1:ISGuardianECMSuite:0']);
});

it('replay removes own operational ECM state required by BattleMech stealth armor', () => {
  const scenario = buildPrimedRunnerScenario();
  const target = scenario.state.units['opponent-1'];
  const state: IGameState = {
    ...scenario.state,
    units: {
      ...scenario.state.units,
      'opponent-1': {
        ...target,
        hasStealthArmor: true,
        ecmSuites: [
          {
            type: 'guardian' as const,
            sourceEquipmentId: 'ISGuardianECMSuite',
          },
        ],
      },
      'player-1': {
        ...scenario.state.units['player-1'],
        ecmSuites: [
          {
            type: 'guardian' as const,
            sourceEquipmentId: 'ISGuardianECMSuite',
          },
        ],
      },
    },
  };
  const criticalEvents: CriticalHitEvent[] = [
    {
      type: 'critical_hit_resolved',
      payload: {
        unitId: 'opponent-1',
        location: 'right_torso',
        slotIndex: 0,
        componentType: 'equipment',
        componentName: 'Guardian ECM Suite',
        effect: 'Equipment destroyed: Guardian ECM Suite',
        destroyed: true,
      },
    },
  ];
  const events: IGameEvent[] = [];

  expect(isStealthArmorActive(state.units['opponent-1'])).toBe(true);

  emitCritEvents({
    events,
    gameId: state.gameId,
    turn: state.turn,
    attackerId: 'player-1',
    targetId: 'opponent-1',
    critEvents: criticalEvents,
    targetAlreadyDestroyed: false,
  });

  const replayed = events.reduce(applyEvent, state);

  expect(replayed.units['opponent-1'].hasStealthArmor).toBe(true);
  expect(isStealthArmorActive(replayed.units['opponent-1'])).toBe(false);
  expect(
    electronicWarfareFromUnits(replayed.units).ecmSuites.map(
      (suite) => suite.entityId,
    ),
  ).toEqual(['player-1:ISGuardianECMSuite:0']);
});
