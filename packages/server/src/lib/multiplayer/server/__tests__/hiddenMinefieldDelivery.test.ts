import type { IAdaptedUnit } from '@/engine/types';
/**
 * A hosted match with hidden mines: nothing the server serialises to a player
 * names a field before it goes off.
 */
import type { ICampaignBattle } from '@/lib/campaign/battle/campaignBattle';
import type {
  IGameEvent,
  IGameState,
  IMinefieldChangedPayload,
} from '@/types/gameplay';
import type { IServerMessage } from '@/types/multiplayer/Protocol';

import { createMinimalGrid } from '@/engine/GameEngine.helpers';
import { InteractiveSession } from '@/engine/InteractiveSession';
import { soloPlayerView } from '@/lib/campaign/battle/soloPlayerView';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import {
  Facing,
  GameEventType,
  GamePhase,
  GameSide,
  LockState,
  MovementType,
} from '@/types/gameplay';
import { REPLAY_FIDELITY_READER_MAX_VERSION } from '@/types/gameplay/ReplayFidelityVersion';
import { createMinefieldChangedEvent } from '@/utils/gameplay/gameEvents/status';
import {
  appendEvent,
  createGameSession,
} from '@/utils/gameplay/gameSessionCore';
import { applyEvent, deriveState } from '@/utils/gameplay/gameState';

import { InMemoryMatchStore } from '../InMemoryMatchStore';
import { ServerMatchHost, type IMatchSocket } from '../ServerMatchHost';

const MATCH_ID = 'hidden-minefields';
const HIDDEN = '3,-2';
const KNOWN = '-4,1';
const FIELD = { damagePerLeg: 0, density: 10, type: 'conventional' } as const;

function socket(): IMatchSocket & { readonly sent: string[] } {
  const sent: string[] = [];
  return {
    send: (data: string) => void sent.push(data),
    close() {},
    readyState: 1,
    sent,
  } as unknown as IMatchSocket & { readonly sent: string[] };
}

function unit(id: string, side: GameSide, r: number): IAdaptedUnit {
  return {
    id,
    side,
    position: { q: 0, r },
    facing: Facing.North,
    heat: 0,
    movementThisTurn: MovementType.Stationary,
    hexesMovedThisTurn: 0,
    armor: {},
    structure: {},
    destroyedLocations: [],
    destroyedEquipment: [],
    ammo: {},
    pilotWounds: 0,
    pilotConscious: true,
    destroyed: false,
    lockState: LockState.Pending,
    weapons: [],
    walkMP: 4,
    runMP: 6,
    jumpMP: 0,
  } as IAdaptedUnit;
}

/** A hosted match whose opening lays one hidden and one known field. */
async function minedHost(opponent = 'player-two') {
  const store = new InMemoryMatchStore();
  const now = new Date().toISOString();
  await store.createMatch({
    matchId: MATCH_ID,
    hostPlayerId: 'player-one',
    playerIds: ['player-one', 'player-two'],
    sideAssignments: [
      { playerId: 'player-one', side: 'player' },
      { playerId: opponent, side: 'opponent' },
    ],
    status: 'active',
    createdAt: now,
    updatedAt: now,
    config: { mapRadius: 6, turnLimit: 5, fogOfWar: false },
  });
  const units = [
    unit('unit-one', GameSide.Player, 0),
    unit('unit-two', GameSide.Opponent, 3),
  ];
  const session = new InteractiveSession(
    6,
    5,
    new SeededRandom(11),
    createMinimalGrid(6),
    [units[0]!],
    [units[1]!],
    units.map((u) => ({
      id: u.id,
      name: u.id,
      side: u.side,
      unitRef: u.id,
      pilotRef: `${u.id}-pilot`,
      gunnery: 4,
      piloting: 5,
    })),
    {},
    () => 3,
    [],
    ['elimination'],
    11,
    undefined,
    undefined,
    {
      id: MATCH_ID,
      minefields: {
        [HIDDEN]: { ...FIELD, hidden: true },
        [KNOWN]: FIELD,
      },
    },
  );
  const host = new ServerMatchHost(MATCH_ID, store, session);
  // The host saves its opening on its own.
  await Promise.resolve();
  await Promise.resolve();
  return { host, store, session };
}

const names = (sent: readonly string[]) => sent.join('\n');

/** The events one socket was sent, in replay chunks and live frames. */
function received(sent: readonly string[]): IGameEvent[] {
  return sent
    .map((data) => JSON.parse(data) as IServerMessage)
    .flatMap((message) => {
      if (message.kind === 'ReplayChunk') return message.events as IGameEvent[];
      return message.kind === 'Event' ? [message.event as IGameEvent] : [];
    });
}

/** What one reconnect request over the peer channel is answered with. */
async function reconnect(host: ServerMatchHost): Promise<string> {
  const sent: unknown[] = [];
  await host.handleReconnectRequest(
    {
      kind: 'reconnect-request',
      matchId: MATCH_ID,
      authorPeerId: 'peer-two',
      lastLocalSeq: -1,
    },
    {
      broadcastReplayStream: (stream) => void sent.push(stream),
      broadcastRejection: (reason: unknown) => void sent.push(reason),
      broadcastReconnectReject: (reason: unknown) => void sent.push(reason),
    } as Parameters<ServerMatchHost['handleReconnectRequest']>[1],
    {
      getMatchMetadata: async () => ({
        matchId: MATCH_ID,
        hostPeerId: 'peer-one',
        guestPeerId: 'peer-two',
      }),
    } as unknown as Parameters<ServerMatchHost['handleReconnectRequest']>[2],
  );
  return JSON.stringify(sent);
}

const fold = (events: readonly IGameEvent[]): IGameState =>
  events.reduce(applyEvent, deriveState(MATCH_ID, []));

describe('hidden minefields on the hosted wire', () => {
  it('a join replay names the known field and not the hidden one', async () => {
    const { host, session } = await minedHost();
    const player = socket();
    host.attachSocket(player, 'player-two');
    await host.handleSessionJoin(
      player,
      'player-two',
      undefined,
      MATCH_ID,
      0,
      REPLAY_FIDELITY_READER_MAX_VERSION,
    );
    const events = received(player.sent);
    expect(events.map((event) => event.type)).toContain(
      GameEventType.GameCreated,
    );
    expect(names(player.sent)).toContain(KNOWN);
    expect(names(player.sent)).not.toContain(HIDDEN);
    expect(names(player.sent)).not.toContain('"rolls"');
    expect(Object.keys(fold(events).minefields ?? {})).toEqual([KNOWN]);
    // The host's own log is untouched.
    expect(
      session.getSession().currentState.minefields?.[HIDDEN],
    ).toBeDefined();
  });

  it('a peer reconnect answer does not name the hidden field', async () => {
    const { host } = await minedHost();
    const answer = await reconnect(host);
    expect(answer).toContain(KNOWN);
    expect(answer).not.toContain(HIDDEN);
  });

  it('a campaign battle view does not name it, and keeps the known one', () => {
    const opened = createGameSession(
      {
        mapRadius: 6,
        turnLimit: 5,
        victoryConditions: ['elimination'],
        optionalRules: [],
      },
      [],
      {
        minefields: {
          [HIDDEN]: { ...FIELD, hidden: true },
          [KNOWN]: FIELD,
        },
      },
    );
    const viewAfter = (...finders: readonly GameSide[]) => {
      const session = finders.reduce(
        (log, detectingSide) =>
          appendEvent(
            log,
            createMinefieldChangedEvent(
              log.id,
              log.events.length,
              1,
              GamePhase.Movement,
              {
                operation: 'detect',
                hex: { q: 3, r: -2 },
                minefield: { ...FIELD, hidden: true },
                detectingSide,
                reason: 'detection',
              },
            ),
          ),
        opened,
      );
      return JSON.stringify(
        soloPlayerView({
          session,
          deployment: { playerAdapted: [] },
        } as unknown as ICampaignBattle),
      );
    };
    for (const view of [viewAfter(), viewAfter(GameSide.Opponent)]) {
      expect(view).toContain(KNOWN);
      expect(view).not.toMatch(/detect|3,-2/);
    }
    expect(viewAfter(GameSide.Player)).toContain(HIDDEN);
  });

  it('tells of a find, and of a shell clearing it, only the side that made it', async () => {
    const { host, store, session } = await minedHost();
    const sockets = { 'player-one': socket(), 'player-two': socket() };
    const joinAs = (to: IMatchSocket, id: string) => {
      host.attachSocket(to, id);
      return host.handleSessionJoin(
        to,
        id,
        undefined,
        MATCH_ID,
        0,
        REPLAY_FIDELITY_READER_MAX_VERSION,
      );
    };
    for (const [id, to] of Object.entries(sockets)) await joinAs(to, id);
    const before = sockets['player-one'].sent.length;
    const happens = async (payload: IMinefieldChangedPayload) => {
      const event = createMinefieldChangedEvent(
        MATCH_ID,
        session.getSession().events.length,
        1,
        GamePhase.Movement,
        payload,
      );
      session.appendEvent(event);
      await store.appendEvent(MATCH_ID, event);
      await host['broadcastEvent']({
        kind: 'Event',
        matchId: MATCH_ID,
        ts: event.timestamp,
        event,
      });
    };
    await happens({
      operation: 'detect',
      hex: { q: 3, r: -2 },
      minefield: { ...FIELD, hidden: true },
      detectingSide: GameSide.Opponent,
      reason: 'detection',
    });

    expect(sockets['player-one'].sent).toHaveLength(before);
    const known = (from: readonly string[]) =>
      fold(received(from)).minefields?.[HIDDEN]?.detectedBySides;
    expect(known(sockets['player-two'].sent)).toEqual([GameSide.Opponent]);
    // A page opened again is told the same.
    const again = { 'player-one': socket(), 'player-two': socket() };
    for (const [id, to] of Object.entries(again)) await joinAs(to, id);
    expect(known(again['player-two'].sent)).toEqual([GameSide.Opponent]);
    expect(names(again['player-one'].sent)).not.toMatch(/detect|3,-2/);
    // Both peers of the other channel hear each answer.
    expect(await reconnect(host)).not.toMatch(/detect|3,-2/);

    await happens({
      operation: 'remove',
      hex: { q: 3, r: -2 },
      minefield: session.getSession().currentState.minefields![HIDDEN],
      reason: 'clearing',
      sourceUnitId: 'unit-one',
    });
    expect(sockets['player-one'].sent).toHaveLength(before);
    expect(
      Object.keys(fold(received(sockets['player-two'].sent)).minefields ?? {}),
    ).toEqual([KNOWN]);
    const later = socket();
    await joinAs(later, 'player-one');
    expect(names(later.sent)).not.toContain('clearing');
    expect(await reconnect(host)).not.toContain('clearing');
  });

  it('tells a player with two sides what either of them finds', async () => {
    const { host, store, session } = await minedHost('player-one');
    const find = createMinefieldChangedEvent(
      MATCH_ID,
      session.getSession().events.length,
      1,
      GamePhase.Movement,
      {
        operation: 'detect',
        hex: { q: 3, r: -2 },
        minefield: { ...FIELD, hidden: true },
        detectingSide: GameSide.Opponent,
        reason: 'detection',
      },
    );
    session.appendEvent(find);
    await store.appendEvent(MATCH_ID, find);
    const player = socket();
    host.attachSocket(player, 'player-one');
    await host.handleSessionJoin(
      player,
      'player-one',
      undefined,
      MATCH_ID,
      0,
      REPLAY_FIDELITY_READER_MAX_VERSION,
    );
    expect(
      fold(received(player.sent)).minefields?.[HIDDEN]?.detectedBySides,
    ).toEqual([GameSide.Opponent]);
  });

  it('shows a field the client never heard of once it goes off', async () => {
    const { host, store, session } = await minedHost();
    const player = socket();
    host.attachSocket(player, 'player-two');
    await host.handleSessionJoin(
      player,
      'player-two',
      undefined,
      MATCH_ID,
      0,
      REPLAY_FIDELITY_READER_MAX_VERSION,
    );
    const next = session.getSession().events.length;
    const wentOff = createMinefieldChangedEvent(
      MATCH_ID,
      next,
      1,
      GamePhase.Movement,
      {
        operation: 'detonate',
        hex: { q: 3, r: -2 },
        minefield: { ...FIELD, hidden: false, revealed: true, detonated: true },
        reason: 'movement_detonation',
        sourceUnitId: 'unit-one',
      },
    );
    const stamped = {
      ...wentOff,
      payload: { ...wentOff.payload, rolls: [4, 5] },
    } as IGameEvent;
    session.appendEvent(stamped);
    await store.appendEvent(MATCH_ID, stamped);
    await host['broadcastEvent']({
      kind: 'Event',
      matchId: MATCH_ID,
      ts: stamped.timestamp,
      event: stamped,
    });

    expect(names(player.sent)).not.toContain('"rolls"');
    expect(fold(received(player.sent)).minefields?.[HIDDEN]).toEqual(
      session.getSession().currentState.minefields?.[HIDDEN],
    );
  });
});
