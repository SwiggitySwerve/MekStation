/**
 * @spec openspec/specs/game-session-management/spec.md
 * The event-log owner's read-only display of a filtered log: sealed events
 * left out (sequence gaps kept), the seed withheld, never a continuation.
 */
import {
  GameEventType,
  GameSide,
  type IGameCreatedPayload,
  type IGameEvent,
} from '@/types/gameplay';
import { historicalBattleOpening } from '@/utils/gameplay/__tests__/historicalBattle';

import {
  createGameSession,
  endGame,
  hydrateGameSessionFromEvents,
  startGame,
} from '../gameSessionCore';
import { isOwnedGameSession } from '../gameSessionEvents';
import { deriveFoldedState } from '../gameState';

const config = {
  mapRadius: 6,
  turnLimit: 30,
  victoryConditions: ['destruction'],
  optionalRules: ['tacops_los1', 'terrain:forest'],
  seed: 91,
};
const houseRules = {
  baseId: 'mekstation',
  baseVersion: 1,
  sourceRevision: 13,
  values: { rangedPenaltyPerWound: 0, hullDownCover: 'stack' },
} as const;

/** A recorded battle log of three events, and its middle one left out. */
function gapped() {
  const match = endGame(
    startGame(
      createGameSession({ ...config, houseRules }, []),
      GameSide.Player,
    ),
    'draw',
    'aborted',
  );
  const [created, started, ended] = match.events;
  expect([created, started, ended].map((event) => event.type)).toEqual([
    GameEventType.GameCreated,
    GameEventType.GameStarted,
    GameEventType.GameEnded,
  ]);
  return { match, visible: [created, ended] as readonly IGameEvent[] };
}

describe('hydrateGameSessionFromEvents display', () => {
  it('serves a gapped log with its identities, without the seed, folded from the verified opening', () => {
    const { match, visible } = gapped();
    const before = JSON.stringify(visible);
    const display = hydrateGameSessionFromEvents(match.id, visible, {
      display: true,
    });
    expect(JSON.stringify(visible)).toBe(before);

    expect(Object.keys(display).sort()).toEqual([
      'config',
      'createdAt',
      'currentState',
      'events',
      'id',
      'matchId',
      'units',
      'updatedAt',
    ]);
    expect(display.id).toBe(match.id);
    expect(display.matchId).toBe(match.id);
    expect(display.createdAt).toBe(visible[0].timestamp);
    expect(display.updatedAt).toBe(visible[1].timestamp);
    expect(
      display.events.map(({ id, sequence, gameId }) => [id, sequence, gameId]),
    ).toEqual(
      visible.map(({ id, sequence, gameId }) => [id, sequence, gameId]),
    );
    expect(display.events[1]).toBe(visible[1]);

    const { seed: _seed, ...shown } = match.config;
    expect(display.config).toEqual(shown);
    const opening = display.events[0].payload as IGameCreatedPayload;
    const source = visible[0].payload as IGameCreatedPayload;
    expect(opening).toEqual({ ...source, config: shown });
    expect(JSON.stringify(display)).not.toMatch(/"seed":/);
    // The verified opening the server keeps still records its seed.
    expect(source.config.seed).toBe(91);

    expect(display.currentState).toEqual(deriveFoldedState(match.id, visible));
  });

  it('keeps every identity, order and opening check of the owner', () => {
    const { match, visible } = gapped();
    const [created, ended] = visible;
    for (const bad of [
      [created, { ...ended, gameId: 'another-match' }],
      [ended, created],
      [created, { ...ended, sequence: 0 }],
      [
        { ...created, sequence: 1 },
        { ...ended, sequence: 2 },
      ],
      [created, { ...created, sequence: 2 }],
    ])
      expect(() =>
        hydrateGameSessionFromEvents(match.id, bad, { display: true }),
      ).toThrow();
  });

  it.each([{ display: false }, { display: true, continuation: true }])(
    'refuses ambiguous display options %j even from an untyped caller',
    (options) => {
      const { match, visible } = gapped();
      expect(() =>
        hydrateGameSessionFromEvents(match.id, visible, options as never),
      ).toThrow(/display/i);
    },
  );

  it('rejects a request to continue a read-only broadcast mirror', () => {
    const { match } = gapped();
    expect(() =>
      hydrateGameSessionFromEvents(match.id, match.events, {
        mirror: true,
        continuation: true,
      } as never),
    ).toThrow(/mirror/i);
  });

  it('keeps historical openings on the ordinary review path', () => {
    const id = 'retained';
    const events = [historicalBattleOpening(id, config)];
    const review = hydrateGameSessionFromEvents(id, events);
    expect(review.config.seed).toBe(config.seed);
    expect(isOwnedGameSession(review)).toBe(true);
    expect(() =>
      hydrateGameSessionFromEvents(id, events, { display: true }),
    ).toThrow(/display/i);
  });

  it('never makes a display log resumable', () => {
    const { match, visible } = gapped();
    // Resumption still needs the full, ungapped sequence.
    expect(() => hydrateGameSessionFromEvents(match.id, visible)).toThrow(
      /sequence/,
    );
    // The served opening has no seed, so no reader verifies it again.
    const display = hydrateGameSessionFromEvents(match.id, visible, {
      display: true,
    });
    // Its state is not the stamped fold of the served log, so an append
    // refolds that log and meets the unverifiable opening.
    expect(isOwnedGameSession(display)).toBe(false);
    const served = [display.events[0], { ...visible[1], sequence: 1 }];
    expect(() => hydrateGameSessionFromEvents(match.id, served)).toThrow();
    expect(() =>
      hydrateGameSessionFromEvents(match.id, served, { continuation: true }),
    ).toThrow();
  });
});
