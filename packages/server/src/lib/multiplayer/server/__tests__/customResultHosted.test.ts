/** Hosted matches with a custom objective: who may say it is met. */
import type { IIntent, IServerMessage } from '@/types/multiplayer/Protocol';

import { _setCombatJournalAuthorityModeForTests } from '@/lib/multiplayer/server/matchJournalAuthority';
import { GameEventType } from '@/types/gameplay/GameSessionInterfaces';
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
      markMatchCompleted: jest.fn(async () => undefined),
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

  it('refuses the disconnected player even once a stand-in has lifted the pause', async () => {
    await open({ teams: true });
    expect(refusals(await say('host', 'player', 'draw'))).toEqual([]);
    // Let reconnect grace expire before the stand-in asks for the seat.
    jest.useFakeTimers({
      doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'],
    });
    try {
      await battle.lose('rival');
    } finally {
      jest.useRealTimers();
    }
    expect(
      refusals(
        await battle.order('guest', { kind: 'TakeOver', slotId: 'bravo-2' }),
      ),
    ).toEqual([]);
    expect(battle.host.isPausedForReconnect()).toBe(false);
    expect(refusals(await say('rival', 'opponent', 'draw'))).toHaveLength(1);
    expect(await battle.ended()).toBe(false);
    expect(refusals(await say('guest', 'opponent', 'draw'))).toEqual([]);
    expect(battle.state.result?.winner).toBe('draw');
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

const endings = async () =>
  (await battle.store.getEvents(battle.host.matchId)).filter(
    (event) => event.type === GameEventType.GameEnded,
  );

it.each(['player', 'draw'] as const)(
  'binds Agree to the original %s proposal across a pre-journal restart',
  async (winner) => {
    await open({ versus: true, authority: false });
    _setCombatJournalAuthorityModeForTests('enabled');
    await battle.restart();
    await battle.join('guest');
    await battle.join('host');
    expect(battle.host.isJournalAuthorityEnabled()).toBe(false);
    expect(refusals(await say('host', 'player', winner))).toEqual([]);
    const original = {
      kind: 'Intent',
      ts: new Date().toISOString(),
      playerId: 'guest',
      matchId: battle.host.matchId,
      intentId: 'late-answer',
      intent: {
        kind: 'DeclareResult',
        side: 'opponent',
        winner,
        answer: true,
        proposalNumber: 1,
      },
    } as const;
    expect(refusals(await say('host', 'player', null))).toEqual([]);
    expect(refusals(await say('host', 'player', winner))).toEqual([]);
    await battle.restart();
    await battle.join('guest');
    await battle.join('host');
    const reply = await battle.host.handleIntent(
      original,
      'guest-connection',
      'guest',
      'socket',
    );
    expect(refusals(reply)).toHaveLength(1);
    // Older pages could send Agree with or without the answer flag.
    const { proposalNumber: _number, ...unversioned } = original.intent;
    expect(refusals(await battle.order('guest', unversioned))).toHaveLength(1);
    expect(refusals(await say('guest', 'opponent', winner))).toHaveLength(1);
    expect(battle.state.victoryProposal).toEqual({ by: 'player', winner });
    expect(await endings()).toHaveLength(0);
    expect(
      refusals(
        await battle.order('guest', { ...original.intent, proposalNumber: 2 }),
      ),
    ).toEqual([]);
    expect(battle.state.result?.winner).toBe(winner);
    expect(await endings()).toHaveLength(1);
  },
);

it.each(['player', 'draw'] as const)(
  'keeps a replacement %s when a delayed Decline or Withdraw arrives on an old save',
  async (winner) => {
    await open({ versus: true, authority: false });
    _setCombatJournalAuthorityModeForTests('enabled');
    await battle.restart();
    await battle.join('guest');
    await battle.join('host');
    expect(battle.host.isJournalAuthorityEnabled()).toBe(false);
    expect(refusals(await say('host', 'player', 'draw'))).toEqual([]);
    expect(refusals(await say('host', 'player', null))).toEqual([]);
    expect(refusals(await say('host', 'player', winner))).toEqual([]);
    await battle.restart();
    await battle.join('host');
    await battle.join('guest');

    const before = await battle.store.getEvents(battle.host.matchId);
    for (const [player, side] of [
      ['guest', 'opponent'],
      ['host', 'player'],
    ] as const) {
      // A previous guest sent no number. A current guest saw proposal 1.
      expect(refusals(await say(player, side, null))).toHaveLength(1);
      expect(
        refusals(
          await battle.order(player, {
            kind: 'DeclareResult',
            side,
            winner: null,
            proposalNumber: 1,
          }),
        ),
      ).toHaveLength(1);
    }
    expect(await battle.store.getEvents(battle.host.matchId)).toEqual(before);
    expect(battle.state.victoryProposal).toEqual({ by: 'player', winner });
    expect(
      refusals(
        await battle.order('guest', {
          kind: 'DeclareResult',
          side: 'opponent',
          winner: null,
          proposalNumber: 2,
        }),
      ),
    ).toEqual([]);
    expect(battle.state.victoryProposal).toBeUndefined();
    expect(await endings()).toHaveLength(0);
  },
);

it('lets an old guest decline the first claim and a current host withdraw a later claim', async () => {
  await open({ versus: true, authority: false });
  expect(refusals(await say('host', 'player', 'player'))).toEqual([]);
  expect(refusals(await say('guest', 'opponent', null))).toEqual([]);
  expect(refusals(await say('host', 'player', 'draw'))).toEqual([]);
  expect(
    refusals(
      await battle.order('host', {
        kind: 'DeclareResult',
        side: 'player',
        winner: null,
        proposalNumber: 2,
      }),
    ),
  ).toEqual([]);
  expect(battle.state.victoryProposal).toBeUndefined();
  expect(await endings()).toHaveLength(0);
});

it('never turns a late Agree into surrender on a pre-journal save', async () => {
  await open({ versus: true, authority: false });
  _setCombatJournalAuthorityModeForTests('enabled');
  await battle.restart();
  await battle.join('guest');
  await battle.join('host');
  expect(battle.host.isJournalAuthorityEnabled()).toBe(false);
  expect(refusals(await say('host', 'player', 'player'))).toEqual([]);
  const answer = {
    kind: 'DeclareResult',
    side: 'opponent',
    winner: 'player',
  } as const;
  expect(refusals(await say('host', 'player', null))).toEqual([]);
  expect(battle.state.victoryProposal).toBeUndefined();
  const reply = await battle.host.handleIntent(
    {
      kind: 'Intent',
      ts: new Date().toISOString(),
      playerId: 'guest',
      matchId: battle.host.matchId,
      intentId: 'late-answer',
      intent: answer,
    },
    'guest-connection',
    'guest',
    'socket',
  );
  expect(refusals(reply)).toHaveLength(1);
  expect(await endings()).toHaveLength(0);
  expect(battle.state.result).toBeUndefined();
  expect(
    refusals(
      await battle.order('guest', { kind: 'Concede', side: 'opponent' }),
    ),
  ).toEqual([]);
  expect(battle.state.result).toMatchObject({
    winner: 'player',
    reason: 'concede',
  });
  expect(await endings()).toHaveLength(1);
});

it.each([true, false])(
  'the turn limit still ends a game with a pending result, journal=%s',
  async (authority) => {
    await open({ teams: true, authority, turnLimit: 1 });
    expect(refusals(await say('host', 'player', 'player'))).toEqual([]);
    for (let i = 0; i < 25 && !(await battle.ended()); i++)
      await battle.nextPhase('host');
    expect(await endings()).toHaveLength(1);
    expect(battle.state.result?.reason).toBe('turn_limit');
    expect(refusals(await say('guest', 'opponent', 'player'))).toHaveLength(1);
    expect(await endings()).toHaveLength(1);
  },
);

it('refuses a late answer to a draw instead of opening another proposal', async () => {
  await open({ versus: true, authority: false });
  expect(refusals(await say('host', 'player', 'draw'))).toEqual([]);
  expect(refusals(await say('host', 'player', null))).toEqual([]);
  expect(
    refusals(
      await battle.order('guest', {
        kind: 'DeclareResult',
        side: 'opponent',
        winner: 'draw',
        answer: true,
      }),
    ),
  ).toHaveLength(1);
  expect(battle.state.victoryProposal).toBeUndefined();
  expect(await endings()).toHaveLength(0);
});

it('still takes a claim and agreement after reopening a record without seats', async () => {
  battle = await CrewBattle.open({
    versus: true,
    meta: (meta) => ({
      ...meta,
      seats: undefined,
      config: { ...meta.config, customObjective: 'Hold the gate.' },
    }),
  });
  await battle.restart();
  await battle.join('guest');
  await battle.join('host');
  expect(refusals(await say('host', undefined, 'draw'))).toHaveLength(1);
  expect(refusals(await say('host', 'player', 'draw'))).toEqual([]);
  expect(refusals(await say('guest', 'opponent', 'draw'))).toEqual([]);
  expect(await endings()).toHaveLength(1);
});

it('refuses an unmarked draw answer between withdrawal and a repeated proposal', async () => {
  await open({ versus: true, authority: false });
  _setCombatJournalAuthorityModeForTests('enabled');
  await battle.restart();
  await battle.join('host');
  await battle.join('guest');
  expect(battle.host.isJournalAuthorityEnabled()).toBe(false);
  expect(refusals(await say('host', 'player', 'draw'))).toEqual([]);
  expect(refusals(await say('host', 'player', null))).toEqual([]);
  await battle.restart();
  await battle.join('host');
  await battle.join('guest');
  const late = await battle.host.handleIntent(
    {
      kind: 'Intent',
      ts: new Date().toISOString(),
      matchId: battle.host.matchId,
      playerId: 'guest',
      intentId: 'old-agree',
      intent: { kind: 'DeclareResult', side: 'opponent', winner: 'draw' },
    },
    'guest-connection',
    'guest',
    'socket',
  );
  expect(refusals(late)).toHaveLength(1);
  expect(battle.state.victoryProposal).toBeUndefined();
  expect(refusals(await say('host', 'player', 'draw'))).toEqual([]);
  expect(battle.state.victoryProposal).toEqual({
    by: 'player',
    winner: 'draw',
  });
  expect(await endings()).toHaveLength(0);
});

it('distinguishes a fresh draw offer from an answer even when both players propose', async () => {
  await open({ versus: true, authority: false });
  expect(refusals(await say('host', 'player', 'draw'))).toEqual([]);
  const offer = {
    kind: 'DeclareResult',
    side: 'opponent',
    winner: 'draw',
    answer: false,
  } as const;
  expect(refusals(await battle.order('guest', offer))).toHaveLength(1);
  expect(await endings()).toHaveLength(0);
  expect(refusals(await say('host', 'player', null))).toEqual([]);
  expect(refusals(await battle.order('guest', offer))).toEqual([]);
  expect(battle.state.victoryProposal).toEqual({
    by: 'opponent',
    winner: 'draw',
  });
  expect(refusals(await say('host', 'player', 'draw'))).toEqual([]);
  expect(await endings()).toHaveLength(1);
});

it.each([true, false])(
  'preserves the host’s ruling in an existing hidden co-op mission, journal=%s',
  async (authority) => {
    battle = await CrewBattle.open({
      authority,
      meta: (meta) => ({
        ...meta,
        config: {
          ...meta.config,
          customObjective: 'Hold the gate.',
          fogOfWar: true,
        },
      }),
    });
    _setCombatJournalAuthorityModeForTests('enabled');
    await battle.restart();
    for (const id of ['host', 'guest', 'ally']) await battle.join(id);
    expect(battle.host.isJournalAuthorityEnabled()).toBe(authority);
    expect(refusals(await say('guest', undefined, 'player'))).toHaveLength(1);
    expect(refusals(await say('host', undefined, 'player'))).toEqual([]);
    expect(battle.state.result).toMatchObject({
      winner: 'player',
      reason: 'objective',
    });
    await battle.restart();
    expect(battle.state.result?.winner).toBe('player');
    expect(await endings()).toHaveLength(1);
  },
);

it.each([true, false])(
  'keeps the host ruling after reopening a hidden standalone battle against AI, journal=%s',
  async (authority) => {
    battle = await CrewBattle.open({
      authority,
      versus: true,
      aiGuest: true,
      neverJoined: ['guest'],
      meta: (meta) => ({
        ...meta,
        config: {
          ...meta.config,
          customObjective: 'Hold the gate.',
          fogOfWar: true,
        },
      }),
    });
    _setCombatJournalAuthorityModeForTests('enabled');
    await battle.restart();
    await battle.join('host');
    expect(battle.host.isJournalAuthorityEnabled()).toBe(authority);
    expect(refusals(await say('host', 'player', 'player'))).toHaveLength(1);
    expect(refusals(await say('host', undefined, 'player'))).toEqual([]);
    await battle.restart();
    expect(battle.state.result).toMatchObject({
      winner: 'player',
      reason: 'objective',
    });
    expect(await endings()).toHaveLength(1);
  },
);
