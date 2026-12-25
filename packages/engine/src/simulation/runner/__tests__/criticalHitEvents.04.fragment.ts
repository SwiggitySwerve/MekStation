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

import type { CriticalSlotManifest } from '@/utils/gameplay/criticalHitResolution/types';

import {
  FiringArc,
  GameEventType,
  type IAmmoExplosionPayload,
  type ICriticalHitResolvedPayload,
  type IDamageAppliedPayload,
  type IGameEvent,
} from '@/types/gameplay';
import { buildCriticalSlotManifest } from '@/utils/gameplay/criticalHitResolution';

import type { IWeapon } from '../../ai/types';

import { resolveWeaponHit } from '../phases/weaponAttackHitResolution';
import { DEFAULT_COMPONENT_DAMAGE } from '../SimulationRunnerConstants';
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
import {
  buildPrimedRunnerScenario,
  createCritProbeWeapon,
  scriptedRoller,
} from './criticalHitEvents.test-helpers';

it('cascades represented RISC Emergency Coolant System critical explosions while preserving damaged-system state', () => {
  const scenario = buildPrimedRunnerScenario();
  const manifest = buildCriticalSlotManifest({
    right_torso: [
      {
        slotIndex: 0,
        componentType: 'equipment',
        componentName: 'RISC Emergency Coolant System',
        destroyed: false,
        explosionDamage: 5,
        explosionRequiresSecondaryEffects: true,
      },
    ],
  });
  const manifestsByUnit = new Map<string, CriticalSlotManifest>([
    ['opponent-1', manifest],
  ]);
  const events: IGameEvent[] = [];

  const next = resolveWeaponHit({
    currentState: scenario.state,
    events,
    gameId: scenario.state.gameId,
    unitId: 'player-1',
    targetId: 'opponent-1',
    weaponId: 'emergency-coolant-crit-probe',
    weapon: createCritProbeWeapon('emergency-coolant-crit-probe'),
    attackRoll: 12,
    toHitNumber: 2,
    firingArc: FiringArc.Front,
    partialCover: false,
    d6Roller: scriptedRoller([3, 3, 4, 4, 1]),
    getOrSeedManifest: () => manifest,
    manifestsByUnit,
    weaponsByUnit: new Map<string, readonly IWeapon[]>([
      ['player-1', [createCritProbeWeapon('emergency-coolant-crit-probe')]],
      ['opponent-1', []],
    ]),
  });

  const resolved = events.find(
    (event) => event.type === GameEventType.CriticalHitResolved,
  ) as IGameEvent & { payload: ICriticalHitResolvedPayload };
  const explosion = events.find(
    (event) => event.type === GameEventType.AmmoExplosion,
  ) as IGameEvent & { payload: IAmmoExplosionPayload };
  const postExplosionDamage = events
    .slice(events.indexOf(explosion) + 1)
    .filter((event) => event.type === GameEventType.DamageApplied)
    .map((event) => event.payload as IDamageAppliedPayload);

  expect(resolved.payload).toMatchObject({
    componentType: 'equipment',
    componentName: 'RISC Emergency Coolant System',
    effect: 'Equipment explosion: RISC Emergency Coolant System (5 damage)',
    destroyed: true,
    explosionDamage: 5,
  });
  expect(explosion.payload).toMatchObject({
    unitId: 'opponent-1',
    location: 'right_torso',
    equipmentName: 'RISC Emergency Coolant System',
    damage: 5,
    source: 'CritInduced',
  });
  expect(postExplosionDamage).toEqual([
    expect.objectContaining({
      location: 'right_torso',
      damage: 5,
      structureRemaining: 11,
      locationDestroyed: false,
    }),
  ]);
  expect(next.units['opponent-1'].componentDamage).toEqual({
    ...(scenario.state.units['opponent-1'].componentDamage ??
      DEFAULT_COMPONENT_DAMAGE),
    emergencyCoolantSystemDamaged: true,
  });
  expect(next.units['opponent-1'].structure.right_torso).toBe(11);
});

it('cascades represented Blue Shield critical explosions through runner damage events', () => {
  const scenario = buildPrimedRunnerScenario();
  const manifest = buildCriticalSlotManifest({
    right_torso: [
      {
        slotIndex: 0,
        componentType: 'equipment',
        componentName: 'Blue Shield Particle Field Damper',
        destroyed: false,
        explosionDamage: 5,
      },
    ],
  });
  const manifestsByUnit = new Map<string, CriticalSlotManifest>([
    ['opponent-1', manifest],
  ]);
  const events: IGameEvent[] = [];

  const next = resolveWeaponHit({
    currentState: scenario.state,
    events,
    gameId: scenario.state.gameId,
    unitId: 'player-1',
    targetId: 'opponent-1',
    weaponId: 'blue-shield-crit-probe',
    weapon: createCritProbeWeapon('blue-shield-crit-probe'),
    attackRoll: 12,
    toHitNumber: 2,
    firingArc: FiringArc.Front,
    partialCover: false,
    // Hit location 3+3 = right_torso, crit trigger 4+4 = one crit.
    d6Roller: scriptedRoller([3, 3, 4, 4, 1]),
    getOrSeedManifest: () => manifest,
    manifestsByUnit,
    weaponsByUnit: new Map<string, readonly IWeapon[]>([
      ['player-1', [createCritProbeWeapon('blue-shield-crit-probe')]],
      ['opponent-1', []],
    ]),
  });

  const resolved = events.find(
    (event) => event.type === GameEventType.CriticalHitResolved,
  ) as IGameEvent & { payload: ICriticalHitResolvedPayload };
  const explosionIndex = events.findIndex(
    (event) => event.type === GameEventType.AmmoExplosion,
  );
  const explosion = events[explosionIndex] as IGameEvent & {
    payload: IAmmoExplosionPayload;
  };
  const postExplosionDamage = events
    .slice(explosionIndex + 1)
    .filter((event) => event.type === GameEventType.DamageApplied)
    .map((event) => event.payload as IDamageAppliedPayload);

  expect(resolved.payload).toMatchObject({
    componentType: 'equipment',
    componentName: 'Blue Shield Particle Field Damper',
    effect: 'Equipment explosion: Blue Shield Particle Field Damper (5 damage)',
    destroyed: true,
    explosionDamage: 5,
  });
  expect(explosion.payload).toMatchObject({
    unitId: 'opponent-1',
    location: 'right_torso',
    equipmentName: 'Blue Shield Particle Field Damper',
    damage: 5,
    source: 'CritInduced',
  });
  expect(explosion.payload).not.toHaveProperty('binId');
  expect(postExplosionDamage).toEqual([
    expect.objectContaining({
      location: 'right_torso',
      damage: 5,
      structureRemaining: 11,
      locationDestroyed: false,
    }),
  ]);
  expect(next.units['opponent-1'].structure.right_torso).toBe(11);
});
