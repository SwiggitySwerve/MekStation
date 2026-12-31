/** A recorded battle with hidden information, served by a real match host. */
import type {
  IMatchMeta,
  IMatchStore,
  ISideAssignment,
  MatchStatus,
} from '@/lib/multiplayer/server/IMatchStore';
import type { IGameEvent } from '@/types/gameplay';
import type { IFogFramePayload } from '@/types/gameplay/FogView';
import type { TeamLayout } from '@/types/multiplayer/Lobby';
import type { IIntent, IServerMessage } from '@/types/multiplayer/Protocol';

import { InteractiveSession } from '@/engine/InteractiveSession';
import {
  hostedFogBattle,
  severalSidedBattle,
} from '@/lib/battle-session/fogView/__tests__/fogBattle.test-helpers';
import { addSpectatorSeat } from '@/lib/multiplayer/server/lobby/spectatorSeats';
import { GameSide } from '@/types/gameplay';
import { REPLAY_FIDELITY_READER_MAX_VERSION } from '@/types/gameplay/ReplayFidelityVersion';
import { defaultSeats } from '@/types/multiplayer/Lobby';
import { hydrateGameSessionFromEvents } from '@/utils/gameplay/gameSessionCore';

import { InMemoryMatchStore } from '../InMemoryMatchStore';
import { ServerMatchHost, type IMatchSocket } from '../ServerMatchHost';

export const MATCH = 'fog-match';
export const BLUE = 'blue-player';
export const RED = 'red-player';
export const GREEN = 'green-player';
export const EYES = 'watching-player';
export const NOW = '2026-12-24T00:00:00.000Z';

export interface IRecordedSocket extends IMatchSocket {
  readonly sent: string[];
}

export function socket(onSend?: IMatchSocket['send']): IRecordedSocket {
  const sent: string[] = [];
  return {
    sent,
    readyState: 1,
    send: (...message: Parameters<IMatchSocket['send']>) => {
      sent.push(message[0]);
      onSend?.(...message);
    },
    close: () => undefined,
  } as unknown as IRecordedSocket;
}

export interface IDelivered {
  readonly deliverySequence: number;
  readonly event: IGameEvent;
}

/** Every event a socket got, live or replayed, with its delivery number. */
export function delivered({ sent }: IRecordedSocket): readonly IDelivered[] {
  return sent.flatMap((text) => {
    const message = JSON.parse(text) as IServerMessage;
    if (message.kind === 'Event')
      return [
        {
          deliverySequence: message.deliverySequence ?? -1,
          event: message.event as IGameEvent,
        },
      ];
    if (message.kind !== 'ReplayChunk') return [];
    return message.events.map((event, index) => ({
      deliverySequence: message.deliverySequences?.[index] ?? -1,
      event: event as IGameEvent,
    }));
  });
}

const counted = new WeakMap<
  IRecordedSocket,
  { read: number; events: number }
>();

/**
 * How many events `delivered` would list for this socket, reading each message
 * once: a device confirms after every event, and reading the whole wire again
 * each time took a fifth of this file.
 */
export function heldBy(from: IRecordedSocket): number {
  const tally = counted.get(from) ?? { read: 0, events: 0 };
  counted.set(from, tally);
  for (; tally.read < from.sent.length; tally.read += 1)
    tally.events += delivered({
      sent: [from.sent[tally.read]!],
    } as unknown as IRecordedSocket).length;
  return tally.events;
}

/** Who holds which side of a match, and the lobby seat that goes with it. */
export interface IFogSeating {
  readonly layout: TeamLayout;
  readonly players: readonly (ISideAssignment & { readonly slotId: string })[];
}

export const TWO_SIDES: IFogSeating = {
  layout: '1v1',
  players: [
    { playerId: BLUE, side: 'player', slotId: 'alpha-1' },
    { playerId: RED, side: 'opponent', slotId: 'bravo-1' },
  ],
};

/** A running match with hidden information, hosted by the first player. */
export function fogMeta({ layout, players }: IFogSeating): IMatchMeta {
  return {
    matchId: MATCH,
    hostPlayerId: BLUE,
    playerIds: players.map(({ playerId }) => playerId),
    sideAssignments: players.map(({ playerId, side }) => ({ playerId, side })),
    status: 'active',
    createdAt: NOW,
    updatedAt: NOW,
    config: { mapRadius: 12, turnLimit: 12, fogOfWar: true },
    layout,
    seats: addSpectatorSeat(
      defaultSeats(layout).map((seat) => {
        const playerId = players.find(
          ({ slotId }) => slotId === seat.slotId,
        )?.playerId;
        return playerId
          ? { ...seat, occupant: { playerId, displayName: playerId } }
          : seat;
      }),
      { playerId: EYES, displayName: EYES },
    ),
  };
}

export async function storeWith(
  events: readonly IGameEvent[],
  status: MatchStatus = 'active',
  seating: IFogSeating = TWO_SIDES,
): Promise<InMemoryMatchStore> {
  const store = new InMemoryMatchStore({ quiet: true });
  await store.createMatch({ ...fogMeta(seating), status });
  for (const event of events) await store.appendEvent(MATCH, event);
  return store;
}

const GOLD = 'gold-player';
const SEATS = [
  [BLUE, GameSide.Player, 'alpha-1'],
  [RED, GameSide.Opponent, 'bravo-1'],
  [GREEN, GameSide.Third, 'charlie-1'],
  [GOLD, GameSide.Fourth, 'delta-1'],
] as const;

/** A recorded battle of everyone against everyone, and who plays which side. */
export function battleOf(sides: 3 | 4) {
  const seats = SEATS.slice(0, sides);
  const record = hostedFogBattle(MATCH, severalSidedBattle(sides));
  const seating: IFogSeating = {
    layout: `ffa-${sides}`,
    players: seats.map(([playerId, side, slotId]) => ({
      playerId,
      side,
      slotId,
    })),
  };
  return {
    record,
    seating,
    storeOf: (steps: number) =>
      storeWith(record.slice(0, steps), 'active', seating),
    audiences: [
      ...seats.map(([id, side]) => [id, side] as const),
      [EYES, 'watcher'] as const,
    ],
  };
}

export const MASTER = 'game-master';

/** Hands the match to a host who holds no side and only watches. */
export async function ledByWatcher(store: InMemoryMatchStore): Promise<void> {
  const { seats } = await store.getMatchMeta(MATCH);
  await store.updateMatchMeta(MATCH, {
    hostPlayerId: MASTER,
    seats: addSpectatorSeat(seats!, { playerId: MASTER, displayName: MASTER }),
  });
}

export async function hostOf(store: IMatchStore): Promise<ServerMatchHost> {
  const events = await store.getEvents(MATCH, 0);
  return ServerMatchHost.recover(
    MATCH,
    store,
    InteractiveSession.fromSession(
      hydrateGameSessionFromEvents(MATCH, events),
      () => 1,
    ),
  );
}

export async function join(
  host: ServerMatchHost,
  playerId: string,
  onSend?: IMatchSocket['send'],
): Promise<IRecordedSocket> {
  const joining = socket(onSend);
  host.attachSocket(joining, playerId);
  await host.handleSessionJoin(
    joining,
    playerId,
    undefined,
    MATCH,
    undefined,
    REPLAY_FIDELITY_READER_MAX_VERSION,
  );
  return joining;
}

/** Gives an order the way a connected page does, and returns the answer. */
export const orderFrom = (
  host: ServerMatchHost,
  playerId: string,
  intentId: string,
  intent: IIntent['intent'],
) =>
  host.handleIntent(
    { kind: 'Intent', matchId: MATCH, ts: NOW, playerId, intentId, intent },
    playerId,
    playerId,
  );

/** What `players` are sent when `playerId` gives an order. */
export async function ordered(
  store: InMemoryMatchStore,
  players: readonly string[],
  intent: IIntent['intent'],
  playerId = MASTER,
) {
  const host = await hostOf(store);
  const sockets = new Map<string, IRecordedSocket>();
  for (const id of players) {
    const joined = await join(host, id);
    sockets.set(id, joined);
    // A device confirms what it got, or the host stops sending.
    await host.handleDeliveryAck(id, heldBy(joined) - 1);
  }
  const before = new Map(
    [...sockets].map(([id, { sent }]) => [id, sent.length]),
  );
  const answer = await orderFrom(host, playerId, 'the-order', intent);
  /** The messages this player got because of the order. */
  const news = (id: string): IRecordedSocket => ({
    ...sockets.get(id)!,
    sent: sockets.get(id)!.sent.slice(before.get(id)),
  });
  return { host, answer, news };
}

/** Records `event` and publishes it as the running match does. */
export async function publish(
  host: ServerMatchHost,
  store: InMemoryMatchStore,
  event: IGameEvent,
): Promise<void> {
  await store.appendEvent(MATCH, event);
  await (
    host as unknown as {
      broadcastEvent(message: IServerMessage): Promise<void>;
    }
  ).broadcastEvent({ kind: 'Event', matchId: MATCH, ts: NOW, event });
}

export const frameOf = ({ event }: IDelivered): IFogFramePayload =>
  event.payload as unknown as IFogFramePayload;
