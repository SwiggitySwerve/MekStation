/**
 * A co-op player who loses connection does not lose the mission for the
 * team: a teammate takes over their units and hands them back later.
 */
import type { IServerMessage } from '@/types/multiplayer/Protocol';

import '@/lib/p2p/__tests__/battleMatchLog.test-helpers';
import { deriveCombatOutcome } from '@/lib/battle-session/outcome/combatOutcome';
import { foldMatchSession } from '@/lib/multiplayer/server/MatchSessionProjector';
import { createEmptyCampaignState } from '@/types/campaign/CampaignSync';
import {
  GameEventType,
  GamePhase,
  LockState,
} from '@/types/gameplay/GameSessionInterfaces';
import { logger } from '@/utils/logger';

import { getCampaignHostRegistry } from '../CampaignHostRegistry';
import { orderStatus } from '../orderStatus';
import {
  CAMPAIGN_SESSION,
  CREW_MATCH,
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

async function open(options: ICrewOptions = {}): Promise<CrewBattle> {
  battle = await CrewBattle.open(options);
  // Only the reconnect timer is simulated; the store and queue are real.
  jest.useFakeTimers({
    doNotFake: [
      'Date',
      'hrtime',
      'nextTick',
      'performance',
      'queueMicrotask',
      'setImmediate',
      'clearImmediate',
      'setInterval',
      'clearInterval',
    ],
  });
  return battle;
}

afterEach(async () => {
  jest.useRealTimers();
  await battle.dispose();
  jest.restoreAllMocks();
});

const change = (
  unitId: string,
  ownerPlayerId: string,
  controllerPlayerId: string,
  reason: string,
) => ({ unitId, ownerPlayerId, controllerPlayerId, reason });

const GUEST_TO_HOST = [
  change('unit-guest', 'guest', 'host', 'owner-disconnected'),
  change('unit-guest-2', 'guest', 'host', 'owner-disconnected'),
];
const GUEST_BACK = [
  change('unit-guest', 'guest', 'guest', 'owner-returned'),
  change('unit-guest-2', 'guest', 'guest', 'owner-returned'),
];

const withoutIntent = (payloads: readonly unknown[]) =>
  payloads.map((payload) => {
    const { intentId: _intentId, ...rest } = payload as {
      intentId?: string;
    };
    return rest;
  });

const changes = async () => withoutIntent(await battle.controlChanges());

const accepted = (messages: readonly IServerMessage[]) =>
  refusals(messages).length === 0;

describe.each([true, false])('co-op unit control, journal=%s', (authority) => {
  it('the host takes over when the reconnect time runs out', async () => {
    await open({ authority });
    await battle.untilActive('unit-guest');
    const survivor = battle.sockets.get('ally')!;
    await battle.drop('guest');
    expect(await changes()).toEqual([]);
    expect(battle.host.isPausedForReconnect()).toBe(true);
    const from = survivor.frames.length;

    await battle.graceExpires();

    expect(await changes()).toEqual(GUEST_TO_HOST);
    expect(battle.host.isPausedForReconnect()).toBe(false);
    expect(battle.host.isClosed()).toBe(false);
    expect(await battle.ended()).toBe(false);
    expect(survivor.kinds(from)).toEqual(['Event', 'Event', 'MatchResumed']);
    expect(accepted(await battle.pass('host', 'unit-guest'))).toBe(true);
  });

  it('only the player in command may order a unit', async () => {
    await open({ authority });
    await battle.untilActive('unit-guest');
    const before = await battle.store.getEvents(CREW_MATCH);
    expect(refusals(await battle.pass('host', 'unit-guest'))).toHaveLength(1);
    expect(refusals(await battle.pass('ally', 'unit-guest'))).toHaveLength(1);
    expect(await battle.store.getEvents(CREW_MATCH)).toEqual(before);

    await battle.lose('guest');
    expect(refusals(await battle.pass('ally', 'unit-guest'))).toHaveLength(1);
    expect(accepted(await battle.pass('host', 'unit-guest'))).toBe(true);
  });

  it('a reconnect inside the reconnect time changes nothing', async () => {
    await open({ authority });
    await battle.untilActive('unit-guest');
    await battle.drop('guest');
    await battle.join('guest');
    await battle.graceExpires();
    expect(await changes()).toEqual([]);
    expect(battle.host.isPausedForReconnect()).toBe(false);
    expect(accepted(await battle.pass('guest', 'unit-guest'))).toBe(true);
  });

  it('a returned player gets their units back at the next phase', async () => {
    await open({ authority });
    await battle.untilActive('unit-guest');
    await battle.lose('guest');
    await battle.join('guest');
    expect(await changes()).toEqual(GUEST_TO_HOST);
    expect(refusals(await battle.pass('guest', 'unit-guest'))).toHaveLength(1);
    expect(accepted(await battle.pass('host', 'unit-guest'))).toBe(true);

    await battle.nextPhase('host');
    expect(await changes()).toEqual([...GUEST_TO_HOST, ...GUEST_BACK]);
    await battle.untilActive('unit-guest');
    expect(refusals(await battle.pass('host', 'unit-guest'))).toHaveLength(1);
    expect(accepted(await battle.pass('guest', 'unit-guest'))).toBe(true);
  });

  it.each([
    ['host', 'guest'],
    ['guest', 'host'],
  ])(
    'a race for one unit accepts one order (%s sends first)',
    async (first, second) => {
      await open({ authority });
      await battle.untilActive('unit-guest');
      await battle.lose('guest');
      await battle.join('guest');
      const during = await Promise.all([
        battle.pass(first, 'unit-guest'),
        battle.pass(second, 'unit-guest'),
      ]);
      expect(during.map(accepted)).toEqual([
        first === 'host',
        second === 'host',
      ]);

      await battle.nextPhase('host');
      await battle.untilActive('unit-guest');
      const after = await Promise.all([
        battle.pass(first, 'unit-guest'),
        battle.pass(second, 'unit-guest'),
      ]);
      expect(after.map(accepted)).toEqual([
        first === 'guest',
        second === 'guest',
      ]);
    },
  );

  it('orders sent together with the phase change follow the handover', async () => {
    await open({ authority });
    await battle.untilActive('unit-guest');
    await battle.lose('guest');
    await battle.join('guest');
    await battle.passUntil(() => battle.activeUnitId === null);
    // The three commands reach the queue before the phase has changed.
    const [advanced, hostPass] = await Promise.all([
      battle.order('host', { kind: 'AdvancePhase' }),
      battle.pass('host', 'unit-guest'),
      battle.pass('guest', 'unit-guest'),
    ]);
    expect(accepted(advanced)).toBe(true);
    expect(accepted(hostPass)).toBe(false);
    expect(battle.commander('unit-guest')).toBe('guest');
  });

  it('a restart during the takeover keeps the stand-in in command', async () => {
    await open({ authority });
    await battle.untilActive('unit-guest');
    await battle.lose('guest');
    const before = await battle.store.getEvents(CREW_MATCH);
    await battle.restart();
    await battle.join('host');
    await battle.join('ally');
    expect(await battle.store.getEvents(CREW_MATCH)).toEqual(before);
    expect(battle.host.isPausedForReconnect()).toBe(false);
    expect(battle.commander('unit-guest')).toBe('host');
    await battle.join('guest');
    expect(refusals(await battle.pass('guest', 'unit-guest'))).toHaveLength(1);
    expect(accepted(await battle.pass('host', 'unit-guest'))).toBe(true);
    await battle.nextPhase('host');
    expect(await changes()).toEqual([...GUEST_TO_HOST, ...GUEST_BACK]);
  });

  it('a restart during the reconnect time starts that time again', async () => {
    await open({ authority });
    await battle.untilActive('unit-guest');
    await battle.drop('guest');
    await battle.restart();
    await battle.join('host');
    await battle.join('ally');
    expect(battle.host.isPausedForReconnect()).toBe(true);
    expect(await changes()).toEqual([]);
    await battle.graceExpires();
    expect(await changes()).toEqual(GUEST_TO_HOST);
    expect(battle.host.isPausedForReconnect()).toBe(false);
  });

  it('nobody left keeps the match paused and the first player back takes over', async () => {
    await open({ authority });
    await battle.untilActive('unit-guest');
    for (const playerId of ['guest', 'ally', 'host'])
      await battle.drop(playerId);
    await battle.graceExpires();
    expect(await changes()).toEqual([]);
    expect(await battle.ended()).toBe(false);
    expect(battle.host.isClosed()).toBe(false);
    expect(battle.host.isPausedForReconnect()).toBe(true);
    // A mission has no seats, so the pause names the players themselves.
    expect(battle.host['pauseSnapshot']()?.pendingSlots).toEqual([
      'coop:host',
      'coop:guest',
      'coop:ally',
    ]);

    await battle.join('ally');
    expect(await changes()).toEqual([
      change('unit-host', 'host', 'ally', 'owner-disconnected'),
      change('unit-guest', 'guest', 'ally', 'owner-disconnected'),
      change('unit-guest-2', 'guest', 'ally', 'owner-disconnected'),
    ]);
    expect(battle.host.isPausedForReconnect()).toBe(false);
    expect(accepted(await battle.pass('ally', 'unit-guest'))).toBe(true);
  });
});

describe('the host of a mission', () => {
  const concede = (by: string) =>
    battle.order(by, { kind: 'Concede', side: 'player' });
  const takeOver = (by: string) =>
    battle.order(by, { kind: 'TakeOver', slotId: 'coop:guest' });

  it('is the only player who may concede, and others read why', async () => {
    await open();
    for (const by of ['guest', 'ally'])
      expect(refusals(await concede(by))).toEqual([
        'INVALID_INTENT: Only the host can concede this mission.',
      ]);
    expect(await battle.ended()).toBe(false);
    expect(accepted(await concede('host'))).toBe(true);
    expect(await battle.ended()).toBe(true);
  });

  it('may concede while commanding no unit', async () => {
    await open({ separateGm: true });
    expect(accepted(await concede('gm'))).toBe(true);
    expect(battle.state.result).toMatchObject({ winner: 'opponent' });
  });

  it('takes over a missing player at once until they return', async () => {
    await open();
    await battle.untilActive('unit-guest');
    await battle.drop('guest');

    expect(accepted(await takeOver('host'))).toBe(true);

    expect(await changes()).toEqual(GUEST_TO_HOST);
    expect(battle.host.isPausedForReconnect()).toBe(false);
    await battle.join('guest');
    await battle.nextPhase('host');
    expect(await changes()).toEqual([...GUEST_TO_HOST, ...GUEST_BACK]);
  });

  it.each([
    ['another player', 'ally', true, false],
    ['the host while the player is here', 'host', false, false],
    ['a host without units in the battle', 'gm', true, true],
  ])('refuses a take-over by %s', async (_who, by, dropped, separateGm) => {
    await open({ separateGm });
    if (dropped) await battle.drop('guest');
    expect(refusals(await takeOver(by))).toHaveLength(1);
    expect(await changes()).toEqual([]);
  });
});

describe('who stands in', () => {
  it('the longest-connected teammate stands in for the host', async () => {
    await open();
    await battle.untilActive('unit-host');
    // `guest` leaves and returns, so `ally` has been connected longer.
    await battle.drop('guest');
    await battle.idle();
    jest.spyOn(Date, 'now').mockReturnValue(Date.now() + 1_000);
    await battle.join('guest');
    await battle.lose('host');
    expect(await changes()).toEqual([
      change('unit-host', 'host', 'ally', 'owner-disconnected'),
    ]);
    expect(await battle.ended()).toBe(false);
    expect((await battle.store.getMatchMeta(CREW_MATCH)).hostPlayerId).toBe(
      'host',
    );
    expect(accepted(await battle.pass('ally', 'unit-host'))).toBe(true);
  });

  it('the host stands in before a teammate who connected earlier', async () => {
    await open({ neverJoined: ['host'] });
    jest.spyOn(Date, 'now').mockReturnValue(Date.now() + 1_000);
    await battle.join('host');
    await battle.lose('guest');
    expect(await changes()).toEqual(GUEST_TO_HOST);
  });

  it('a stand-in who drops hands units back to a present owner at once', async () => {
    await open();
    await battle.untilActive('unit-guest');
    await battle.lose('guest');
    await battle.join('guest');
    expect(await changes()).toEqual(GUEST_TO_HOST);

    await battle.drop('host');

    expect((await changes()).slice(2)).toEqual(GUEST_BACK);
    // The host's own unit still has its reconnect time.
    expect(battle.host.isPausedForReconnect()).toBe(true);
    await battle.join('host');
    expect(battle.host.isPausedForReconnect()).toBe(false);
    expect(accepted(await battle.pass('guest', 'unit-guest'))).toBe(true);
  });

  it('a stand-in without units left does not pause the battle by dropping', async () => {
    await open();
    await battle.untilActive('unit-host');
    expect(
      accepted(
        await battle.order('host', { kind: 'Eject', unitId: 'unit-host' }),
      ),
    ).toBe(true);
    await battle.untilActive('unit-guest', 'ally');
    await battle.lose('guest');
    expect(await changes()).toEqual(GUEST_TO_HOST);
    await battle.join('guest');

    await battle.drop('host');

    expect((await changes()).slice(2)).toEqual(GUEST_BACK);
    expect(battle.host.isPausedForReconnect()).toBe(false);
    expect(accepted(await battle.pass('guest', 'unit-guest'))).toBe(true);
  });

  it('two players dropping both go to the host after their own time', async () => {
    await open();
    await battle.untilActive('unit-guest');
    await battle.drop('guest');
    jest.advanceTimersByTime(30_000);
    await battle.drop('ally');
    jest.advanceTimersByTime(30_000);
    await battle.idle();
    expect(await changes()).toEqual(GUEST_TO_HOST);
    expect(battle.host.isPausedForReconnect()).toBe(true);
    jest.advanceTimersByTime(30_000);
    await battle.idle();
    expect(await changes()).toEqual([
      ...GUEST_TO_HOST,
      change('unit-ally', 'ally', 'host', 'owner-disconnected'),
    ]);
    expect(battle.host.isPausedForReconnect()).toBe(false);
  });

  it('a lost stand-in is replaced, and a present owner is preferred at once', async () => {
    await open();
    await battle.untilActive('unit-guest');
    await battle.lose('guest');
    await battle.lose('host');
    expect((await changes()).slice(2)).toEqual([
      change('unit-host', 'host', 'ally', 'owner-disconnected'),
      change('unit-guest', 'guest', 'ally', 'controller-disconnected'),
      change('unit-guest-2', 'guest', 'ally', 'controller-disconnected'),
    ]);
    // `ally` drops as well; the owner is back before that time runs out.
    await battle.drop('ally');
    await battle.join('guest');
    expect((await changes()).slice(5)).toEqual(GUEST_BACK);
  });

  it('a GM without units never takes over and never ends the battle', async () => {
    await open({ separateGm: true });
    await battle.untilActive('unit-guest', 'ally');
    await battle.lose('gm');
    expect(await battle.ended()).toBe(false);
    expect(battle.host.isPausedForReconnect()).toBe(false);
    await battle.join('gm');
    for (const playerId of ['guest', 'ally', 'host'])
      await battle.drop(playerId);
    await battle.graceExpires();
    expect(await changes()).toEqual([]);
    expect(battle.host.isPausedForReconnect()).toBe(true);
    expect(refusals(await battle.pass('gm', 'unit-guest'))).toHaveLength(1);
  });

  it('a separate GM still holds the battle while they are away', async () => {
    const entry = await getCampaignHostRegistry().register(CAMPAIGN_SESSION, {
      campaignId: 'campaign',
      hostPlayerId: 'gm',
      roomCode: 'ABC234',
      state: createEmptyCampaignState('campaign'),
    });
    entry.syncSession.noteGmConnected();
    await open({ separateGm: true });
    await battle.untilActive('unit-guest', 'ally');
    entry.syncSession.noteGmDisconnected();
    await battle.lose('guest');
    expect(await changes()).toEqual([
      change('unit-guest', 'guest', 'host', 'owner-disconnected'),
      change('unit-guest-2', 'guest', 'host', 'owner-disconnected'),
    ]);
    expect(battle.host.isPausedForReconnect()).toBe(true);
    entry.syncSession.noteGmConnected();
    expect(battle.host.isPausedForReconnect()).toBe(false);
  });

  it('a playing GM who is replaced no longer holds the battle', async () => {
    const entry = await getCampaignHostRegistry().register(CAMPAIGN_SESSION, {
      campaignId: 'campaign',
      hostPlayerId: 'host',
      roomCode: 'ABC234',
      state: createEmptyCampaignState('campaign'),
    });
    entry.syncSession.noteGmConnected();
    await open();
    await battle.untilActive('unit-host');
    entry.syncSession.noteGmDisconnected();
    await battle.drop('host');
    expect(battle.host.isPausedForReconnect()).toBe(true);
    await battle.graceExpires();
    expect(battle.host.isPausedForReconnect()).toBe(false);
    expect(
      accepted(await battle.pass(battle.commander('unit-host'), 'unit-host')),
    ).toBe(true);
    await battle.restart();
    await battle.join('guest');
    await battle.join('ally');
    expect(battle.host.isPausedForReconnect()).toBe(false);
  });

  it('a player whose units are gone does not hold up the battle', async () => {
    await open();
    await battle.untilActive('unit-ally');
    expect(
      accepted(
        await battle.order('ally', { kind: 'Eject', unitId: 'unit-ally' }),
      ),
    ).toBe(true);
    await battle.drop('ally');
    expect(battle.host.isPausedForReconnect()).toBe(false);
    await battle.graceExpires();
    expect(await changes()).toEqual([]);
    expect(await battle.ended()).toBe(false);
  });

  it('a deployer who never joined is waited for, not replaced', async () => {
    await open({ neverJoined: ['ally'] });
    await battle.graceExpires();
    expect(await changes()).toEqual([]);
    expect(await battle.ended()).toBe(false);
  });
});

describe('orders that may not pass', () => {
  it('refuses a spoofed owner, however the claim is made', async () => {
    await open();
    await battle.untilActive('unit-guest');
    await battle.lose('guest');
    const before = await battle.store.getEvents(CREW_MATCH);
    const warn = jest.spyOn(logger, 'warn');
    const claims = {
      kind: 'Pass',
      unitId: 'unit-guest',
      ownerPlayerId: 'ally',
      controllerPlayerId: 'ally',
      playerId: 'host',
    } as const;
    expect(refusals(await battle.order('ally', claims))).toHaveLength(1);
    expect(warn).toHaveBeenLastCalledWith(
      expect.any(String),
      expect.objectContaining({ diagnostic: 'unit-not-owned' }),
    );
    // The envelope names the commander; the connection belongs to `ally`.
    expect(
      refusals(
        await battle.order('ally', claims, { claimedPlayerId: 'host' }),
      )[0],
    ).toContain('AUTH_REJECTED');
    // The missing owner's name does not help either.
    expect(
      refusals(
        await battle.order('ally', claims, { claimedPlayerId: 'guest' }),
      )[0],
    ).toContain('AUTH_REJECTED');
    expect(await battle.store.getEvents(CREW_MATCH)).toEqual(before);
  });

  it('refuses an order for the enemy unit, which has no owner', async () => {
    await open();
    await battle.untilActive('unit-host');
    const before = await battle.store.getEvents(CREW_MATCH);
    const warn = jest.spyOn(logger, 'warn');
    for (const kind of ['Eject', 'Pass'] as const) {
      expect(
        refusals(await battle.order('host', { kind, unitId: 'opponent' })),
      ).toHaveLength(1);
      expect(warn).toHaveBeenLastCalledWith(
        expect.any(String),
        expect.objectContaining({ diagnostic: 'unit-not-owned' }),
      );
    }
    expect(await battle.store.getEvents(CREW_MATCH)).toEqual(before);
  });

  it.each([
    ['a player', 'the enemy side', 'guest', 'opponent'],
    ['the host', 'the enemy side', 'host', 'opponent'],
    ['a GM without units', 'the enemy side', 'gm', 'opponent'],
  ] as const)(
    'refuses %s who concedes for %s',
    async (_who, _for, by, side) => {
      await open({ separateGm: by === 'gm' });
      const warn = jest.spyOn(logger, 'warn');
      expect(
        refusals(await battle.order(by, { kind: 'Concede', side })),
      ).toHaveLength(1);
      expect(warn).toHaveBeenLastCalledWith(
        expect.any(String),
        expect.objectContaining({ diagnostic: 'side-not-played' }),
      );
      expect(await battle.ended()).toBe(false);
    },
  );

  it('a mission forfeit is a loss, never a win over the server', async () => {
    await open();
    expect(accepted(await battle.order('host', { kind: 'ForfeitMatch' }))).toBe(
      true,
    );
    expect(battle.state.result).toMatchObject({ winner: 'opponent' });
  });

  it('refuses a forfeit from a GM without units', async () => {
    await open({ separateGm: true });
    expect(
      refusals(await battle.order('gm', { kind: 'ForfeitMatch' })),
    ).toHaveLength(1);
    expect(await battle.ended()).toBe(false);
  });

  it('refuses a client that uses the server control identity', async () => {
    await open();
    await battle.untilActive('unit-host');
    const before = await battle.store.getEvents(CREW_MATCH);
    expect(
      refusals(
        await battle.order(
          'host',
          { kind: 'Pass', unitId: 'unit-host' },
          { intentId: 'coop-control:forged' },
        ),
      )[0],
    ).toContain('AUTH_REJECTED');
    expect(await battle.store.getEvents(CREW_MATCH)).toEqual(before);
  });

  it('a control change that cannot be stored keeps the battle paused and is retried', async () => {
    await open();
    await battle.untilActive('unit-guest');
    const append = battle.store.appendCommandBatch;
    const failing = jest
      .spyOn(battle.store, 'appendCommandBatch')
      .mockImplementation(async (matchId, batch) => {
        if (batch.commandId.startsWith('coop-control:'))
          throw new Error('injected-store-failure');
        return append(matchId, batch);
      });
    await battle.lose('guest');
    expect(battle.host.isPausedForReconnect()).toBe(true);
    expect(await changes()).toEqual([]);
    failing.mockRestore();
    expect(accepted(await battle.pass('host', 'unit-guest'))).toBe(true);
    expect(await changes()).toEqual(GUEST_TO_HOST);
  });
});

it('keeps a stand-in’s order separate when the owner returns to command', async () => {
  await open({ authority: true });
  await battle.untilActive('unit-guest');
  await battle.lose('guest');
  const intentId = 'stand-in-pass';
  expect(
    accepted(
      await battle.order(
        'host',
        { kind: 'Pass', unitId: 'unit-guest' },
        { intentId },
      ),
    ),
  ).toBe(true);
  await battle.join('guest');
  await battle.nextPhase('host');
  expect(await changes()).toEqual([...GUEST_TO_HOST, ...GUEST_BACK]);
  const session = battle.host.getSessionForTests();
  const before = await battle.store.getEvents(CREW_MATCH);
  for (const [actor, result] of [
    ['guest', 'missed'],
    ['host', 'accepted'],
  ]) {
    expect(
      await orderStatus(
        battle.store,
        session,
        CREW_MATCH,
        actor,
        intentId,
        true,
      ),
    ).toEqual({ result });
  }
  expect(await battle.store.getEvents(CREW_MATCH)).toEqual(before);
});

describe('declarations in progress', () => {
  it('the stand-in finishes an attack turn its owner had started', async () => {
    await open();
    await battle.untilPhase(GamePhase.WeaponAttack);
    await battle.untilActive('unit-guest');
    const facing = ((battle.state.units['unit-guest'].facing + 1) % 6) as 0;
    expect(
      accepted(
        await battle.order('guest', {
          kind: 'TorsoTwist',
          unitId: 'unit-guest',
          secondaryFacing: facing,
        }),
      ),
    ).toBe(true);
    expect(battle.activeUnitId).toBe('unit-guest');
    await battle.lose('guest');
    expect(battle.activeUnitId).toBe('unit-guest');
    expect(battle.state.units['unit-guest'].secondaryFacing).toBe(facing);
    expect(accepted(await battle.pass('host', 'unit-guest'))).toBe(true);
    expect(battle.state.units['unit-guest'].secondaryFacing).toBe(facing);
  });

  it('a locked activation stands', async () => {
    await open();
    await battle.untilActive('unit-guest');
    const unit = battle.state.units['unit-guest'];
    expect(
      accepted(
        await battle.order('guest', {
          kind: 'Move',
          unitId: 'unit-guest',
          to: unit.position,
          facing: unit.facing,
          movementType: 'stationary',
        }),
      ),
    ).toBe(true);
    await battle.lose('guest');
    expect(battle.state.units['unit-guest'].lockState).toBe(LockState.Locked);
    expect(battle.state.units['unit-guest-2'].lockState).toBe(
      LockState.Pending,
    );
    await battle.untilActive('unit-guest-2');
    expect(battle.state.phase).toBe(GamePhase.Movement);
    expect(accepted(await battle.pass('host', 'unit-guest-2'))).toBe(true);
  });
});

describe('what the battle records', () => {
  it('replays who commanded each unit at every event', async () => {
    await open();
    await battle.untilActive('unit-guest');
    await battle.lose('guest');
    await battle.join('guest');
    await battle.nextPhase('host');
    const events = await battle.store.getEvents(CREW_MATCH);
    const seen = events.map(
      (_, index) =>
        foldMatchSession(CREW_MATCH, events.slice(0, index + 1)).currentState
          .units['unit-guest']?.controllerPlayerId,
    );
    expect(Array.from(new Set(seen))).toEqual([undefined, 'host', 'guest']);
    expect(foldMatchSession(CREW_MATCH, events).currentState).toEqual(
      battle.state,
    );
  });

  it('credits the same units and pilots with and without a takeover', async () => {
    await open();
    await battle.untilActive('unit-guest');
    await battle.lose('guest');
    await battle.nextPhase('host');
    expect(
      accepted(await battle.order('host', { kind: 'Concede', side: 'player' })),
    ).toBe(true);
    const events = await battle.store.getEvents(CREW_MATCH);
    const plain = events
      .filter((event) => event.type !== GameEventType.UnitControlChanged)
      .map((event, sequence) => ({ ...event, sequence }));
    expect(plain.length).toBeLessThan(events.length);
    const outcome = (log: typeof plain) => {
      const {
        capturedAt: _capturedAt,
        report: { log: _log, ...report },
        ...rest
      } = deriveCombatOutcome(foldMatchSession(CREW_MATCH, log), {});
      return { ...rest, report };
    };
    expect(outcome([...events])).toEqual(outcome(plain));
    expect(JSON.stringify(outcome([...events]))).toContain('unit-guest');
  });
});

describe('a GM rewind', () => {
  it('to before the takeover hands the units over again', async () => {
    await open({ authority: true });
    await battle.untilActive('unit-guest');
    const last = (await battle.store.getEvents(CREW_MATCH)).at(-1)!.sequence;
    await battle.lose('guest');
    expect(accepted(await battle.pass('host', 'unit-guest'))).toBe(true);

    await battle.rewindTo(last);

    expect(battle.commander('unit-guest')).toBe('host');
    expect(battle.host.isPausedForReconnect()).toBe(false);
    expect(refusals(await battle.pass('ally', 'unit-guest'))).toHaveLength(1);
    expect(accepted(await battle.pass('host', 'unit-guest'))).toBe(true);
  });

  it('gives units back to an owner who has returned', async () => {
    await open({ authority: true });
    await battle.untilActive('unit-guest');
    const last = (await battle.store.getEvents(CREW_MATCH)).at(-1)!.sequence;
    await battle.lose('guest');
    await battle.join('guest');
    expect(battle.commander('unit-guest')).toBe('host');

    await battle.rewindTo(last);

    expect(accepted(await battle.pass('guest', 'unit-guest'))).toBe(true);
  });
});

describe('versus matches', () => {
  it.each([
    ['host', 'opponent', 'player'],
    ['guest', 'player', 'opponent'],
  ] as const)(
    '%s may concede only for their own side',
    async (by, other, own) => {
      await open({ versus: true });
      expect(
        refusals(await battle.order(by, { kind: 'Concede', side: other })),
      ).toHaveLength(1);
      expect(await battle.ended()).toBe(false);
      expect(
        accepted(await battle.order(by, { kind: 'Concede', side: own })),
      ).toBe(true);
      expect(battle.state.result).toMatchObject({ winner: other });
    },
  );
});
