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
  GameSide,
  IAttackResolvedPayload,
  IGameEvent,
  GameEventType,
} from '@/types/gameplay';

import { resolveSpecialProjectileHit } from '../phases/weaponAttackFiringModes';
import {
  createPlasmaCannon,
  createLRM10,
  createMRM10,
  sequenceD6Roller,
  SequenceRandom,
  createAmmoBin,
  ScriptedAttackAI,
  buildScenario,
  runPhaseWithResult,
} from './weaponAttackEvents.test-helpers';

it('plasma cannon non-Mek hits remain out-of-scope for special damage lifecycle', () => {
  const weapon = createPlasmaCannon();
  const { state, weaponsByUnit } = buildScenario({
    attackerWeapons: [weapon],
    attackerStateOverride: { gunnery: 0 },
    targetStateOverride: { unitType: 'Vehicle', heat: 4 },
    targetPosition: { q: 5, r: 0 },
  });

  const result = runPhaseWithResult({
    state,
    weaponsByUnit,
    botPlayer: new ScriptedAttackAI(weapon.id),
    random: new SequenceRandom([6, 6, 3, 4, 2, 5]),
  });

  const resolved = result.events.find(
    (event) =>
      event.type === GameEventType.AttackResolved &&
      (event.payload as IAttackResolvedPayload).attackerId === 'player-1',
  ) as IGameEvent & { payload: IAttackResolvedPayload };

  expect(resolved.payload).toMatchObject({
    hit: true,
    damage: 0,
    heat: 7,
  });
  expect(
    result.events.some(
      (event) =>
        event.type === GameEventType.HeatGenerated &&
        (event.payload as { unitId?: string }).unitId === 'opponent-1',
    ),
  ).toBe(false);
  expect(
    result.events.some((event) => event.type === GameEventType.DamageApplied),
  ).toBe(false);
  expect(result.state.units['opponent-1'].heat).toBe(4);
});

it('plasma cannon hits consume source-backed plasma ammunition', () => {
  const weapon = createPlasmaCannon();
  const ammoBin = createAmmoBin({
    binId: 'right-arm-plasma-bin',
    weaponType: 'CLPlasmaCannonAmmo',
    remainingRounds: 2,
  });
  const { state, weaponsByUnit } = buildScenario({
    attackerWeapons: [weapon],
    attackerStateOverride: {
      gunnery: 0,
      ammoState: { [ammoBin.binId]: ammoBin },
    },
    targetStateOverride: { heat: 4 },
    targetPosition: { q: 5, r: 0 },
  });

  const result = runPhaseWithResult({
    state,
    weaponsByUnit,
    botPlayer: new ScriptedAttackAI(weapon.id),
    random: new SequenceRandom([6, 6, 3, 4, 2, 5]),
  });
  const consumed = result.events.find(
    (event) => event.type === GameEventType.AmmoConsumed,
  );

  expect(consumed?.payload).toMatchObject({
    unitId: 'player-1',
    binId: ammoBin.binId,
    weaponType: 'clan-plasma-cannon',
    roundsConsumed: 1,
    roundsRemaining: 1,
  });
  expect(
    result.state.units['player-1'].ammoState?.[ammoBin.binId].remainingRounds,
  ).toBe(1);
  expect(
    result.events.some(
      (event) =>
        event.type === GameEventType.HeatGenerated &&
        (event.payload as { unitId?: string }).unitId === 'opponent-1',
    ),
  ).toBe(false);
  expect(result.state.units['opponent-1'].pendingExternalHeat).toBe(7);
});

it('standard missile salvos use the cluster table with NARC and MRM modifiers', () => {
  const lrm = createLRM10();
  const unmarked = resolveSpecialProjectileHit({
    baseWeapon: lrm,
    shotWeapon: lrm,
    selectedMode: undefined,
    d6Roller: sequenceD6Roller(4, 4),
  });
  const narced = resolveSpecialProjectileHit({
    baseWeapon: lrm,
    shotWeapon: lrm,
    selectedMode: undefined,
    d6Roller: sequenceD6Roller(4, 4),
    clusterContext: {
      attackerTeamId: GameSide.Player,
      targetNarcedBy: [GameSide.Player],
    },
  });
  const narcedThroughTargetEcm = resolveSpecialProjectileHit({
    baseWeapon: lrm,
    shotWeapon: lrm,
    selectedMode: undefined,
    d6Roller: sequenceD6Roller(3, 4),
    clusterContext: {
      attackerTeamId: GameSide.Player,
      targetNarcedBy: [GameSide.Player],
      targetEcmProtected: true,
    },
  });
  const mrm = createMRM10();
  const mrmWithoutApollo = resolveSpecialProjectileHit({
    baseWeapon: mrm,
    shotWeapon: mrm,
    selectedMode: undefined,
    d6Roller: sequenceD6Roller(4, 5),
  });
  const lowProfileTarget = resolveSpecialProjectileHit({
    baseWeapon: lrm,
    shotWeapon: lrm,
    selectedMode: undefined,
    d6Roller: sequenceD6Roller(3, 4),
    clusterContext: {
      targetLowProfile: true,
      attackRoll: 9,
      toHitNumber: 8,
    },
  });
  const lowProfileClearHit = resolveSpecialProjectileHit({
    baseWeapon: lrm,
    shotWeapon: lrm,
    selectedMode: undefined,
    d6Roller: sequenceD6Roller(3, 4),
    clusterContext: {
      targetLowProfile: true,
      attackRoll: 10,
      toHitNumber: 8,
    },
  });

  expect(unmarked).toMatchObject({
    projectileCount: 6,
    weapon: { damage: 6 },
  });
  expect(narced).toMatchObject({
    projectileCount: 8,
    weapon: { damage: 8 },
  });
  expect(narcedThroughTargetEcm).toMatchObject(unmarked);
  expect(mrmWithoutApollo).toMatchObject({
    projectileCount: 8,
    weapon: { damage: 8 },
  });
  expect(lowProfileTarget).toMatchObject({
    projectileCount: 3,
    weapon: { damage: 3 },
  });
  expect(lowProfileClearHit).toMatchObject({
    projectileCount: 6,
    weapon: { damage: 6 },
  });
});
