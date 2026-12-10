/**
 * P1 proof over real played games: the state appendEvent builds one event at
 * a time equals deriveState's full fold from event 0, at every event of 16
 * seeded games (C4's D-8 method), and every append took the incremental path.
 *
 * The full fold is deriveState's own loop (createInitialGameState, then
 * applyEvent per event) run beside the game and read after every event, so
 * its value at event i is deriveState(events[0..i]) without the quadratic
 * rerun; incrementalFold.deriveStateStructure.test.ts proves deriveState is
 * exactly that reduce. Seeds 5 and 8, and every 64th event of the others,
 * also call deriveState itself on the prefix; P1_CORPUS_FULL=1 does that at
 * every event of every seed.
 */
import { isDeepStrictEqual } from 'node:util';

import {
  GameStatus,
  type IGameSession,
  type IGameState,
} from '@/types/gameplay';
import { isOwnedGameSession } from '@/utils/gameplay/gameSession';
import {
  applyEvent,
  createInitialGameState,
  deriveState,
} from '@/utils/gameplay/gameState';

import {
  losslessStateImage,
  playSeededGame,
} from './incrementalFold.seededGames';

let mockBeforeAppend: ((session: IGameSession) => void) | undefined;
let mockAfterAppend: ((session: IGameSession) => void) | undefined;
jest.mock('@/utils/gameplay/gameSessionEvents', () => {
  const actual = jest.requireActual<
    typeof import('@/utils/gameplay/gameSessionEvents')
  >('@/utils/gameplay/gameSessionEvents');
  return {
    ...actual,
    appendEvent: (
      ...args: Parameters<typeof actual.appendEvent>
    ): ReturnType<typeof actual.appendEvent> => {
      mockBeforeAppend?.(args[0]);
      const after = actual.appendEvent(...args);
      if (after !== args[0]) mockAfterAppend?.(after);
      return after;
    },
  };
});

const SEEDS = Array.from({ length: 16 }, (_, index) => index + 1);
/**
 * Seeds that also compare with a literal deriveState call. C4's 2026-11-18
 * capture picked 5 (short) and 8 (automatic-fail PSRs); the engine has moved
 * since, so those traits are not re-asserted here.
 */
const LITERAL_DERIVE_STATE_SEEDS = new Set([5, 8]);
const FULL_MODE = process.env.P1_CORPUS_FULL === '1';

interface ICapturedState {
  readonly length: number;
  readonly state: IGameState;
}

function playAndCapture(seed: number): {
  readonly session: IGameSession;
  readonly byLastEventId: ReadonlyMap<string, ICapturedState>;
  readonly unownedAppends: number;
} {
  const byLastEventId = new Map<string, ICapturedState>();
  let unownedAppends = 0;
  const capture = (session: IGameSession) => {
    const last = session.events.at(-1);
    if (last) {
      byLastEventId.set(last.id, {
        length: session.events.length,
        state: session.currentState,
      });
    }
  };
  mockBeforeAppend = (before) => {
    if (!isOwnedGameSession(before)) unownedAppends += 1;
    // GameCreated is folded by createGameSession, before the first append.
    if (before.events.length === 1) capture(before);
  };
  mockAfterAppend = capture;
  try {
    return { session: playSeededGame(seed), byLastEventId, unownedAppends };
  } finally {
    mockBeforeAppend = undefined;
    mockAfterAppend = undefined;
  }
}

describe('incremental fold == full fold, seeded played games', () => {
  it.each(SEEDS)(
    'seed %i: every append incremental, equal to the full fold at every event',
    (seed) => {
      const { session, byLastEventId, unownedAppends } = playAndCapture(seed);
      const { events } = session;

      expect(unownedAppends).toBe(0);
      expect(session.currentState.status).toBe(GameStatus.Completed);
      expect(events.length).toBeGreaterThan(100);

      const literalEveryEvent =
        FULL_MODE || LITERAL_DERIVE_STATE_SEEDS.has(seed);
      let full = createInitialGameState(session.id);
      for (let index = 0; index < events.length; index += 1) {
        full = applyEvent(full, events[index]);
        const captured = byLastEventId.get(events[index].id);
        if (captured?.length !== index + 1) {
          throw new Error(
            `Seed ${seed}: event ${index} (${events[index].type}) was not produced by appendEvent at that position`,
          );
        }
        if (
          literalEveryEvent ||
          index % 64 === 0 ||
          index === events.length - 1
        ) {
          const derived = deriveState(session.id, events.slice(0, index + 1));
          if (!isDeepStrictEqual(derived, full)) {
            throw new Error(
              `Seed ${seed}: deriveState differs from its own loop at event ${index}`,
            );
          }
        }
        if (!isDeepStrictEqual(captured.state, full)) {
          expect({
            seed,
            index,
            sequence: events[index].sequence,
            type: events[index].type,
            incremental: losslessStateImage(captured.state),
          }).toEqual({
            seed,
            index,
            sequence: events[index].sequence,
            type: events[index].type,
            incremental: losslessStateImage(full),
          });
          throw new Error(
            `Seed ${seed}: incremental state differs from the full fold at event ${index} in a way the lossless image does not show`,
          );
        }
      }
      expect(
        isDeepStrictEqual(
          session.currentState,
          deriveState(session.id, events),
        ),
      ).toBe(true);
    },
    300_000,
  );
});
