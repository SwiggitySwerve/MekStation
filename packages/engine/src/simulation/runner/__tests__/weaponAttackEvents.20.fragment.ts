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
  type IAttackDeclaredPayload,
  type IAttackInvalidPayload,
  type IAttackResolvedPayload,
  type IGameEvent,
  GameEventType,
} from '@/types/gameplay';

import {
  createUltraAC5,
  createRotaryAC2,
  SequenceRandom,
  createAmmoBin,
  ScriptedAttackAI,
  buildScenario,
  runPhaseWithResult,
} from './weaponAttackEvents.test-helpers';

it('emits OutOfAmmo before declaration, heat, or damage side effects', () => {
  const weapon = createUltraAC5();
  const emptyBin = createAmmoBin({
    weaponType: weapon.id,
    remainingRounds: 0,
  });
  const { state, weaponsByUnit } = buildScenario({
    attackerWeapons: [weapon],
    attackerStateOverride: {
      ammoState: { [emptyBin.binId]: emptyBin },
    },
  });

  const result = runPhaseWithResult({
    state,
    weaponsByUnit,
    botPlayer: new ScriptedAttackAI(weapon.id, 'Burst2'),
  });

  const invalid = result.events.filter(
    (event) => event.type === GameEventType.AttackInvalid,
  ) as Array<IGameEvent & { payload: IAttackInvalidPayload }>;

  expect(invalid).toHaveLength(1);
  expect(invalid[0].payload).toMatchObject({
    attackerId: 'player-1',
    targetId: 'opponent-1',
    weaponId: weapon.id,
    reason: 'OutOfAmmo',
  });
  expect(
    result.events.some(
      (event) =>
        event.type === GameEventType.AttackDeclared ||
        event.type === GameEventType.AttackResolved ||
        event.type === GameEventType.AmmoConsumed,
    ),
  ).toBe(false);
  expect(result.state.units['player-1'].weaponsFiredThisTurn).toEqual([]);
  expect(result.state.units['player-1'].ammoState?.[emptyBin.binId]).toEqual(
    emptyBin,
  );
});

it('fires only the rounds left when the rate of fire asks for more', () => {
  const weapon = createRotaryAC2();
  const ammoBin = createAmmoBin({
    weaponType: weapon.id,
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
    botPlayer: new ScriptedAttackAI(weapon.id, 'Burst3'),
    // Attack 11, cluster 8 on two shots: both land.
    random: new SequenceRandom([6, 5, 4, 4, 3, 4, 3, 4]),
  });

  const playerDeclared = result.events.filter(
    (event) =>
      event.type === GameEventType.AttackDeclared &&
      (event.payload as IAttackDeclaredPayload).attackerId === 'player-1',
  );
  const playerResolved = result.events.filter(
    (event) =>
      event.type === GameEventType.AttackResolved &&
      (event.payload as IAttackResolvedPayload).attackerId === 'player-1',
  ) as Array<IGameEvent & { payload: IAttackResolvedPayload }>;
  const consumed = result.events.filter(
    (event) => event.type === GameEventType.AmmoConsumed,
  );

  expect(playerDeclared).toHaveLength(1);
  expect(playerResolved).toHaveLength(2);
  expect(playerResolved.map((event) => event.payload.damage)).toEqual([2, 2]);
  expect(consumed).toHaveLength(2);
  expect(
    result.events.some((event) => event.type === GameEventType.AttackInvalid),
  ).toBe(false);
  // Heat follows the rate chosen, not the rounds left (WeaponMounted.java:143-205).
  expect(result.state.units['player-1'].weaponsFiredThisTurn).toEqual([
    weapon.id,
    weapon.id,
    weapon.id,
  ]);
  expect(
    result.state.units['player-1'].ammoState?.[ammoBin.binId].remainingRounds,
  ).toBe(0);
});

it('rejects a declared UAC/RAC attack when the weapon is already jammed', () => {
  const weapon = createUltraAC5();
  const ammoBin = createAmmoBin({
    weaponType: weapon.id,
    remainingRounds: 6,
  });
  const { state, weaponsByUnit } = buildScenario({
    attackerWeapons: [weapon],
    attackerStateOverride: {
      ammoState: { [ammoBin.binId]: ammoBin },
      jammedWeapons: [weapon.id],
    },
  });

  const result = runPhaseWithResult({
    state,
    weaponsByUnit,
    botPlayer: new ScriptedAttackAI(weapon.id, 'Burst2'),
  });
  const invalid = result.events.filter(
    (event) => event.type === GameEventType.AttackInvalid,
  ) as Array<IGameEvent & { payload: IAttackInvalidPayload }>;

  expect(invalid).toHaveLength(1);
  expect(invalid[0].payload).toMatchObject({
    attackerId: 'player-1',
    targetId: 'opponent-1',
    weaponId: weapon.id,
    reason: 'WeaponJammed',
  });
  expect(
    result.events.some(
      (event) =>
        event.type === GameEventType.AttackDeclared ||
        event.type === GameEventType.AttackResolved ||
        event.type === GameEventType.AmmoConsumed,
    ),
  ).toBe(false);
  expect(result.state.units['player-1'].weaponsFiredThisTurn).toEqual([]);
  expect(result.state.units['player-1'].ammoState?.[ammoBin.binId]).toEqual(
    ammoBin,
  );
});
