/**
 * Phase 2 of `add-combat-fidelity-suite` — per-event-type unit tests for
 * `runAttackPhase`'s lifecycle event chain.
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

import { FiringArc } from '@/types/gameplay';

import { resolveAMSInterception } from '../phases/weaponAttackAMS';
import { resolveSpecialProjectileHit } from '../phases/weaponAttackFiringModes';
import {
  createAMS,
  createLRM10,
  sequenceD6Roller,
  createAmmoBin,
} from './weaponAttackEvents.test-helpers';

it('only lets target AMS intercept from its mounted firing arc when arc state is available', () => {
  const lrm = createLRM10();
  const ams = createAMS();
  const amsBin = createAmmoBin({
    binId: 'ams-bin',
    weaponType: 'ams',
    remainingRounds: 2,
  });

  const frontArcAMS = resolveSpecialProjectileHit({
    baseWeapon: lrm,
    shotWeapon: lrm,
    selectedMode: undefined,
    d6Roller: sequenceD6Roller(3, 4),
    clusterContext: {
      incomingAttackArc: FiringArc.Front,
      targetWeapons: [{ ...ams, mountingArc: FiringArc.Front }],
      targetAmmoState: { [amsBin.binId]: amsBin },
    },
  });
  const rearArcAMS = resolveSpecialProjectileHit({
    baseWeapon: lrm,
    shotWeapon: lrm,
    selectedMode: undefined,
    d6Roller: sequenceD6Roller(3, 4),
    clusterContext: {
      incomingAttackArc: FiringArc.Front,
      targetWeapons: [{ ...ams, mountingArc: FiringArc.Rear }],
      targetAmmoState: { [amsBin.binId]: amsBin },
    },
  });

  expect(frontArcAMS.amsInterception?.amsWeaponId).toBe(ams.id);
  expect(frontArcAMS.projectileCount).toBe(3);
  expect(rearArcAMS.amsInterception).toBeUndefined();
  expect(rearArcAMS.projectileCount).toBe(6);
});

it('filters multi-arc arm-mounted AMS by the unioned front+side coverage (audit C-8)', () => {
  const lrm = createLRM10();
  const ams = createAMS();
  const amsBin = createAmmoBin({
    binId: 'ams-bin',
    weaponType: 'ams',
    remainingRounds: 2,
  });
  const leftArmAMS = {
    ...ams,
    mountingArcs: [FiringArc.Front, FiringArc.Left],
  };

  const leftArcIntercept = resolveSpecialProjectileHit({
    baseWeapon: lrm,
    shotWeapon: lrm,
    selectedMode: undefined,
    d6Roller: sequenceD6Roller(3, 4),
    clusterContext: {
      incomingAttackArc: FiringArc.Left,
      targetWeapons: [leftArmAMS],
      targetAmmoState: { [amsBin.binId]: amsBin },
    },
  });
  const rearArcMiss = resolveSpecialProjectileHit({
    baseWeapon: lrm,
    shotWeapon: lrm,
    selectedMode: undefined,
    d6Roller: sequenceD6Roller(3, 4),
    clusterContext: {
      incomingAttackArc: FiringArc.Rear,
      targetWeapons: [leftArmAMS],
      targetAmmoState: { [amsBin.binId]: amsBin },
    },
  });

  expect(leftArcIntercept.amsInterception?.amsWeaponId).toBe(ams.id);
  expect(leftArcIntercept.projectileCount).toBe(3);
  expect(rearArcMiss.amsInterception).toBeUndefined();
  expect(rearArcMiss.projectileCount).toBe(6);
});

it('honors an explicit defender-selected AMS id when the selected mount is eligible', () => {
  const firstAms = createAMS('ams-0');
  const selectedAms = createAMS('ams-1');
  const amsBin = createAmmoBin({
    binId: 'ams-bin',
    weaponType: 'ams',
    remainingRounds: 2,
  });

  const interception = resolveAMSInterception({
    incomingProjectiles: 6,
    rackSize: 10,
    clusterRoll: 7,
    clusterModifier: 0,
    clusterDice: [3, 4],
    incomingAttackArc: FiringArc.Front,
    targetWeapons: [firstAms, selectedAms],
    targetAmmoState: { [amsBin.binId]: amsBin },
    selectedAMSWeaponId: selectedAms.id,
  });

  expect(interception?.amsWeaponId).toBe(selectedAms.id);
  expect(interception?.projectilesRemaining).toBe(3);
});

it('does not fall back to automatic AMS selection when an explicit choice is ineligible', () => {
  const eligibleAms = createAMS('ams-0');
  const rearAms = {
    ...createAMS('ams-1'),
    mountingArc: FiringArc.Rear,
  };
  const amsBin = createAmmoBin({
    binId: 'ams-bin',
    weaponType: 'ams',
    remainingRounds: 2,
  });

  const automaticInterception = resolveAMSInterception({
    incomingProjectiles: 6,
    rackSize: 10,
    clusterRoll: 7,
    clusterModifier: 0,
    clusterDice: [3, 4],
    incomingAttackArc: FiringArc.Front,
    targetWeapons: [eligibleAms, rearAms],
    targetAmmoState: { [amsBin.binId]: amsBin },
  });
  const selectedOutOfArcInterception = resolveAMSInterception({
    incomingProjectiles: 6,
    rackSize: 10,
    clusterRoll: 7,
    clusterModifier: 0,
    clusterDice: [3, 4],
    incomingAttackArc: FiringArc.Front,
    targetWeapons: [eligibleAms, rearAms],
    targetAmmoState: { [amsBin.binId]: amsBin },
    selectedAMSWeaponId: rearAms.id,
  });

  expect(automaticInterception?.amsWeaponId).toBe(eligibleAms.id);
  expect(selectedOutOfArcInterception).toBeUndefined();
});

it('never lowers the AMS cluster roll below the table minimum of 2', () => {
  const amsBin = createAmmoBin({
    binId: 'ams-bin',
    weaponType: 'ams',
    remainingRounds: 2,
  });

  const interception = resolveAMSInterception({
    incomingProjectiles: 1,
    rackSize: 2,
    clusterRoll: 2,
    clusterModifier: 0,
    clusterDice: [1, 1],
    incomingAttackArc: FiringArc.Front,
    targetWeapons: [createAMS()],
    targetAmmoState: { [amsBin.binId]: amsBin },
  });

  expect(interception?.clusterModifier).toBe(-4);
  expect(interception?.modifiedClusterRoll).toBe(2);
  expect(interception?.projectilesRemaining).toBe(1);
  expect(interception?.projectilesIntercepted).toBe(0);
  expect(interception?.ammoConsumed).toBe(1);
});
