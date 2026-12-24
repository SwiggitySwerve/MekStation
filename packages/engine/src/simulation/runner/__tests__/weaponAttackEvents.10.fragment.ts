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
  GameSide,
  type IAttackDeclaredPayload,
  type IAttackResolvedPayload,
  type IGameEvent,
  GameEventType,
} from '@/types/gameplay';

import type { IWeapon } from '../../ai/types';

import { resolveSpecialProjectileHit } from '../phases/weaponAttackFiringModes';
import {
  createLRM10,
  sequenceD6Roller,
  SequenceRandom,
  ScriptedAttackAI,
  createUnit,
  buildScenario,
  runPhaseWithResult,
} from './weaponAttackEvents.test-helpers';

it('destroyed linked Artemis FCS strips only the explicitly linked launcher', () => {
  const linkedArtemisLRM: IWeapon = {
    ...createLRM10('linked-lrm-10'),
    location: 'right_torso',
    hasArtemisIV: true,
  };
  const fallbackArtemisLRM: IWeapon = {
    ...createLRM10('fallback-lrm-10'),
    location: 'right_torso',
    hasArtemisIV: true,
  };
  const scenario = buildScenario({
    attackerWeapons: [linkedArtemisLRM, fallbackArtemisLRM],
    attackerStateOverride: {
      gunnery: 0,
      destroyedArtemisFcs: [
        {
          kind: 'artemis_iv',
          location: 'right_torso',
          linkedWeaponId: linkedArtemisLRM.id,
          componentName: 'Artemis IV FCS',
        },
      ],
    },
    targetPosition: { q: 7, r: 0 },
  });

  const linkedResult = runPhaseWithResult({
    ...scenario,
    botPlayer: new ScriptedAttackAI(linkedArtemisLRM.id),
    random: new SequenceRandom([6, 6, 1, 2, 1, 1]),
  });
  const fallbackResult = runPhaseWithResult({
    ...scenario,
    botPlayer: new ScriptedAttackAI(fallbackArtemisLRM.id),
    random: new SequenceRandom([6, 6, 1, 2, 1, 1]),
  });

  const linkedResolved = linkedResult.events.find(
    (event) =>
      event.type === GameEventType.AttackResolved &&
      (event.payload as IAttackResolvedPayload).weaponId ===
        linkedArtemisLRM.id,
  ) as IGameEvent & { payload: IAttackResolvedPayload };
  const fallbackResolved = fallbackResult.events.find(
    (event) =>
      event.type === GameEventType.AttackResolved &&
      (event.payload as IAttackResolvedPayload).weaponId ===
        fallbackArtemisLRM.id,
  ) as IGameEvent & { payload: IAttackResolvedPayload };

  expect(linkedResolved.payload.projectileCount).toBe(3);
  expect(fallbackResolved.payload.projectileCount).toBe(6);
});

it('iNARC ECM pods on the attacker suppress source-backed Artemis flight-path guidance', () => {
  const lrm = createLRM10();
  const artemisLRM: IWeapon = { ...lrm, hasArtemisIV: true };
  const baselineScenario = buildScenario({
    attackerWeapons: [artemisLRM],
    attackerStateOverride: { gunnery: 0 },
    targetPosition: { q: 7, r: 0 },
  });
  const ecmPodScenario = buildScenario({
    attackerWeapons: [artemisLRM],
    attackerStateOverride: {
      gunnery: 0,
      iNarcPods: [{ teamId: GameSide.Opponent, podType: 'ecm' }],
    },
    targetPosition: { q: 7, r: 0 },
  });

  const baselineResult = runPhaseWithResult({
    ...baselineScenario,
    botPlayer: new ScriptedAttackAI(artemisLRM.id),
    random: new SequenceRandom([6, 6, 1, 2, 1, 1]),
  });
  const ecmPodResult = runPhaseWithResult({
    ...ecmPodScenario,
    botPlayer: new ScriptedAttackAI(artemisLRM.id),
    random: new SequenceRandom([6, 6, 1, 2, 1, 1]),
  });
  const narcedWithAttackerECM = resolveSpecialProjectileHit({
    baseWeapon: lrm,
    shotWeapon: lrm,
    selectedMode: undefined,
    d6Roller: sequenceD6Roller(3, 4),
    clusterContext: {
      attackerTeamId: GameSide.Player,
      flightPathEcmAffected: true,
      targetNarcedBy: [GameSide.Player],
    },
  });

  const baselineResolved = baselineResult.events.find(
    (event) =>
      event.type === GameEventType.AttackResolved &&
      (event.payload as IAttackResolvedPayload).attackerId === 'player-1',
  ) as IGameEvent & { payload: IAttackResolvedPayload };
  const ecmPodResolved = ecmPodResult.events.find(
    (event) =>
      event.type === GameEventType.AttackResolved &&
      (event.payload as IAttackResolvedPayload).attackerId === 'player-1',
  ) as IGameEvent & { payload: IAttackResolvedPayload };

  expect(baselineResolved.payload.projectileCount).toBe(6);
  expect(ecmPodResolved.payload.projectileCount).toBe(3);
  expect(narcedWithAttackerECM).toMatchObject({
    projectileCount: 8,
    weapon: { damage: 8 },
  });
});

it('same-side iNARC ECM pods on the attacker still suppress Artemis guidance once attached', () => {
  const lrm = createLRM10();
  const artemisLRM: IWeapon = { ...lrm, hasArtemisIV: true };
  const baselineScenario = buildScenario({
    attackerWeapons: [artemisLRM],
    attackerStateOverride: { gunnery: 0 },
    targetPosition: { q: 7, r: 0 },
  });
  const friendlyPodScenario = buildScenario({
    attackerWeapons: [artemisLRM],
    attackerStateOverride: {
      gunnery: 0,
      iNarcPods: [{ teamId: GameSide.Player, podType: 'ecm' }],
    },
    targetPosition: { q: 7, r: 0 },
  });

  const baselineResult = runPhaseWithResult({
    ...baselineScenario,
    botPlayer: new ScriptedAttackAI(artemisLRM.id),
    random: new SequenceRandom([6, 6, 1, 2, 1, 1]),
  });
  const friendlyPodResult = runPhaseWithResult({
    ...friendlyPodScenario,
    botPlayer: new ScriptedAttackAI(artemisLRM.id),
    random: new SequenceRandom([6, 6, 1, 2, 1, 1]),
  });

  const baselineResolved = baselineResult.events.find(
    (event) =>
      event.type === GameEventType.AttackResolved &&
      (event.payload as IAttackResolvedPayload).attackerId === 'player-1',
  ) as IGameEvent & { payload: IAttackResolvedPayload };
  const friendlyPodResolved = friendlyPodResult.events.find(
    (event) =>
      event.type === GameEventType.AttackResolved &&
      (event.payload as IAttackResolvedPayload).attackerId === 'player-1',
  ) as IGameEvent & { payload: IAttackResolvedPayload };

  expect(baselineResolved.payload.projectileCount).toBe(6);
  expect(friendlyPodResolved.payload.projectileCount).toBe(3);
});

it('iNARC Nemesis pods redirect source-backed confusable missiles to friendly intervening units', () => {
  const lrm = createLRM10();
  const scenario = buildScenario({
    attackerWeapons: [lrm],
    attackerStateOverride: { gunnery: 0 },
    attackerPosition: { q: 0, r: 0 },
    targetPosition: { q: 7, r: 0 },
  });
  const nemesisCarrier = {
    ...createUnit('player-2', GameSide.Player, { q: 3, r: 0 }),
    iNarcPods: [{ teamId: GameSide.Opponent, podType: 'nemesis' as const }],
  };
  const weaponsByUnit = new Map(scenario.weaponsByUnit);
  weaponsByUnit.set('player-2', []);

  const result = runPhaseWithResult({
    state: {
      ...scenario.state,
      units: {
        ...scenario.state.units,
        'player-2': nemesisCarrier,
      },
    },
    weaponsByUnit,
    botPlayer: new ScriptedAttackAI(lrm.id),
    random: new SequenceRandom([6, 6, 1, 2, 1, 1]),
  });

  const declared = result.events.find(
    (event) => event.type === GameEventType.AttackDeclared,
  ) as IGameEvent & { payload: IAttackDeclaredPayload };
  const resolved = result.events.find(
    (event) => event.type === GameEventType.AttackResolved,
  ) as IGameEvent & { payload: IAttackResolvedPayload };

  // Declared at its own target; the pod takes the shot at resolution.
  expect(declared.payload.targetId).toBe('opponent-1');
  expect(resolved.payload).toMatchObject({
    targetId: 'player-2',
    hit: true,
  });
  expect(result.state.units['player-2'].armor).not.toEqual(
    nemesisCarrier.armor,
  );
  expect(result.state.units['opponent-1'].armor).toEqual(
    scenario.state.units['opponent-1'].armor,
  );
});

it('missiles a Nemesis pod fails to take roll again at their target', () => {
  const lrm = createLRM10();
  const scenario = buildScenario({
    attackerWeapons: [lrm],
    attackerPosition: { q: 0, r: 0 },
    targetPosition: { q: 7, r: 0 },
  });
  const nemesisCarrier = {
    ...createUnit('player-2', GameSide.Player, { q: 3, r: 0 }),
    iNarcPods: [{ teamId: GameSide.Opponent, podType: 'nemesis' as const }],
  };
  const weaponsByUnit = new Map(scenario.weaponsByUnit);
  weaponsByUnit.set('player-2', []);

  const result = runPhaseWithResult({
    state: {
      ...scenario.state,
      units: { ...scenario.state.units, 'player-2': nemesisCarrier },
    },
    weaponsByUnit,
    botPlayer: new ScriptedAttackAI(lrm.id),
    random: new SequenceRandom([1, 1, 6, 6, 3, 3, 3, 3]),
  });

  const resolved = result.events
    .filter((event) => event.type === GameEventType.AttackResolved)
    .map((event) => event.payload as IAttackResolvedPayload)
    .filter((payload) => payload.attackerId === 'player-1');

  expect(resolved.map(({ targetId, hit }) => [targetId, hit])[0]).toEqual([
    'player-2',
    false,
  ]);
  expect(resolved[1]).toMatchObject({ targetId: 'opponent-1', hit: true });
  expect(result.state.units['player-2'].armor).toEqual(nemesisCarrier.armor);
});
