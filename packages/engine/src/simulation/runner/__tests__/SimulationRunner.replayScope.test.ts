/**
 * D-8: deterministic playback is narrower than runner-private state equality.
 */
import type { AIPlayerFactory } from '@/simulation/ai/IAIPlayer';
import type {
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
import { deriveState } from '@/utils/gameplay/gameState';
import { hexDistance } from '@/utils/gameplay/hexMath';
import { getUnitOperability } from '@/utils/gameplay/unitOperability';

import type { IAIUnitState, IPhysicalAttackEvent } from '../../ai/IAIPlayer';

import { BotPlayer } from '../../ai/BotPlayer';
import { simulationDeployment } from '../../deployment';
import {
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
      expect(
        result.events.map((event) => [
          event.sequence,
          event.gameId,
          event.replaySource,
        ]),
      ).toStrictEqual(
        result.events.map((_, index) => [index, gameId, ReplaySource.Swarm]),
      );
      for (const [sequence, event] of result.events.entries()) {
        if (event.type === GameEventType.TurnStarted) {
          expect(
            deriveState(gameId, result.events.slice(0, sequence + 1)).turn,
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
      firstSeed: 12,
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

  it('rebuilds fired weapons, phase damage, heat and lock state on the 32-unit corpus', () => {
    expect(samples.map(({ seed }) => seed)).toEqual(RUNNER_REPLAY_SEEDS);
    let fired = 0;
    let damaged = 0;
    let units = 0;
    for (const sample of samples) {
      const { gameId, result, runnerState, observedEvents } = sample;
      const rebuilt = deriveState(
        gameId,
        result.events.slice(0, observedEvents),
      );
      for (const unit of Object.values(runnerState.units)) {
        const { weaponsFiredThisTurn, damageThisPhase, heat, lockState } =
          rebuilt.units[unit.id];
        // In a battle decided while moving, the runner entered the weapon phase
        // and cleared this; the log has no event of that phase to clear it at.
        const entered = rebuilt.phase === runnerState.phase;
        expect({
          weaponsFiredThisTurn,
          damageThisPhase: entered ? damageThisPhase : 0,
          heat,
          lockState,
        }).toEqual({
          weaponsFiredThisTurn: unit.weaponsFiredThisTurn,
          damageThisPhase: unit.damageThisPhase,
          heat: unit.heat,
          lockState: unit.lockState,
        });
        units++;
        fired += unit.weaponsFiredThisTurn?.length ?? 0;
        damaged += unit.damageThisPhase ?? 0;
      }
      // The log still holds no phase changes: the fold reads each event's phase.
      expect(
        result.events.some(
          (event) => event.type === GameEventType.PhaseChanged,
        ),
      ).toBe(false);
    }
    expect(units).toBe(32);
    expect(fired).toBeGreaterThan(0);
    expect(damaged).toBeGreaterThan(0);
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
