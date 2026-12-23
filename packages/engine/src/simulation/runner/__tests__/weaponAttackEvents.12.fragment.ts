/**
 * Phase 2 of `add-combat-fidelity-suite` — per-event-type unit tests for
 * `runAttackPhase`'s lifecycle event chain.
 *
 * Spec contract:
 *   openspec/changes/add-combat-fidelity-suite/specs/combat-resolution/spec.md
 *     - "Weapon Attack Lifecycle Events"
 *     - "Location Destruction and Damage Transfer Events"
 *
 * Each test constructs a synthetic minimal scenario (1v1 mech mirror or
 * skewed armor budget) and asserts the discriminated-union payload
 * shape of the events produced by `runAttackPhase`. Determinism is
 * driven by a fixed `SeededRandom` seed; tests never depend on
 * Math.random.
 *
 * This file is intentionally narrow: per-event-type SHAPE assertions.
 * Cross-cutting causal-ordering invariants ("AttackDeclared count ===
 * AttackResolved count over a 5-turn match") live in the integration
 * test at `packages/engine/src/simulation/__tests__/atlasMirrorEventChain.integration.test.ts`.
 */

import {
  IAttackResolvedPayload,
  IGameEvent,
  GameEventType,
} from '@/types/gameplay';

import { resolveSpecialProjectileHit } from '../phases/weaponAttackFiringModes';
import {
  createLBX10,
  sequenceD6Roller,
  SequenceRandom,
  ScriptedAttackAI,
  buildScenario,
  runPhaseWithResult,
} from './weaponAttackEvents.test-helpers';

it('Sandblaster shifts designated cluster-table weapons by source-backed range bands', () => {
  const lbx = createLBX10();
  const clusterMode = lbx.firingModes?.modes.find(
    (mode) => mode.id === 'cluster',
  );
  const baseCluster = resolveSpecialProjectileHit({
    baseWeapon: lbx,
    shotWeapon: lbx,
    selectedMode: clusterMode,
    d6Roller: sequenceD6Roller(4, 4),
  });
  const sandblasterCluster = resolveSpecialProjectileHit({
    baseWeapon: lbx,
    shotWeapon: lbx,
    selectedMode: clusterMode,
    d6Roller: sequenceD6Roller(4, 4),
    clusterContext: {
      sandblasterSPA: true,
      designatedWeaponType: 'LB 10-X AC',
      attackRange: 6,
    },
  });
  const lowProfileCluster = resolveSpecialProjectileHit({
    baseWeapon: lbx,
    shotWeapon: lbx,
    selectedMode: clusterMode,
    d6Roller: sequenceD6Roller(4, 4),
    clusterContext: {
      targetLowProfile: true,
      attackRoll: 8,
      toHitNumber: 8,
    },
  });
  const baseScenario = buildScenario({
    attackerWeapons: [lbx],
    attackerStateOverride: { gunnery: 0 },
    targetPosition: { q: 6, r: 0 },
  });
  const sandblasterScenario = buildScenario({
    attackerWeapons: [lbx],
    attackerStateOverride: {
      abilities: ['sandblaster'],
      designatedWeaponType: 'LB 10-X AC',
      gunnery: 0,
    },
    targetPosition: { q: 6, r: 0 },
  });
  const lowProfileScenario = buildScenario({
    attackerWeapons: [lbx],
    attackerStateOverride: { gunnery: 0 },
    targetStateOverride: { unitQuirks: ['low_profile'] },
    targetPosition: { q: 6, r: 0 },
  });
  const lowProfileGlancingScenario = buildScenario({
    attackerWeapons: [lbx],
    attackerStateOverride: { gunnery: 8 },
    targetStateOverride: { unitQuirks: ['low_profile'] },
    targetPosition: { q: 6, r: 0 },
  });
  const baseResult = runPhaseWithResult({
    ...baseScenario,
    botPlayer: new ScriptedAttackAI(lbx.id, 'cluster'),
    random: new SequenceRandom([6, 6, 4, 4, 1, 1]),
  });
  const sandblasterResult = runPhaseWithResult({
    ...sandblasterScenario,
    botPlayer: new ScriptedAttackAI(lbx.id, 'cluster'),
    random: new SequenceRandom([6, 6, 4, 4, 1, 1]),
  });
  const lowProfileResult = runPhaseWithResult({
    ...lowProfileScenario,
    botPlayer: new ScriptedAttackAI(lbx.id, 'cluster'),
    random: new SequenceRandom([6, 6, 4, 4, 1, 1]),
  });
  const lowProfileGlancingResult = runPhaseWithResult({
    ...lowProfileGlancingScenario,
    botPlayer: new ScriptedAttackAI(lbx.id, 'cluster'),
    random: new SequenceRandom([4, 4, 4, 4, 1, 1]),
  });

  const baseResolved = baseResult.events.find(
    (event) =>
      event.type === GameEventType.AttackResolved &&
      (event.payload as IAttackResolvedPayload).attackerId === 'player-1',
  ) as IGameEvent & { payload: IAttackResolvedPayload };
  const sandblasterResolved = sandblasterResult.events.find(
    (event) =>
      event.type === GameEventType.AttackResolved &&
      (event.payload as IAttackResolvedPayload).attackerId === 'player-1',
  ) as IGameEvent & { payload: IAttackResolvedPayload };
  const lowProfileResolved = lowProfileResult.events.find(
    (event) =>
      event.type === GameEventType.AttackResolved &&
      (event.payload as IAttackResolvedPayload).attackerId === 'player-1',
  ) as IGameEvent & { payload: IAttackResolvedPayload };
  const lowProfileGlancingResolved = lowProfileGlancingResult.events.find(
    (event) =>
      event.type === GameEventType.AttackResolved &&
      (event.payload as IAttackResolvedPayload).attackerId === 'player-1',
  ) as IGameEvent & { payload: IAttackResolvedPayload };

  expect(baseCluster).toMatchObject({
    projectileCount: 6,
    weapon: { damage: 6 },
  });
  expect(sandblasterCluster).toMatchObject({
    projectileCount: 10,
    weapon: { damage: 10 },
  });
  expect(lowProfileCluster).toMatchObject({
    projectileCount: 4,
    weapon: { damage: 4 },
  });
  expect(baseResolved.payload.projectileCount).toBe(6);
  expect(sandblasterResolved.payload.projectileCount).toBe(10);
  // Low Profile cuts the cluster roll by 4 only on a low-profile glancing
  // blow, roll == to-hit or to-hit + 1 (MegaMek 48fcb2f64
  // WeaponHandler.java:2345-2346,2445-2449); quirk presence alone does not.
  expect(lowProfileResolved.payload.roll).toBe(12);
  expect(lowProfileResolved.payload.toHitNumber).toBe(-1);
  expect(lowProfileResolved.payload.projectileCount).toBe(6);
  expect(lowProfileGlancingResolved.payload.roll).toBe(8);
  expect(lowProfileGlancingResolved.payload.toHitNumber).toBe(7);
  expect(lowProfileGlancingResolved.payload.projectileCount).toBe(4);
});
