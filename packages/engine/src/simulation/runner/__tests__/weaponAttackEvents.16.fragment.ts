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
  FiringArc,
  IAttackDeclaredPayload,
  IAttackResolvedPayload,
  IGameEvent,
  GameEventType,
} from '@/types/gameplay';

import {
  createAMS,
  createLRM10,
  SequenceRandom,
  createAmmoBin,
  ScriptedMultiWeaponAttackAI,
  ScriptedSelectedAMSAttackAI,
  buildScenario,
  runPhaseWithResult,
} from './weaponAttackEvents.test-helpers';

it('runner attack resolution honors replayable defender-selected AMS ids', () => {
  const lrm = createLRM10();
  const automaticAms = createAMS('ams-0');
  const selectedAms = createAMS('ams-1');
  const amsAmmoBin = createAmmoBin({
    binId: 'ams-bin',
    weaponType: 'ams',
    remainingRounds: 2,
  });
  const scenario = buildScenario({
    attackerWeapons: [lrm],
    attackerStateOverride: { gunnery: 0 },
    targetStateOverride: {
      ammoState: { [amsAmmoBin.binId]: amsAmmoBin },
    },
    targetWeapons: [automaticAms, selectedAms],
    targetPosition: { q: 7, r: 0 },
  });

  const result = runPhaseWithResult({
    ...scenario,
    botPlayer: new ScriptedSelectedAMSAttackAI(lrm.id, selectedAms.id),
    random: new SequenceRandom([6, 6, 3, 4, 1, 1]),
  });
  const declared = result.events.find(
    (event) => event.type === GameEventType.AttackDeclared,
  ) as IGameEvent & { payload: IAttackDeclaredPayload };
  const amsInterception = result.events.find(
    (event) => event.type === GameEventType.AMSInterception,
  );

  expect(declared.payload.selectedAMSWeaponIds).toEqual({
    [lrm.id]: selectedAms.id,
  });
  expect(amsInterception?.payload).toMatchObject({
    incomingWeaponId: lrm.id,
    amsWeaponId: selectedAms.id,
    ammoRemaining: 1,
  });
  expect(result.state.units['opponent-1'].weaponsFiredThisTurn).toEqual([
    selectedAms.id,
  ]);
});

it('runner attack resolution rejects invalid defender-selected AMS ids without automatic fallback or side effects', () => {
  const lrm = createLRM10();
  const automaticAms = createAMS('ams-0');
  const selectedOutOfArcAms = {
    ...createAMS('ams-1'),
    mountingArc: FiringArc.Rear,
  };
  const amsAmmoBin = createAmmoBin({
    binId: 'ams-bin',
    weaponType: 'ams',
    remainingRounds: 2,
  });
  const scenario = buildScenario({
    attackerWeapons: [lrm],
    attackerStateOverride: { gunnery: 0 },
    targetStateOverride: {
      ammoState: { [amsAmmoBin.binId]: amsAmmoBin },
    },
    targetWeapons: [automaticAms, selectedOutOfArcAms],
    targetPosition: { q: 7, r: 0 },
  });

  const result = runPhaseWithResult({
    ...scenario,
    botPlayer: new ScriptedSelectedAMSAttackAI(lrm.id, selectedOutOfArcAms.id),
    random: new SequenceRandom([6, 6, 3, 4, 1, 1]),
  });
  const declared = result.events.find(
    (event) => event.type === GameEventType.AttackDeclared,
  ) as IGameEvent & { payload: IAttackDeclaredPayload };
  const resolved = result.events.find(
    (event) => event.type === GameEventType.AttackResolved,
  ) as IGameEvent & { payload: IAttackResolvedPayload };
  const defenderAmmoConsumed = result.events.find(
    (event) =>
      event.type === GameEventType.AmmoConsumed &&
      (event.payload as { unitId?: string }).unitId === 'opponent-1',
  );
  const amsInterception = result.events.find(
    (event) => event.type === GameEventType.AMSInterception,
  );

  expect(declared.payload.selectedAMSWeaponIds).toEqual({
    [lrm.id]: selectedOutOfArcAms.id,
  });
  expect(amsInterception).toBeUndefined();
  expect(defenderAmmoConsumed).toBeUndefined();
  expect(resolved.payload.projectileCount).toBe(6);
  expect(
    result.state.units['opponent-1'].ammoState?.[amsAmmoBin.binId]
      .remainingRounds,
  ).toBe(2);
  expect(result.state.units['opponent-1'].weaponsFiredThisTurn).toEqual([]);
});

it('runner attack resolution does not reuse the same standard AMS after it fired this phase', () => {
  const firstLrm = createLRM10('lrm-10-first');
  const secondLrm = createLRM10('lrm-10-second');
  const ams = createAMS();
  const amsAmmoBin = createAmmoBin({
    binId: 'ams-bin',
    weaponType: 'ams',
    remainingRounds: 2,
  });
  const scenario = buildScenario({
    attackerWeapons: [firstLrm, secondLrm],
    attackerStateOverride: { gunnery: 0 },
    targetStateOverride: {
      ammoState: { [amsAmmoBin.binId]: amsAmmoBin },
    },
    targetWeapons: [ams],
    targetPosition: { q: 7, r: 0 },
  });

  const result = runPhaseWithResult({
    ...scenario,
    botPlayer: new ScriptedMultiWeaponAttackAI([firstLrm.id, secondLrm.id]),
    random: new SequenceRandom([6, 6, 3, 4, 3, 4, 6, 6, 3, 4, 3, 4]),
  });
  const interceptions = result.events.filter(
    (event) => event.type === GameEventType.AMSInterception,
  );
  const resolvedPayloads = result.events
    .filter((event) => event.type === GameEventType.AttackResolved)
    .map((event) => event.payload as IAttackResolvedPayload);

  expect(interceptions).toHaveLength(1);
  expect(interceptions[0]?.payload).toMatchObject({
    incomingWeaponId: firstLrm.id,
    amsWeaponId: ams.id,
    projectilesRemaining: 3,
    ammoRemaining: 1,
  });
  expect(resolvedPayloads).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        weaponId: firstLrm.id,
        projectileCount: 3,
      }),
      expect.objectContaining({
        weaponId: secondLrm.id,
        projectileCount: 6,
      }),
    ]),
  );
  expect(
    result.state.units['opponent-1'].ammoState?.[amsAmmoBin.binId]
      .remainingRounds,
  ).toBe(1);
  expect(result.state.units['opponent-1'].weaponsFiredThisTurn).toEqual([
    ams.id,
  ]);
});
