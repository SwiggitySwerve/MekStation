/**
 * D-8: deterministic playback is narrower than runner-private state equality.
 *
 * @spec openspec/specs/simulation-system/spec.md
 * @spec openspec/specs/game-state-management/spec.md
 */
import type { AIPlayerFactory } from '@/simulation/ai/IAIPlayer';
import type {
  IAttackDeclaredPayload,
  IDamageAppliedPayload,
  IGameEndedPayload,
  IGameEvent,
  IPhysicalAttackDeclaredPayload,
  IPhysicalAttackResolvedPayload,
} from '@/types/gameplay';

import { findBattle } from '@/__tests__/helpers/findBattle';
import { expectNoMekStacking } from '@/__tests__/helpers/mekMovementAssertions';
import { loadReplayLibraryNdjson } from '@/lib/events/replay/ReplayLibraryLoadPipeline';
import {
  Facing,
  GameEventType,
  GameSide,
  GameStatus,
  ReplaySource,
} from '@/types/gameplay';
import { serializeEvent } from '@/utils/gameplay/gameEvents/serialization';
import { deriveState, deriveStateAtSequence } from '@/utils/gameplay/gameState';
import { hexDistance } from '@/utils/gameplay/hexMath';
import { getUnitOperability } from '@/utils/gameplay/unitOperability';

import type { IAIUnitState, IPhysicalAttackEvent } from '../../ai/IAIPlayer';

import { BotPlayer } from '../../ai/BotPlayer';
import { simulationDeployment } from '../../deployment';
import {
  lastTurnEvents,
  RUNNER_REPLAY_CONFIG,
  RUNNER_REPLAY_SEEDS,
  runReplayCorpusSample,
  type RunnerReplaySample,
} from './SimulationRunner.replayScope.test-helpers';

/** Kicks any adjacent enemy without asking whether the legs still can. */
class AlwaysKicks extends BotPlayer {
  override playPhysicalAttackPhase(
    attacker: IAIUnitState,
    targets: readonly IAIUnitState[],
  ): IPhysicalAttackEvent | null {
    const target = targets.find(
      (unit) =>
        !unit.destroyed && hexDistance(unit.position, attacker.position) === 1,
    );
    return target
      ? {
          type: GameEventType.PhysicalAttackDeclared,
          payload: {
            attackerId: attacker.unitId,
            targetId: target.unitId,
            attackType: 'kick',
          },
        }
      : null;
  }
}
const alwaysKicks: AIPlayerFactory = (random, behavior) =>
  new AlwaysKicks(random, behavior);

const refusedKick = (events: readonly IGameEvent[]) =>
  events.find(
    (event) =>
      event.type === GameEventType.PhysicalAttackResolved &&
      (event.payload as IPhysicalAttackResolvedPayload).location ===
        'HipDestroyed',
  );

/** Read the log back the way the replay library reads a saved one. */
function throughLibrary(events: readonly IGameEvent[], gameId: string) {
  const loaded = loadReplayLibraryNdjson(
    events.map((event) => serializeEvent(event)).join('\n'),
    gameId,
  );
  if (loaded.kind === 'blocked')
    throw new Error(JSON.stringify(loaded.blockedLines));
  expect(loaded.census.eventsApplied).toBe(events.length);
  return loaded.events;
}

// Change only the original four spawn slots as an attribution control.
// No fixture, saved event, random draw or combat rule is substituted.
jest.mock('../../deployment', () => {
  const real =
    jest.requireActual<typeof import('../../deployment')>('../../deployment');
  return { ...real, simulationDeployment: jest.fn(real.simulationDeployment) };
});

function previousSlots(seed: number, ai?: AIPlayerFactory) {
  jest.mocked(simulationDeployment).mockReturnValueOnce({
    objectives: {},
    placements: [
      { position: { q: -1, r: -3 }, facing: Facing.South },
      { position: { q: 0, r: -3 }, facing: Facing.South },
      { position: { q: -1, r: 3 }, facing: Facing.North },
      { position: { q: 0, r: 3 }, facing: Facing.North },
    ],
  });
  return runReplayCorpusSample(seed, ai);
}
describe.each([
  { label: 'producer 3', sampleFor: runReplayCorpusSample },
  {
    label: 'former runner slots as a control',
    sampleFor: previousSlots,
  },
])('standalone runner-log replay scope with $label', ({ sampleFor }) => {
  let samples: readonly RunnerReplaySample[];
  beforeAll(() => {
    samples = RUNNER_REPLAY_SEEDS.map((seed) => sampleFor(seed));
  });

  it.each(RUNNER_REPLAY_SEEDS)(
    'loads the complete serialized swarm log and preserves facing for seed %i',
    (seed) => {
      const { result, gameId, runnerState, observedEvents } = samples.find(
        (entry) => entry.seed === seed,
      )!;
      const events = throughLibrary(result.events, gameId);
      const replay = deriveState(gameId, events.slice(0, observedEvents));
      for (const unit of Object.values(runnerState.units)) {
        expect(replay.units[unit.id].facing).toBe(unit.facing);
        expect(replay.units[unit.id].secondaryFacing).toBe(
          unit.secondaryFacing,
        );
        expect(replay.units[unit.id].position).toEqual(unit.position);
      }
    },
  );

  it.each(RUNNER_REPLAY_SEEDS)(
    'preserves ordered deterministic playback and turn/terminal interpretation for seed %i',
    (seed) => {
      const sample = samples.find((entry) => entry.seed === seed)!;
      const {
        gameId,
        result,
        originalEvents,
        runnerState,
        replayState,
        endedBeforeEndPhase,
      } = sample;
      expect(result.events[0].type).toBe(GameEventType.GameCreated);
      expect(result.events[0].payload).toHaveProperty(
        'replayFidelityVersion',
        3,
      );
      for (const [sequence, event] of result.events.entries()) {
        expect(event.sequence).toBe(sequence);
        expect(event.gameId).toBe(gameId);
        expect(event.replaySource).toBe(ReplaySource.Swarm);
        if (event.type === GameEventType.TurnStarted) {
          expect(
            deriveStateAtSequence(gameId, result.events, sequence).turn,
          ).toBe(event.turn);
        }
      }

      // Removing TurnStarted from the producer leaves replay at turn 0. This
      // must fail even though the runner's private loop still reaches turn 10.
      expect(replayState.turn).toBe(runnerState.turn);
      expect(Object.keys(replayState.units).sort()).toEqual(
        Object.keys(runnerState.units).sort(),
      );
      const terminal = result.events[result.events.length - 1];
      expect(terminal.type).toBe(GameEventType.GameEnded);
      const outcome = terminal.payload as IGameEndedPayload;
      expect(replayState.status).toBe(GameStatus.Completed);
      expect(replayState.result).toEqual({
        winner: outcome.winner,
        reason: outcome.reason,
      });
      expect(replayState.turn).toBe(outcome.turns);
      expect(outcome.turns).toBe(result.turns);
      expect(deriveState(gameId, result.events)).toStrictEqual(replayState);
      expect(JSON.stringify(result.events)).toBe(originalEvents);

      // The recorded result follows from the battle the replay rebuilt.
      const standing = (side: GameSide) =>
        Object.values(replayState.units).some(
          (unit) => unit.side === side && getUnitOperability(unit).crewActive,
        );
      const player = standing(GameSide.Player);
      const opponent = standing(GameSide.Opponent);
      expect(outcome.reason).toBe(
        player && opponent ? 'turn_limit' : 'destruction',
      );
      if (outcome.reason === 'turn_limit') {
        expect(result.turns).toBe(RUNNER_REPLAY_CONFIG.turnLimit);
        expect(endedBeforeEndPhase).toBe(false);
      } else if (player !== opponent) {
        expect(outcome.winner).toBe(
          player ? GameSide.Player : GameSide.Opponent,
        );
      } else {
        expect(outcome.winner).toBe('draw');
      }
      expectNoMekStacking(result.events);
    },
  );

  // The computer player no longer proposes a kick its legs cannot make, so
  // one that always kicks shows how the runner records the refusal.
  it('records a refused kick after a hip critical without declaring an impossible target number', async () => {
    const { result, gameId } = await findBattle({
      needs: 'a unit that tries to kick after losing a hip actuator',
      firstSeed: 8,
      play: (seed) => sampleFor(seed, alwaysKicks),
      fits: ({ result }) => refusedKick(result.events) !== undefined,
    });
    const events = throughLibrary(result.events, gameId);
    const refused = refusedKick(events)!;
    const { actorId, turn, sequence } = refused;
    expect(refused.payload).toMatchObject({
      attackerId: actorId,
      attackType: 'kick',
      hit: false,
      roll: 0,
      toHitNumber: null,
    });
    expect(
      events.slice(0, sequence).map(({ type, payload }) => ({
        type,
        payload,
      })),
    ).toContainEqual({
      type: GameEventType.CriticalHitResolved,
      payload: expect.objectContaining({
        unitId: actorId,
        componentName: expect.stringMatching(/hip/i),
      }),
    });
    const declared = events.filter(
      (event) => event.type === GameEventType.PhysicalAttackDeclared,
    );
    expect(declared).not.toContainEqual(
      expect.objectContaining({ actorId, turn }),
    );
    for (const { payload } of declared)
      expect((payload as IPhysicalAttackDeclaredPayload).toHitNumber).toEqual(
        expect.any(Number),
      );
    expect(events.map((event) => event.sequence)).toEqual(
      events.map((_, index) => index),
    );
  });

  it('characterizes the current fired-weapon and phase-damage gaps on the 32-unit corpus', () => {
    expect(samples.map(({ seed }) => seed)).toEqual(RUNNER_REPLAY_SEEDS);
    const units = samples.flatMap((sample) => {
      const events = lastTurnEvents(sample);
      return Object.values(sample.runnerState.units).map((unit) => ({
        unit,
        replayUnit: sample.replayState.units[unit.id],
        events,
      }));
    });
    expect(units).toHaveLength(32);
    let phaseGaps = 0;
    for (const { unit, replayUnit, events } of units) {
      // The runner remembers the weapons a unit fired this turn. The replay
      // rebuilds no such list, although the log holds every shot.
      const fired = events
        .filter(
          (event) =>
            event.type === GameEventType.AttackDeclared &&
            event.actorId === unit.id,
        )
        .flatMap((event) => (event.payload as IAttackDeclaredPayload).weapons);
      expect(unit.weaponsFiredThisTurn).toEqual(fired);
      expect(replayUnit.weaponsFiredThisTurn).toEqual([]);

      // The runner counts damage per phase. Its log has no phase changes, so
      // the replay counts the whole turn.
      const taken = events.reduce((total, { type, payload }) => {
        if (type === GameEventType.DamageApplied) {
          const hit = payload as IDamageAppliedPayload;
          return hit.unitId === unit.id
            ? total + (hit.phaseDamage ?? hit.damage)
            : total;
        }
        if (type === GameEventType.PhysicalAttackResolved) {
          const hit = payload as IPhysicalAttackResolvedPayload;
          return hit.targetId === unit.id ? total + (hit.damage ?? 0) : total;
        }
        return total;
      }, 0);
      expect(replayUnit.damageThisPhase).toBe(taken);
      expect(unit.damageThisPhase).toBeLessThanOrEqual(taken);
      if (unit.damageThisPhase !== taken) phaseGaps++;
    }
    expect(phaseGaps).toBeGreaterThan(0);
    for (const { result } of samples) {
      expect(
        result.events.some(
          (event) => event.type === GameEventType.PhaseChanged,
        ),
      ).toBe(false);
    }
  });

  it('starts the runner and the replay on the same explicit MASC/EMP defaults', () => {
    const replayDefaults = {
      activeMASC: false,
      empInterferenceTurns: 0,
      empShutdownTurns: 0,
    } as const;
    for (const { runnerState, replayState } of samples) {
      for (const unit of Object.values(runnerState.units)) {
        const replayUnit = replayState.units[unit.id];
        for (const [field, value] of Object.entries(replayDefaults)) {
          expect(unit).toHaveProperty(field, value);
          expect(replayUnit).toHaveProperty(field, value);
        }
      }
    }
  });
});
