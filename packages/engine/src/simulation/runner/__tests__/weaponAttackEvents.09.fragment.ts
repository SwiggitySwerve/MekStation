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
  IAttackDeclaredPayload,
  IAttackResolvedPayload,
  IGameEvent,
  GameEventType,
} from '@/types/gameplay';

import type { IWeapon } from '../../ai/types';

import { resolveSpecialProjectileHit } from '../phases/weaponAttackFiringModes';
import {
  createMediumLaser,
  createLRM10,
  sequenceD6Roller,
  SequenceRandom,
  ScriptedAttackAI,
  buildScenario,
  runPhaseWithResult,
} from './weaponAttackEvents.test-helpers';

it('iNARC haywire pods apply the source-backed attacker to-hit penalty', () => {
  const laser = createMediumLaser();
  const baseline = buildScenario({
    attackerWeapons: [laser],
  });
  const { state, weaponsByUnit } = buildScenario({
    attackerWeapons: [laser],
    attackerStateOverride: {
      iNarcPods: [{ teamId: GameSide.Opponent, podType: 'haywire' }],
    },
  });

  const baselineResult = runPhaseWithResult({
    state: baseline.state,
    weaponsByUnit: baseline.weaponsByUnit,
    botPlayer: new ScriptedAttackAI(laser.id),
    random: new SequenceRandom([6, 6, 1, 1]),
  });
  const result = runPhaseWithResult({
    state,
    weaponsByUnit,
    botPlayer: new ScriptedAttackAI(laser.id),
    random: new SequenceRandom([6, 6, 1, 1]),
  });

  const declared = result.events.find(
    (event) => event.type === GameEventType.AttackDeclared,
  ) as IGameEvent & { payload: IAttackDeclaredPayload };
  const baselineDeclared = baselineResult.events.find(
    (event) => event.type === GameEventType.AttackDeclared,
  ) as IGameEvent & { payload: IAttackDeclaredPayload };

  expect(declared.payload.toHitNumber).toBe(
    baselineDeclared.payload.toHitNumber + 1,
  );
  expect(declared.payload.modifiers).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        name: 'iNARC Haywire',
        value: 1,
        source: 'equipment',
      }),
    ]),
  );
});

it('same-side iNARC haywire pods still penalize the attacker once attached', () => {
  const laser = createMediumLaser();
  const baseline = buildScenario({
    attackerWeapons: [laser],
  });
  const { state, weaponsByUnit } = buildScenario({
    attackerWeapons: [laser],
    attackerStateOverride: {
      iNarcPods: [{ teamId: GameSide.Player, podType: 'haywire' }],
    },
  });

  const baselineResult = runPhaseWithResult({
    state: baseline.state,
    weaponsByUnit: baseline.weaponsByUnit,
    botPlayer: new ScriptedAttackAI(laser.id),
    random: new SequenceRandom([6, 6, 1, 1]),
  });
  const result = runPhaseWithResult({
    state,
    weaponsByUnit,
    botPlayer: new ScriptedAttackAI(laser.id),
    random: new SequenceRandom([6, 6, 1, 1]),
  });

  const declared = result.events.find(
    (event) => event.type === GameEventType.AttackDeclared,
  ) as IGameEvent & { payload: IAttackDeclaredPayload };
  const baselineDeclared = baselineResult.events.find(
    (event) => event.type === GameEventType.AttackDeclared,
  ) as IGameEvent & { payload: IAttackDeclaredPayload };

  expect(declared.payload.toHitNumber).toBe(
    baselineDeclared.payload.toHitNumber + 1,
  );
  expect(declared.payload.modifiers).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        name: 'iNARC Haywire',
        value: 1,
        source: 'equipment',
      }),
    ]),
  );
});

it('Artemis IV flags shift missile cluster results in direct and runner resolution', () => {
  const lrm = createLRM10();
  const artemisLRM: IWeapon = { ...lrm, hasArtemisIV: true };
  const unmodified = resolveSpecialProjectileHit({
    baseWeapon: lrm,
    shotWeapon: lrm,
    selectedMode: undefined,
    d6Roller: sequenceD6Roller(1, 2),
  });
  const artemisModified = resolveSpecialProjectileHit({
    baseWeapon: artemisLRM,
    shotWeapon: artemisLRM,
    selectedMode: undefined,
    d6Roller: sequenceD6Roller(1, 2),
  });
  const baseScenario = buildScenario({
    attackerWeapons: [lrm],
    attackerStateOverride: { gunnery: 0 },
    targetPosition: { q: 7, r: 0 },
  });
  const artemisScenario = buildScenario({
    attackerWeapons: [artemisLRM],
    attackerStateOverride: { gunnery: 0 },
    targetPosition: { q: 7, r: 0 },
  });
  const noArtemisResult = runPhaseWithResult({
    ...baseScenario,
    botPlayer: new ScriptedAttackAI(lrm.id),
    random: new SequenceRandom([6, 6, 1, 2, 1, 1]),
  });
  const artemisResult = runPhaseWithResult({
    ...artemisScenario,
    botPlayer: new ScriptedAttackAI(artemisLRM.id),
    random: new SequenceRandom([6, 6, 1, 2, 1, 1]),
  });

  const noArtemisResolved = noArtemisResult.events.find(
    (event) =>
      event.type === GameEventType.AttackResolved &&
      (event.payload as IAttackResolvedPayload).attackerId === 'player-1',
  ) as IGameEvent & { payload: IAttackResolvedPayload };
  const artemisResolved = artemisResult.events.find(
    (event) =>
      event.type === GameEventType.AttackResolved &&
      (event.payload as IAttackResolvedPayload).attackerId === 'player-1',
  ) as IGameEvent & { payload: IAttackResolvedPayload };

  expect(unmodified).toMatchObject({
    projectileCount: 3,
    weapon: { damage: 3 },
  });
  expect(artemisModified).toMatchObject({
    projectileCount: 6,
    weapon: { damage: 6 },
  });
  expect(noArtemisResolved.payload.projectileCount).toBe(3);
  expect(artemisResolved.payload.projectileCount).toBe(6);
});

it('destroyed Artemis FCS strips same-location guidance without suppressing other launchers', () => {
  const rightArtemisLRM: IWeapon = {
    ...createLRM10('right-lrm-10'),
    location: 'right_torso',
    hasArtemisIV: true,
  };
  const leftArtemisLRM: IWeapon = {
    ...createLRM10('left-lrm-10'),
    location: 'left_torso',
    hasArtemisIV: true,
  };
  const scenario = buildScenario({
    attackerWeapons: [rightArtemisLRM, leftArtemisLRM],
    attackerStateOverride: {
      gunnery: 0,
      destroyedArtemisFcs: [
        {
          kind: 'artemis_iv',
          location: 'right_torso',
          componentName: 'Artemis IV FCS',
        },
      ],
    },
    targetPosition: { q: 7, r: 0 },
  });

  const rightResult = runPhaseWithResult({
    ...scenario,
    botPlayer: new ScriptedAttackAI(rightArtemisLRM.id),
    random: new SequenceRandom([6, 6, 1, 2, 1, 1]),
  });
  const leftResult = runPhaseWithResult({
    ...scenario,
    botPlayer: new ScriptedAttackAI(leftArtemisLRM.id),
    random: new SequenceRandom([6, 6, 1, 2, 1, 1]),
  });

  const rightResolved = rightResult.events.find(
    (event) =>
      event.type === GameEventType.AttackResolved &&
      (event.payload as IAttackResolvedPayload).weaponId === rightArtemisLRM.id,
  ) as IGameEvent & { payload: IAttackResolvedPayload };
  const leftResolved = leftResult.events.find(
    (event) =>
      event.type === GameEventType.AttackResolved &&
      (event.payload as IAttackResolvedPayload).weaponId === leftArtemisLRM.id,
  ) as IGameEvent & { payload: IAttackResolvedPayload };

  expect(rightResolved.payload.projectileCount).toBe(3);
  expect(leftResolved.payload.projectileCount).toBe(6);
});
