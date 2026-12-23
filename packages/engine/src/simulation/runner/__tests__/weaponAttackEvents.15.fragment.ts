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
  IGameEvent,
  GameEventType,
} from '@/types/gameplay';

import { SeededRandom } from '../../core/SeededRandom';
import { runHeatPhase } from '../phases/postCombat';
import {
  createAMS,
  createLRM10,
  SequenceRandom,
  createAmmoBin,
  ScriptedAttackAI,
  buildScenario,
  runPhaseWithResult,
} from './weaponAttackEvents.test-helpers';

it('runner attack resolution passes target AMS mounts into missile interception', () => {
  const lrm = createLRM10();
  const ams = createAMS();
  const amsAmmoBin = createAmmoBin({
    binId: 'ams-bin',
    weaponType: 'ams',
    remainingRounds: 2,
  });
  const scenario = buildScenario({
    attackerWeapons: [lrm],
    attackerStateOverride: { gunnery: 0 },
    targetPosition: { q: 7, r: 0 },
  });
  const noAmsResult = runPhaseWithResult({
    ...scenario,
    botPlayer: new ScriptedAttackAI(lrm.id),
    random: new SequenceRandom([6, 6, 3, 4, 3, 4]),
  });
  const withAmsScenario = buildScenario({
    attackerWeapons: [lrm],
    attackerStateOverride: { gunnery: 0 },
    targetStateOverride: {
      ammoState: { [amsAmmoBin.binId]: amsAmmoBin },
    },
    targetWeapons: [ams],
    targetPosition: { q: 7, r: 0 },
  });
  const withAmsResult = runPhaseWithResult({
    ...withAmsScenario,
    botPlayer: new ScriptedAttackAI(lrm.id),
    random: new SequenceRandom([6, 6, 3, 4, 3, 4]),
  });

  const noAmsResolved = noAmsResult.events.find(
    (event) =>
      event.type === GameEventType.AttackResolved &&
      (event.payload as IAttackResolvedPayload).attackerId === 'player-1',
  ) as IGameEvent & { payload: IAttackResolvedPayload };
  const withAmsResolved = withAmsResult.events.find(
    (event) =>
      event.type === GameEventType.AttackResolved &&
      (event.payload as IAttackResolvedPayload).attackerId === 'player-1',
  ) as IGameEvent & { payload: IAttackResolvedPayload };
  const amsConsumed = withAmsResult.events.find(
    (event) =>
      event.type === GameEventType.AmmoConsumed &&
      (event.payload as { unitId?: string }).unitId === 'opponent-1',
  ) as
    | (IGameEvent & {
        payload: {
          binId: string;
          roundsConsumed: number;
          roundsRemaining: number;
        };
      })
    | undefined;
  const amsInterception = withAmsResult.events.find(
    (event) => event.type === GameEventType.AMSInterception,
  ) as
    | (IGameEvent & {
        payload: {
          defenderId: string;
          attackerId: string;
          incomingWeaponId: string;
          amsWeaponId: string;
          incomingProjectiles: number;
          projectilesIntercepted: number;
          projectilesRemaining: number;
          ammoConsumed: number;
          ammoBinId?: string;
          ammoRemaining?: number;
          roll: readonly number[];
          clusterRoll: number;
          clusterModifier: number;
          modifiedClusterRoll: number;
        };
      })
    | undefined;

  expect(noAmsResolved.payload.hit).toBe(true);
  expect(withAmsResolved.payload.hit).toBe(true);
  expect(noAmsResolved.payload.projectileCount).toBe(6);
  expect(withAmsResolved.payload.projectileCount).toBe(3);
  expect(noAmsResolved.payload.projectileCount).toBeGreaterThan(
    withAmsResolved.payload.projectileCount ?? -1,
  );
  expect(withAmsResolved.payload.damage).toBeLessThan(
    noAmsResolved.payload.damage ?? 0,
  );
  expect(amsConsumed?.payload).toMatchObject({
    binId: amsAmmoBin.binId,
    roundsConsumed: 1,
    roundsRemaining: 1,
  });
  expect(amsInterception?.payload).toMatchObject({
    defenderId: 'opponent-1',
    attackerId: 'player-1',
    incomingWeaponId: lrm.id,
    amsWeaponId: ams.id,
    incomingProjectiles: 6,
    projectilesIntercepted: 3,
    projectilesRemaining: 3,
    ammoConsumed: 1,
    ammoBinId: amsAmmoBin.binId,
    ammoRemaining: 1,
    roll: [3, 4],
    clusterRoll: 7,
    clusterModifier: -4,
    modifiedClusterRoll: 3,
  });
  expect(
    withAmsResult.state.units['opponent-1'].ammoState?.[amsAmmoBin.binId]
      .remainingRounds,
  ).toBe(1);
  expect(withAmsResult.state.units['opponent-1'].weaponsFiredThisTurn).toEqual([
    ams.id,
  ]);

  const heatEvents: IGameEvent[] = [];
  runHeatPhase({
    state: withAmsResult.state,
    events: heatEvents,
    gameId: withAmsScenario.state.gameId,
    random: new SeededRandom(77),
    weaponsByUnit: withAmsScenario.weaponsByUnit,
  });
  const amsHeat = heatEvents.find(
    (event) =>
      event.type === GameEventType.HeatGenerated &&
      (event.payload as { unitId?: string; source?: string }).unitId ===
        'opponent-1' &&
      (event.payload as { source?: string }).source === 'firing',
  ) as
    | (IGameEvent & {
        payload: { amount: number; source: string };
      })
    | undefined;

  expect(amsHeat?.payload).toMatchObject({
    amount: ams.heat,
    source: 'firing',
  });
});
