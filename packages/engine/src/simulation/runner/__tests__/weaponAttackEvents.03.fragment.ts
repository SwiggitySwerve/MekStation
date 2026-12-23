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
  IDesignatorMarkerAppliedPayload,
  IGameEvent,
  GameEventType,
} from '@/types/gameplay';

import {
  createMML3,
  createNarcBeacon,
  createAmmoBin,
  ScriptedAttackAI,
  buildScenario,
  runPhaseWithResult,
} from './weaponAttackEvents.test-helpers';

it('MML selected ammo modes consume distinct SRM and LRM ammo bins', () => {
  const weapon = createMML3();
  const srmAmmoBin = createAmmoBin({
    binId: 'srm-3-bin',
    weaponType: 'srm-3',
    remainingRounds: 1,
  });
  const lrmAmmoBin = createAmmoBin({
    binId: 'lrm-3-bin',
    weaponType: 'lrm-3',
    remainingRounds: 1,
  });
  const { state, weaponsByUnit } = buildScenario({
    attackerWeapons: [weapon],
    attackerStateOverride: {
      gunnery: 13,
      ammoState: {
        [srmAmmoBin.binId]: srmAmmoBin,
        [lrmAmmoBin.binId]: lrmAmmoBin,
      },
    },
  });

  const srmResult = runPhaseWithResult({
    state,
    weaponsByUnit,
    botPlayer: new ScriptedAttackAI(weapon.id, 'srm'),
  });
  const lrmResult = runPhaseWithResult({
    state,
    weaponsByUnit,
    botPlayer: new ScriptedAttackAI(weapon.id, 'lrm'),
  });
  const srmConsumed = srmResult.events.find(
    (event) => event.type === GameEventType.AmmoConsumed,
  ) as IGameEvent & {
    payload: {
      binId: string;
      weaponType: string;
      roundsRemaining: number;
    };
  };
  const lrmConsumed = lrmResult.events.find(
    (event) => event.type === GameEventType.AmmoConsumed,
  ) as IGameEvent & {
    payload: {
      binId: string;
      weaponType: string;
      roundsRemaining: number;
    };
  };

  expect(
    srmResult.events.some(
      (event) => event.type === GameEventType.AttackInvalid,
    ),
  ).toBe(false);
  expect(
    lrmResult.events.some(
      (event) => event.type === GameEventType.AttackInvalid,
    ),
  ).toBe(false);
  expect(srmConsumed.payload).toMatchObject({
    binId: srmAmmoBin.binId,
    weaponType: 'srm-3',
    roundsRemaining: 0,
  });
  expect(lrmConsumed.payload).toMatchObject({
    binId: lrmAmmoBin.binId,
    weaponType: 'lrm-3',
    roundsRemaining: 0,
  });
  expect(
    srmResult.state.units['player-1'].ammoState?.[lrmAmmoBin.binId]
      .remainingRounds,
  ).toBe(1);
  expect(
    lrmResult.state.units['player-1'].ammoState?.[srmAmmoBin.binId]
      .remainingRounds,
  ).toBe(1);
});

it('NARC beacon hits attach a target marker without applying damage', () => {
  const weapon = createNarcBeacon();
  const ammoBin = createAmmoBin({
    weaponType: 'narc',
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
    botPlayer: new ScriptedAttackAI(weapon.id),
  });

  const resolved = result.events.find(
    (event) =>
      event.type === GameEventType.AttackResolved &&
      (event.payload as IAttackResolvedPayload).attackerId === 'player-1',
  ) as IGameEvent & { payload: IAttackResolvedPayload };
  const consumed = result.events.find(
    (event) => event.type === GameEventType.AmmoConsumed,
  ) as
    | (IGameEvent & {
        payload: { roundsConsumed: number; roundsRemaining: number };
      })
    | undefined;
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
    marker: 'narc',
    persistent: true,
    teamId: GameSide.Player,
  });
  expect(result.state.units['opponent-1'].narcedBy).toContain(GameSide.Player);
  expect(
    result.events.some((event) => event.type === GameEventType.DamageApplied),
  ).toBe(false);
  expect(consumed?.payload.roundsConsumed).toBe(1);
  expect(consumed?.payload.roundsRemaining).toBe(1);
});
