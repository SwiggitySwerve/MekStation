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

import {
  type IDamageAppliedPayload,
  type ILocationDestroyedPayload,
  type ITransferDamagePayload,
  GameEventType,
} from '@/types/gameplay';

import {
  createAC20,
  buildScenario,
  runPhaseWithResult,
  ScriptedAttackAI,
  SequenceRandom,
} from './weaponAttackEvents.test-helpers';

it('chains one left arm hit through the left torso into the center torso', () => {
  // No armor anywhere and 1 structure per location, so 20 damage cascades.
  const { state, weaponsByUnit } = buildScenario({
    attackerWeapons: [createAC20()],
    targetArmorOverride: {
      head: 0,
      center_torso: 0,
      center_torso_rear: 0,
      left_torso: 0,
      left_torso_rear: 0,
      right_torso: 0,
      right_torso_rear: 0,
      left_arm: 0,
      right_arm: 0,
      left_leg: 0,
      right_leg: 0,
    },
    targetStructureOverride: {
      head: 1,
      center_torso: 1,
      left_torso: 1,
      right_torso: 1,
      left_arm: 1,
      right_arm: 1,
      left_leg: 1,
      right_leg: 1,
    },
  });
  // To hit 6+6, then a location roll of 5+5: the left arm.
  const { events } = runPhaseWithResult({
    state,
    weaponsByUnit,
    botPlayer: new ScriptedAttackAI('ac-20-test'),
    random: new SequenceRandom([6, 6, 5, 5]),
  });

  const chain = events.flatMap((event) => {
    if (event.type === GameEventType.DamageApplied) {
      const { unitId, location } = event.payload as IDamageAppliedPayload;
      return [`${unitId} damage ${location}`];
    }
    if (event.type === GameEventType.LocationDestroyed) {
      const { unitId, location, viaTransfer } =
        event.payload as ILocationDestroyedPayload;
      return [`${unitId} destroyed ${location} viaTransfer:${viaTransfer}`];
    }
    if (event.type === GameEventType.TransferDamage) {
      const { unitId, fromLocation, toLocation, damage } =
        event.payload as ITransferDamagePayload;
      return [`${unitId} ${fromLocation} -> ${toLocation} ${damage}`];
    }
    return [];
  });

  // The left arm is reported destroyed again when its side torso goes.
  expect(chain).toEqual([
    'opponent-1 damage left_arm',
    'opponent-1 destroyed left_arm viaTransfer:false',
    'opponent-1 left_arm -> left_torso 19',
    'opponent-1 damage left_torso',
    'opponent-1 destroyed left_torso viaTransfer:true',
    'opponent-1 destroyed left_arm viaTransfer:false',
    'opponent-1 left_torso -> center_torso 18',
    'opponent-1 damage center_torso',
    'opponent-1 destroyed center_torso viaTransfer:true',
  ]);
});
