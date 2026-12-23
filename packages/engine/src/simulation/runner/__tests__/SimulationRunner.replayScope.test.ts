/**
 * D-8: deterministic playback is narrower than runner-private state equality.
 *
 * @spec openspec/specs/simulation-system/spec.md
 * @spec openspec/specs/game-state-management/spec.md
 */
import type { IGameEndedPayload } from '@/types/gameplay';

import { expectNoMekStacking } from '@/__tests__/helpers/mekMovementAssertions';
import { loadReplayLibraryNdjson } from '@/lib/events/replay/ReplayLibraryLoadPipeline';
import {
  Facing,
  GameEventType,
  GameStatus,
  ReplaySource,
} from '@/types/gameplay';
import { serializeEvent } from '@/utils/gameplay/gameEvents/serialization';
import { deriveState, deriveStateAtSequence } from '@/utils/gameplay/gameState';

import { simulationDeployment } from '../../deployment';
import {
  replayMismatchCount,
  RUNNER_REPLAY_CONFIG,
  RUNNER_REPLAY_SEEDS,
  runReplayCorpusSample,
  type RunnerReplaySample,
} from './SimulationRunner.replayScope.test-helpers';

// The hydrated Atlas AS7-D uses 3/5 MP. Every activation observes the
// previous moves, including friendly transit without ending on another Mek.
const TURN_LIMIT_OUTCOME = {
  turns: RUNNER_REPLAY_CONFIG.turnLimit,
  endedBeforeEndPhase: false,
  winner: 'draw',
  reason: 'turn_limit',
} as const;
const FORMER_OUTCOME: Readonly<
  Record<
    (typeof RUNNER_REPLAY_SEEDS)[number],
    {
      readonly turns: number;
      readonly endedBeforeEndPhase: boolean;
      readonly winner: string;
      readonly reason: string;
    }
  >
> = {
  1: TURN_LIMIT_OUTCOME,
  2: TURN_LIMIT_OUTCOME,
  // Both enemy pilots are knocked out by the falls that close turn 7.
  3: {
    turns: 7,
    endedBeforeEndPhase: true,
    winner: 'player',
    reason: 'destruction',
  },
  4: TURN_LIMIT_OUTCOME,
  5: TURN_LIMIT_OUTCOME,
  6: {
    turns: 8,
    endedBeforeEndPhase: true,
    winner: 'player',
    reason: 'destruction',
  },
  7: TURN_LIMIT_OUTCOME,
  // Generated games use the live firing plan. On turn 3 player-1 chooses
  // opponent-1 at short range over opponent-2 at medium range (sequence 87).
  8: TURN_LIMIT_OUTCOME,
};

// Change only the original four spawn slots as an attribution control.
// No fixture, saved event, random draw or combat rule is substituted.
jest.mock('../../deployment', () => {
  const real =
    jest.requireActual<typeof import('../../deployment')>('../../deployment');
  return { ...real, simulationDeployment: jest.fn(real.simulationDeployment) };
});

function previousSlots(seed: number) {
  jest.mocked(simulationDeployment).mockReturnValueOnce({
    objectives: {},
    placements: [
      { position: { q: -1, r: -3 }, facing: Facing.South },
      { position: { q: 0, r: -3 }, facing: Facing.South },
      { position: { q: -1, r: 3 }, facing: Facing.North },
      { position: { q: 0, r: 3 }, facing: Facing.North },
    ],
  });
  return runReplayCorpusSample(seed);
}
describe.each([
  { label: 'producer 3', sampleFor: runReplayCorpusSample, previous: false },
  {
    label: 'former runner slots as a control',
    sampleFor: previousSlots,
    previous: true,
  },
])(
  'standalone runner-log replay scope with $label',
  ({ sampleFor, previous }) => {
    let samples: readonly RunnerReplaySample[];
    beforeAll(() => {
      samples = RUNNER_REPLAY_SEEDS.map(sampleFor);
    });

    it.each(RUNNER_REPLAY_SEEDS)(
      'loads the complete serialized swarm log and preserves facing for seed %i',
      (seed) => {
        const { result, gameId, runnerState, observedEvents } = samples.find(
          (entry) => entry.seed === seed,
        )!;
        const raw = result.events
          .map((event) => serializeEvent(event))
          .join('\n');
        const loaded = loadReplayLibraryNdjson(raw, gameId);
        if (loaded.kind === 'blocked') {
          throw new Error(JSON.stringify(loaded.blockedLines));
        }
        expect(loaded.census.eventsApplied).toBe(result.events.length);
        const replay = deriveState(
          gameId,
          loaded.events.slice(0, observedEvents),
        );
        for (const unit of Object.values(runnerState.units)) {
          expect(replay.units[unit.id].facing).toBe(unit.facing);
          expect(replay.units[unit.id].secondaryFacing).toBe(
            unit.secondaryFacing,
          );
          if (!previous)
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
        const expected = previous ? FORMER_OUTCOME[seed] : TURN_LIMIT_OUTCOME;

        expectNoMekStacking(result.events);
        if (seed === 8) {
          expect(result.events[previous ? 87 : 104]).toMatchObject({
            turn: previous ? 3 : 5,
            type: GameEventType.AttackDeclared,
            payload: {
              attackerId: 'player-1',
              targetId: previous ? 'opponent-1' : 'opponent-2',
              toHitNumber: 7,
            },
          });
        }
        expect(result.turns).toBe(expected.turns);
        expect(endedBeforeEndPhase).toBe(expected.endedBeforeEndPhase);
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
        expect({ winner: outcome.winner, reason: outcome.reason }).toEqual({
          winner: expected.winner,
          reason: expected.reason,
        });
        expect(replayState.status).toBe(GameStatus.Completed);
        expect(replayState.result).toEqual({
          winner: outcome.winner,
          reason: outcome.reason,
        });
        expect(replayState.turn).toBe(outcome.turns);
        expect(deriveState(gameId, result.events)).toStrictEqual(replayState);
        expect(JSON.stringify(result.events)).toBe(originalEvents);
      },
    );

    it('records a refused kick after a hip critical without declaring an impossible target number', () => {
      const { result, gameId } = sampleFor(previous ? 26 : 33);
      const raw = result.events
        .map((event) => serializeEvent(event))
        .join('\n');
      const loaded = loadReplayLibraryNdjson(raw, gameId);
      if (loaded.kind === 'blocked')
        throw new Error(JSON.stringify(loaded.blockedLines));
      expect(loaded.census.eventsApplied).toBe(result.events.length);
      const kicks = loaded.events.filter(
        (event) =>
          event.turn === 9 &&
          (event.type === GameEventType.PhysicalAttackDeclared ||
            event.type === GameEventType.PhysicalAttackResolved),
      );
      expect(kicks).toMatchObject([
        {
          type: GameEventType.PhysicalAttackDeclared,
          actorId: 'player-1',
          payload: { attackType: 'kick', toHitNumber: 3 },
        },
        {
          type: GameEventType.PhysicalAttackResolved,
          actorId: 'player-1',
          payload: { hit: true },
        },
        ...(!previous
          ? []
          : [
              {
                type: GameEventType.PhysicalAttackDeclared,
                actorId: 'player-2',
                payload: { attackType: 'kick', toHitNumber: 3 },
              },
              {
                type: GameEventType.PhysicalAttackResolved,
                actorId: 'player-2',
                payload: { hit: true },
              },
            ]),
        {
          type: GameEventType.PhysicalAttackResolved,
          actorId: 'opponent-2',
          payload: {
            attackType: 'kick',
            hit: false,
            roll: 0,
            location: 'HipDestroyed',
            toHitNumber: null,
          },
        },
      ]);
      expect(loaded.events.map((event) => event.sequence)).toEqual(
        loaded.events.map((_, index) => index),
      );
    });

    it('characterizes the current fired-weapon and phase-damage gaps on the 32-unit corpus', () => {
      expect(samples.map(({ seed }) => seed)).toEqual(RUNNER_REPLAY_SEEDS);
      expect(
        samples.flatMap(({ runnerState }) => Object.keys(runnerState.units)),
      ).toHaveLength(32);
      // Seeds 3 and 6 on the former slots end early. Their observations come
      // from the last invariant check before the final PSR phase.
      expect(
        samples.map((sample) => ({
          seed: sample.seed,
          firedWeapons: replayMismatchCount(sample, 'weaponsFiredThisTurn'),
          phaseDamage: replayMismatchCount(sample, 'damageThisPhase'),
        })),
      ).toEqual(
        previous
          ? [
              { seed: 1, firedWeapons: 2, phaseDamage: 1 },
              { seed: 2, firedWeapons: 3, phaseDamage: 2 },
              { seed: 3, firedWeapons: 3, phaseDamage: 2 },
              { seed: 4, firedWeapons: 2, phaseDamage: 1 },
              { seed: 5, firedWeapons: 4, phaseDamage: 2 },
              { seed: 6, firedWeapons: 1, phaseDamage: 1 },
              { seed: 7, firedWeapons: 2, phaseDamage: 1 },
              { seed: 8, firedWeapons: 3, phaseDamage: 2 },
            ]
          : [
              { seed: 1, firedWeapons: 3, phaseDamage: 1 },
              { seed: 2, firedWeapons: 1, phaseDamage: 0 },
              { seed: 3, firedWeapons: 4, phaseDamage: 3 },
              { seed: 4, firedWeapons: 3, phaseDamage: 2 },
              { seed: 5, firedWeapons: 2, phaseDamage: 0 },
              { seed: 6, firedWeapons: 2, phaseDamage: 1 },
              { seed: 7, firedWeapons: 3, phaseDamage: 1 },
              { seed: 8, firedWeapons: 2, phaseDamage: 1 },
            ],
      );
      expect(
        samples.reduce(
          (total, sample) => ({
            firedWeapons:
              total.firedWeapons +
              replayMismatchCount(sample, 'weaponsFiredThisTurn'),
            phaseDamage:
              total.phaseDamage +
              replayMismatchCount(sample, 'damageThisPhase'),
          }),
          { firedWeapons: 0, phaseDamage: 0 },
        ),
      ).toEqual(
        previous
          ? { firedWeapons: 20, phaseDamage: 12 }
          : { firedWeapons: 20, phaseDamage: 9 },
      );
      for (const { result } of samples) {
        expect(
          result.events.some(
            (event) => event.type === GameEventType.PhaseChanged,
          ),
        ).toBe(false);
      }
    });

    it('characterizes sparse runner keys versus explicit MASC/EMP replay defaults', () => {
      const replayDefaults = {
        activeMASC: false,
        empInterferenceTurns: 0,
        empShutdownTurns: 0,
      } as const;
      for (const { runnerState, replayState } of samples) {
        for (const unit of Object.values(runnerState.units)) {
          const replayUnit = replayState.units[unit.id];
          for (const [field, value] of Object.entries(replayDefaults)) {
            expect(Object.hasOwn(unit, field)).toBe(false);
            expect(Object.hasOwn(replayUnit, field)).toBe(true);
            expect(replayUnit).toHaveProperty(field, value);
          }
        }
      }
    });
  },
);
