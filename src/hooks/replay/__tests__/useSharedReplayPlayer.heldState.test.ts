/**
 * The player holds the states it has folded. Each must be the state a fold
 * from the start gives at that event, however the playhead got there.
 */
import { act, renderHook } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { open } from '@/lib/campaign/battle/__tests__/campaignBattleFixture';
import { playCampaignBattle } from '@/lib/campaign/battle/campaignAutomation';
import { soloPlayerView } from '@/lib/campaign/battle/soloPlayerView';
import {
  GameEventType,
  type IGameEvent,
  type IGameState,
} from '@/types/gameplay';
import { deriveState } from '@/utils/gameplay/gameState';
import { applyEvent } from '@/utils/gameplay/gameState/eventDispatch';

import { useHexMapStateFromEvents } from '../useHexMapStateFromEvents';
import { useSharedReplayPlayer } from '../useSharedReplayPlayer';

jest.mock('@/utils/gameplay/gameState/eventDispatch', () => {
  const actual = jest.requireActual('@/utils/gameplay/gameState/eventDispatch');
  return { ...actual, applyEvent: jest.fn(actual.applyEvent) };
});

const folded = jest.mocked(applyEvent);

const battle = playCampaignBattle(open());
const seeded = battle.session.events;
const redacted = soloPlayerView(battle).session;
const openingState = deriveState(redacted.id, [seeded[0]]);

const swamp = readFileSync(
  path.join(
    process.cwd(),
    'packages/engine/src/lib/events/replay/__fixtures__/legacy-psr-unfixed/deep-swamp-continuation.ndjson',
  ),
  'utf8',
)
  .split('\n')
  .filter((line) => line.trim().length > 0)
  .map((line) => JSON.parse(line) as IGameEvent);

/** The battle with a game master's corrections after two of its events. */
function corrected(): readonly IGameEvent[] {
  const unitId = Object.keys(openingState.units)[0];
  const correction = (after: number, payload: object): IGameEvent =>
    ({
      ...seeded[after],
      id: `correction-${after}`,
      type: GameEventType.GmCorrectionApplied,
      payload: { unitId, ...payload },
    }) as unknown as IGameEvent;
  const middle = Math.floor(seeded.length / 2);
  return [
    ...seeded.slice(0, 5),
    correction(4, { family: 'heat', heat: 9 }),
    ...seeded.slice(5, middle),
    correction(middle - 1, {
      family: 'position-facing',
      position: { q: 1, r: 1 },
      facing: 3,
    }),
    ...seeded.slice(middle),
  ];
}

function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    Object.values(value).forEach(deepFreeze);
  }
  return value;
}

interface IPlayed {
  readonly gameId: string;
  readonly events: readonly IGameEvent[];
  readonly verifiedOpeningState?: IGameState;
}

const LOGS: readonly (readonly [
  string,
  IPlayed,
  (index: number) => IGameState,
])[] = [
  ['an old log', { gameId: 'swamp', events: swamp }, foldOf('swamp', swamp)],
  [
    'a log with game master corrections',
    { gameId: redacted.id, events: corrected() },
    foldOf(redacted.id, corrected()),
  ],
  [
    'a seedless log with its verified opening state',
    {
      gameId: redacted.id,
      events: redacted.events,
      verifiedOpeningState: openingState,
    },
    foldOf(redacted.id, [seeded[0], ...redacted.events.slice(1)]),
  ],
];

/** The engine's own fold from the start. */
function foldOf(gameId: string, events: readonly IGameEvent[]) {
  return (index: number) => deriveState(gameId, events.slice(0, index + 1));
}

const play = (initialProps: IPlayed) =>
  renderHook((props: IPlayed) => useSharedReplayPlayer(props), {
    initialProps,
    reactStrictMode: true,
  });

describe.each(LOGS)('the replayed state of %s', (_, played, expectedAt) => {
  it('is the fold from the start at every event, forward, back and by jumps', () => {
    const { result } = play(played);
    const last = played.events.length - 1;
    const check = (index: number) => {
      expect(result.current.currentIndex).toBe(index);
      // Frozen, so a later step that changed a held state would throw.
      expect(deepFreeze(result.current.currentState)).toEqual(
        expectedAt(index),
      );
    };
    act(() => result.current.jumpToIndex(Math.floor(last / 2)));
    check(Math.floor(last / 2));
    act(() => result.current.stop());
    for (let index = 0; index <= last; index += 1) {
      check(index);
      act(() => result.current.stepForward());
    }
    for (let index = last; index >= 0; index -= 1) {
      check(index);
      act(() => result.current.stepBackward());
    }
    for (const index of [last, 3, last - 1, 0, 7]) {
      act(() => result.current.jumpToIndex(index));
      check(index);
    }
  });
});

it('follows a growing log, a changed log and another game', () => {
  const at = 20;
  const { result, rerender } = play({
    gameId: redacted.id,
    events: seeded.slice(0, at + 1),
  });
  act(() => result.current.jumpToIndex(at));
  const grown = foldOf(redacted.id, seeded);
  expect(result.current.currentState).toEqual(grown(at));

  rerender({ gameId: redacted.id, events: seeded });
  act(() => result.current.stepForward());
  expect(result.current.currentState).toEqual(grown(at + 1));

  const changed = corrected();
  rerender({ gameId: redacted.id, events: changed });
  expect(result.current.currentState).toEqual(
    foldOf(redacted.id, changed)(at + 1),
  );
  expect(result.current.currentState).not.toEqual(grown(at + 1));

  rerender({ gameId: 'swamp', events: swamp });
  expect(result.current.currentState).toEqual(foldOf('swamp', swamp)(at + 1));

  // A shorter log leaves the playhead past its end: the last state shows.
  rerender({ gameId: 'swamp', events: swamp.slice(0, 4) });
  expect(result.current.currentState).toEqual(foldOf('swamp', swamp)(3));
  rerender({ gameId: 'swamp', events: [] });
  expect(result.current.currentState).toEqual(deriveState('swamp', []));
});

it('applies each event once, and none where the state is not read', () => {
  const { result } = renderHook(() =>
    useSharedReplayPlayer({ gameId: 'swamp', events: swamp }),
  );
  folded.mockClear();
  for (let step = 1; step < swamp.length; step += 1)
    act(() => result.current.stepForward());
  expect(result.current.isAtEnd).toBe(true);
  expect(folded.mock.calls.length).toBe(0);

  act(() => result.current.stop());
  for (let step = 0; step < swamp.length; step += 1) {
    void result.current.currentState;
    act(() => result.current.stepForward());
  }
  for (let step = 0; step < swamp.length; step += 1) {
    void result.current.currentState;
    act(() => result.current.stepBackward());
  }
  expect(folded.mock.calls.length).toBe(swamp.length);
});

it('reads the opening of the map once, and still refuses a seedless one', () => {
  const hex = {
    coordinate: { q: 0, r: 0 },
    elevation: 0,
    features: [{ type: 'clear', level: 0 }],
  };
  const events = [
    { ...seeded[0], payload: { ...seeded[0].payload, hexTerrain: [hex] } },
    ...seeded.slice(1),
  ] as readonly IGameEvent[];
  const { result, rerender } = renderHook(
    ({ at }) => useHexMapStateFromEvents(events, at),
    { initialProps: { at: 0 } },
  );
  const [opening] = result.current.hexTerrain;
  expect(opening).toEqual(hex);
  rerender({ at: 1 });
  expect(result.current.hexTerrain[0]).toBe(opening);

  const error = jest.spyOn(console, 'error').mockImplementation(() => {});
  expect(() =>
    renderHook(() => useHexMapStateFromEvents(redacted.events, 0)),
  ).toThrow();
  error.mockRestore();
});
