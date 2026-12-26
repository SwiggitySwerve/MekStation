/** Hosted matches with a custom objective: who may say it is met. */
import type { IIntent, IServerMessage } from '@/types/multiplayer/Protocol';

import '@/lib/p2p/__tests__/battleMatchLog.test-helpers';
import {
  CrewBattle,
  refusals,
  type ICrewOptions,
} from './coopUnitControl.test-helpers';

// The browser match log does not exist on the server.
jest.mock('@/lib/p2p/matchLogStorage', () => {
  const actual = jest.requireActual<typeof import('@/lib/p2p/matchLogStorage')>(
    '@/lib/p2p/matchLogStorage',
  );
  return {
    ...actual,
    matchLogStorage: {
      ...actual.matchLogStorage,
      appendEvent: jest.fn(async () => undefined),
    },
  };
});

let battle: CrewBattle;

const open = async (
  {
    seats: players,
    ...options
  }: ICrewOptions & { readonly seats?: readonly string[] },
  custom = true,
) => {
  battle = await CrewBattle.open({
    ...options,
    meta: (meta) => ({
      ...meta,
      ...(players && {
        seats: meta.seats?.map((seat, index) => ({
          ...seat,
          occupant: {
            playerId: players[index]!,
            displayName: players[index]!,
          },
        })),
        sideAssignments: [
          { playerId: players[0]!, side: 'player' as const },
          { playerId: players[1]!, side: 'opponent' as const },
        ],
      }),
      config: {
        ...meta.config,
        ...(custom ? { customObjective: 'Hold the gate.' } : {}),
      },
    }),
  });
};

afterEach(async () => {
  await battle.dispose();
});

type Result = Extract<IIntent['intent'], { kind: 'DeclareResult' }>;
const say = (
  by: string,
  side: Result['side'],
  winner: Result['winner'],
): Promise<readonly IServerMessage[]> =>
  battle.order(by, {
    kind: 'DeclareResult',
    ...(side ? { side } : {}),
    winner,
  });

describe.each([true, false])(
  'hosted custom objective, journal=%s',
  (authority) => {
    it('ends once the other side agrees, across a restart', async () => {
      await open({ versus: true, authority });
      expect(refusals(await say('guest', 'opponent', 'opponent'))).toEqual([]);
      await battle.restart();
      await battle.join('host');
      await battle.join('guest');
      expect(battle.state.victoryProposal).toEqual({
        by: 'opponent',
        winner: 'opponent',
      });
      expect(await battle.ended()).toBe(false);
      expect(refusals(await say('host', 'player', 'opponent'))).toEqual([]);
      expect(battle.state.result).toMatchObject({
        winner: 'opponent',
        reason: 'objective',
      });
    });
  },
);

it('is proposed and answered by one player on both sides', async () => {
  await open({
    versus: true,
    neverJoined: ['guest'],
    seats: ['host', 'host'],
  });
  expect(refusals(await say('host', 'opponent', 'opponent'))).toEqual([]);
  expect(await battle.ended()).toBe(false);
  expect(refusals(await say('host', 'player', 'opponent'))).toEqual([]);
  expect(battle.state.result).toMatchObject({ winner: 'opponent' });
});

describe('who may say it', () => {
  it.each<[string, ICrewOptions, string, Result['side'], Result['winner']]>([
    [
      'a player for the other side',
      { versus: true },
      'guest',
      'player',
      'player',
    ],
    [
      'a player ruling as game master',
      { versus: true },
      'guest',
      undefined,
      'opponent',
    ],
    [
      'a claim no human can answer',
      { versus: true, aiGuest: true, neverJoined: ['guest'] },
      'host',
      'player',
      'player',
    ],
    [
      'a player giving up for a teammate',
      { teams: true },
      'guest',
      'opponent',
      'player',
    ],
    [
      'a mission player giving up for the crew',
      {},
      'guest',
      'player',
      'opponent',
    ],
  ])('refuses %s', async (_case, options, by, side, winner) => {
    await open(options);
    const before = await battle.store.getEvents(battle.host.matchId);
    expect(refusals(await say(by, side, winner))).toHaveLength(1);
    expect(await battle.store.getEvents(battle.host.matchId)).toEqual(before);
  });

  it('does not accept an answer from an absent player', async () => {
    await open({ teams: true });
    expect(refusals(await say('host', 'player', 'draw'))).toEqual([]);
    await battle.drop('guest');
    expect(refusals(await say('guest', 'opponent', 'draw'))).toHaveLength(1);
    expect(await battle.ended()).toBe(false);
  });

  it('takes one present opponent’s agreement even with a teammate', async () => {
    await open({ teams: true });
    expect(refusals(await say('host', 'player', 'player'))).toEqual([]);
    expect(refusals(await say('guest', 'opponent', 'player'))).toEqual([]);
    expect(battle.state.result).toMatchObject({ winner: 'player' });
  });

  it('does not let a playing host bypass the other player', async () => {
    await open({ versus: true });
    expect(refusals(await say('host', undefined, 'player'))).toHaveLength(1);
    expect(await battle.ended()).toBe(false);
  });

  it('refuses a battle without the objective', async () => {
    await open({ versus: true }, false);
    expect(refusals(await say('host', undefined, 'player'))).toHaveLength(1);
    expect(await battle.ended()).toBe(false);
  });

  it.each<[string, ICrewOptions, string]>([
    [
      'the host against the computer',
      { versus: true, aiGuest: true, neverJoined: ['guest'] },
      'host',
    ],
    ['a game master who commands nothing', { separateGm: true }, 'gm'],
  ])('lets %s rule', async (_case, options, by) => {
    await open(options);
    expect(refusals(await say(by, undefined, 'draw'))).toEqual([]);
    expect(battle.state.result).toMatchObject({
      winner: 'draw',
      reason: 'objective',
    });
  });
});
