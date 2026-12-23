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
  IDamageAppliedPayload,
  IDesignatorMarkerAppliedPayload,
  IGameEvent,
  GameEventType,
} from '@/types/gameplay';

import {
  createSelectableINarcBeacon,
  createTAGDesignator,
  SequenceRandom,
  createAmmoBin,
  ScriptedAttackAI,
  buildScenario,
  runPhaseWithResult,
} from './weaponAttackEvents.test-helpers';

it('iNARC explosive ammo resolves source-backed damage without marker attachment', () => {
  const weapon = createSelectableINarcBeacon();
  const ammoBin = createAmmoBin({
    weaponType: 'inarc-explosive-pods',
    remainingRounds: 2,
  });
  const { state, weaponsByUnit } = buildScenario({
    attackerWeapons: [weapon],
    attackerStateOverride: {
      gunnery: 2,
      ammoState: { [ammoBin.binId]: ammoBin },
    },
  });

  const result = runPhaseWithResult({
    state,
    weaponsByUnit,
    botPlayer: new ScriptedAttackAI(weapon.id, 'explosive'),
    random: new SequenceRandom([6, 6, 3, 4]),
  });

  const resolved = result.events.find(
    (event) =>
      event.type === GameEventType.AttackResolved &&
      (event.payload as IAttackResolvedPayload).attackerId === 'player-1',
  ) as IGameEvent & { payload: IAttackResolvedPayload };
  const damageApplied = result.events.find(
    (event) => event.type === GameEventType.DamageApplied,
  ) as IGameEvent & { payload: IDamageAppliedPayload };
  const markerApplied = result.events.find(
    (event) => event.type === GameEventType.DesignatorMarkerApplied,
  );

  expect(resolved.payload).toMatchObject({
    hit: true,
    damage: 6,
    heat: 0,
  });
  expect(damageApplied.payload).toMatchObject({
    unitId: 'opponent-1',
    damage: 6,
    sourceUnitId: 'player-1',
  });
  expect(markerApplied).toBeUndefined();
  expect(result.state.units['opponent-1'].iNarcPods).toBeUndefined();
  expect(result.state.units['opponent-1'].narcedBy).toBeUndefined();
  expect(
    result.state.units['player-1'].ammoState?.[ammoBin.binId].remainingRounds,
  ).toBe(1);
});

it('iNARC unknown ammo does not fall back to Homing marker attachment', () => {
  const weapon = createSelectableINarcBeacon();
  const ammoBin = createAmmoBin({
    weaponType: 'experimental-pods',
    remainingRounds: 2,
  });
  const { state, weaponsByUnit } = buildScenario({
    attackerWeapons: [weapon],
    attackerStateOverride: {
      gunnery: 2,
      ammoState: { [ammoBin.binId]: ammoBin },
    },
  });

  const result = runPhaseWithResult({
    state,
    weaponsByUnit,
    botPlayer: new ScriptedAttackAI(weapon.id, 'unknown'),
    random: new SequenceRandom([6, 6, 3, 4]),
  });

  const resolved = result.events.find(
    (event) =>
      event.type === GameEventType.AttackResolved &&
      (event.payload as IAttackResolvedPayload).attackerId === 'player-1',
  ) as IGameEvent & { payload: IAttackResolvedPayload };
  const markerApplied = result.events.find(
    (event) => event.type === GameEventType.DesignatorMarkerApplied,
  );

  expect(resolved.payload).toMatchObject({
    hit: true,
    damage: 0,
    heat: 0,
  });
  expect(markerApplied).toBeUndefined();
  expect(result.state.units['opponent-1'].iNarcPods).toBeUndefined();
  expect(result.state.units['opponent-1'].narcedBy).toBeUndefined();
  expect(
    result.state.units['player-1'].ammoState?.[ammoBin.binId].remainingRounds,
  ).toBe(1);
});

it('TAG hits designate the target without applying damage', () => {
  const weapon = createTAGDesignator();
  const { state, weaponsByUnit } = buildScenario({
    attackerWeapons: [weapon],
    attackerStateOverride: { gunnery: 2 },
  });

  const result = runPhaseWithResult({
    state,
    weaponsByUnit,
    botPlayer: new ScriptedAttackAI(weapon.id),
  });

  const resolved = result.events.find(
    (event) =>
      event.type === GameEventType.AttackResolved &&
      (event.payload as IAttackResolvedPayload).attackerId === 'player-1',
  ) as IGameEvent & { payload: IAttackResolvedPayload };
  const markerApplied = result.events.find(
    (event) => event.type === GameEventType.DesignatorMarkerApplied,
  ) as (IGameEvent & { payload: IDesignatorMarkerAppliedPayload }) | undefined;

  expect(resolved.payload).toMatchObject({
    hit: true,
    damage: 0,
    heat: 0,
  });
  expect(markerApplied?.payload).toMatchObject({
    attackerId: 'player-1',
    targetId: 'opponent-1',
    weaponId: weapon.id,
    marker: 'tag',
    persistent: false,
  });
  expect(result.state.units['opponent-1'].tagDesignated).toBe(true);
  expect(
    result.events.some((event) => event.type === GameEventType.DamageApplied),
  ).toBe(false);
});
