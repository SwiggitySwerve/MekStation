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
  type IGameEvent,
  type IGameState,
  GameEventType,
} from '@/types/gameplay';
import { ATM_GROUPS_OF_SIX } from '@/utils/gameplay/clusterWeapons/atmGroups';
import { NARC_TO_HIT } from '@/utils/gameplay/narcToHitId';

import { resolveSpecialProjectileHit } from '../phases/weaponAttackFiringModes';
import {
  createLRM10,
  createMRM10,
  sequenceD6Roller,
  SequenceRandom,
  ScriptedAttackAI,
  buildScenario,
  runPhaseWithResult,
} from './weaponAttackEvents.test-helpers';

it('iNARC homing pods drive source-backed missile guidance without using narcedBy', () => {
  const lrm = createLRM10();
  const inarced = resolveSpecialProjectileHit({
    baseWeapon: lrm,
    shotWeapon: lrm,
    selectedMode: undefined,
    d6Roller: sequenceD6Roller(3, 4),
    clusterContext: {
      attackerTeamId: GameSide.Player,
      targetINarcedBy: [GameSide.Player],
    },
  });
  const indirectINarced = resolveSpecialProjectileHit({
    baseWeapon: lrm,
    shotWeapon: lrm,
    selectedMode: undefined,
    d6Roller: sequenceD6Roller(3, 4),
    clusterContext: {
      attackerTeamId: GameSide.Player,
      targetINarcedBy: [GameSide.Player],
      isIndirectFire: true,
    },
  });
  const ecmProtectedINarced = resolveSpecialProjectileHit({
    baseWeapon: lrm,
    shotWeapon: lrm,
    selectedMode: undefined,
    d6Roller: sequenceD6Roller(3, 4),
    clusterContext: {
      attackerTeamId: GameSide.Player,
      targetINarcedBy: [GameSide.Player],
      targetEcmProtected: true,
    },
  });
  const mrm = createMRM10();
  const mrmWithoutGuidance = resolveSpecialProjectileHit({
    baseWeapon: mrm,
    shotWeapon: mrm,
    selectedMode: undefined,
    d6Roller: sequenceD6Roller(3, 4),
  });
  const mrmWithINarcPod = resolveSpecialProjectileHit({
    baseWeapon: mrm,
    shotWeapon: mrm,
    selectedMode: undefined,
    d6Roller: sequenceD6Roller(3, 4),
    clusterContext: {
      attackerTeamId: GameSide.Player,
      targetINarcedBy: [GameSide.Player],
    },
  });

  expect(inarced).toMatchObject({
    projectileCount: 8,
    weapon: { damage: 8 },
  });
  expect(indirectINarced).toMatchObject({
    projectileCount: 6,
    weapon: { damage: 6 },
  });
  expect(ecmProtectedINarced).toMatchObject({
    projectileCount: 6,
    weapon: { damage: 6 },
  });
  expect(mrmWithINarcPod).toMatchObject(mrmWithoutGuidance);
});

it('iNARC homing pods apply the source-backed missile to-hit bonus', () => {
  const lrm = createLRM10();
  const baseline = buildScenario({
    attackerWeapons: [lrm],
  });
  const { state, weaponsByUnit } = buildScenario({
    attackerWeapons: [lrm],
    targetStateOverride: {
      iNarcPods: [{ teamId: GameSide.Player, podType: 'homing' }],
    },
  });

  const baselineResult = runPhaseWithResult({
    state: baseline.state,
    weaponsByUnit: baseline.weaponsByUnit,
    botPlayer: new ScriptedAttackAI(lrm.id),
    random: new SequenceRandom([6, 6, 1, 1]),
  });
  const result = runPhaseWithResult({
    state,
    weaponsByUnit,
    botPlayer: new ScriptedAttackAI(lrm.id),
    random: new SequenceRandom([6, 6, 1, 1]),
  });

  const declared = result.events.find(
    (event) => event.type === GameEventType.AttackDeclared,
  ) as IGameEvent & { payload: IAttackDeclaredPayload };
  const baselineDeclared = baselineResult.events.find(
    (event) => event.type === GameEventType.AttackDeclared,
  ) as IGameEvent & { payload: IAttackDeclaredPayload };

  expect(declared.payload.toHitNumber).toBe(
    baselineDeclared.payload.toHitNumber - 1,
  );
  expect(declared.payload.modifiers).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        name: 'iNARC Homing',
        value: -1,
        source: 'equipment',
      }),
    ]),
  );
});

it.each([
  [undefined, 0],
  [[NARC_TO_HIT], -1],
])(
  'missiles at a Narc pod with the rules %j change to-hit by %i',
  (optionalRules, change) => {
    const lrm = createLRM10();
    const [clean, narced] = [[], [GameSide.Player]].map((narcedBy) => {
      const { state, weaponsByUnit } = buildScenario({
        attackerWeapons: [lrm],
        targetStateOverride: { narcedBy },
      });
      const { events } = runPhaseWithResult({
        state,
        weaponsByUnit,
        botPlayer: new ScriptedAttackAI(lrm.id),
        random: new SequenceRandom([6, 6, 1, 1]),
        optionalRules,
      });
      return events.find(
        (event) => event.type === GameEventType.AttackDeclared,
      )!.payload as IAttackDeclaredPayload;
    });

    expect(narced.toHitNumber - clean.toHitNumber).toBe(change);
  },
);

// TWRulesWeapons.java:65 and CoreRulesWeapons.java:62; an improved ATM's
// handler is an ATM's (CLIATMHandler.java).
it.each([
  ['ATM 6', undefined, [5, 5]],
  ['ATM 6', [ATM_GROUPS_OF_SIX], [6, 4]],
  ['Improved ATM 6', undefined, [5, 3]],
  ['Improved ATM 6', [ATM_GROUPS_OF_SIX], [6, 2]],
])(
  '%s with the rules %j lands its hits as %j',
  (name, optionalRules, groups) => {
    const atm = { ...createLRM10(), id: 'atm', name, damage: 12 };
    const { damageGroups } = resolveSpecialProjectileHit({
      baseWeapon: atm,
      shotWeapon: atm,
      selectedMode: undefined,
      d6Roller: sequenceD6Roller(3, 4),
      clusterContext: { optionalRules, streakLockBroken: true },
    });

    expect(damageGroups).toEqual(groups);
  },
);

it('target ECM suppresses source-backed iNARC homing to-hit guidance', () => {
  const lrm = createLRM10();
  const baseline = buildScenario({
    attackerWeapons: [lrm],
  });
  const ecmProtected = buildScenario({
    attackerWeapons: [lrm],
    targetStateOverride: {
      iNarcPods: [{ teamId: GameSide.Player, podType: 'homing' }],
    },
  });
  const ecmProtectedState: IGameState = {
    ...ecmProtected.state,
    units: {
      ...ecmProtected.state.units,
      'opponent-1': {
        ...ecmProtected.state.units['opponent-1'],
        ecmSuites: [
          {
            type: 'guardian' as const,
            sourceEquipmentId: 'ISGuardianECMSuite',
          },
        ],
      },
    },
  };

  const baselineResult = runPhaseWithResult({
    state: baseline.state,
    weaponsByUnit: baseline.weaponsByUnit,
    botPlayer: new ScriptedAttackAI(lrm.id),
    random: new SequenceRandom([6, 6, 1, 1]),
  });
  const ecmProtectedResult = runPhaseWithResult({
    state: ecmProtectedState,
    weaponsByUnit: ecmProtected.weaponsByUnit,
    botPlayer: new ScriptedAttackAI(lrm.id),
    random: new SequenceRandom([6, 6, 1, 1]),
  });

  const declared = ecmProtectedResult.events.find(
    (event) => event.type === GameEventType.AttackDeclared,
  ) as IGameEvent & { payload: IAttackDeclaredPayload };
  const baselineDeclared = baselineResult.events.find(
    (event) => event.type === GameEventType.AttackDeclared,
  ) as IGameEvent & { payload: IAttackDeclaredPayload };

  expect(declared.payload.toHitNumber).toBe(
    baselineDeclared.payload.toHitNumber,
  );
  expect(declared.payload.modifiers).not.toContainEqual(
    expect.objectContaining({ name: 'iNARC Homing' }),
  );
  expect(declared.payload.modifiers).not.toContainEqual(
    expect.objectContaining({ name: expect.stringContaining('ECM') }),
  );
});

it('iNARC homing pods do not guide non-NARC-compatible MRM launchers', () => {
  const mrm = createMRM10();
  const baseline = buildScenario({
    attackerWeapons: [mrm],
  });
  const { state, weaponsByUnit } = buildScenario({
    attackerWeapons: [mrm],
    targetStateOverride: {
      iNarcPods: [{ teamId: GameSide.Player, podType: 'homing' }],
    },
  });

  const baselineResult = runPhaseWithResult({
    state: baseline.state,
    weaponsByUnit: baseline.weaponsByUnit,
    botPlayer: new ScriptedAttackAI(mrm.id),
    random: new SequenceRandom([6, 6, 1, 1]),
  });
  const result = runPhaseWithResult({
    state,
    weaponsByUnit,
    botPlayer: new ScriptedAttackAI(mrm.id),
    random: new SequenceRandom([6, 6, 1, 1]),
  });

  const declared = result.events.find(
    (event) => event.type === GameEventType.AttackDeclared,
  ) as IGameEvent & { payload: IAttackDeclaredPayload };
  const baselineDeclared = baselineResult.events.find(
    (event) => event.type === GameEventType.AttackDeclared,
  ) as IGameEvent & { payload: IAttackDeclaredPayload };

  expect(declared.payload.toHitNumber).toBe(
    baselineDeclared.payload.toHitNumber,
  );
  expect(declared.payload.modifiers).not.toEqual(
    expect.arrayContaining([expect.objectContaining({ name: 'iNARC Homing' })]),
  );
});
