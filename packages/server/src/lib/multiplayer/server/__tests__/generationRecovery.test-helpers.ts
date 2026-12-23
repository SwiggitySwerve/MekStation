/**
 * Observer sockets and a switchable host for the generation-recovery
 * suite. Not a test file.
 *
 * `createSwitchableHost` hands the warm-reconnect wire a stand-in whose
 * every member resolves on the host current at call time, so a restart
 * can swap in the recovered host while the same client stays warm.
 * `joinObserver` admits and joins a bare socket (another tab, or the
 * GM's view) and records every frame the server writes to it, parsed
 * with the protocol schema.
 * @spec openspec/specs/multiplayer-server/spec.md
 */

import { REPLAY_FIDELITY_READER_MAX_VERSION } from '@/types/gameplay/ReplayFidelityVersion';
import {
  ServerMessageSchema,
  type IServerMessage,
} from '@/types/multiplayer/Protocol';

import type { ServerMatchHost } from '../ServerMatchHost';
import type { IMatchSocket } from '../ServerMatchSocketTypes';

import { intentStampOf } from './warmReconnectMatch.test-helpers';

const SOCKET_OPEN = 1;
const SOCKET_CLOSED = 3;

export interface ISwitchableHost {
  /** Forwards every member to the host current at access time. */
  readonly host: ServerMatchHost;
  readonly current: () => ServerMatchHost;
  readonly use: (next: ServerMatchHost) => void;
}

export function createSwitchableHost(
  initial: ServerMatchHost,
): ISwitchableHost {
  let current = initial;
  const host = new Proxy({} as ServerMatchHost, {
    get(_target, key) {
      const value: unknown = Reflect.get(current, key);
      return typeof value === 'function' ? value.bind(current) : value;
    },
  });
  return {
    host,
    current: () => current,
    use: (next) => {
      current = next;
    },
  };
}

/** One replay stream: its ReplayStart and the events of its chunks. */
export interface IReplaySeen {
  readonly streamGeneration: string | undefined;
  readonly replacesStream: boolean;
  readonly events: readonly unknown[];
}

/** Every replay stream in these frames, oldest first. */
export function replaysIn(frames: readonly IServerMessage[]): IReplaySeen[] {
  const replays: {
    streamGeneration: string | undefined;
    replacesStream: boolean;
    events: unknown[];
  }[] = [];
  for (const frame of frames) {
    if (frame.kind === 'ReplayStart')
      replays.push({
        streamGeneration: frame.streamGeneration,
        replacesStream: frame.replacesStream === true,
        events: [],
      });
    if (frame.kind === 'ReplayChunk')
      replays.at(-1)?.events.push(...frame.events);
  }
  return replays;
}

export interface IObserver {
  readonly playerId: string;
  readonly socket: IMatchSocket;
  readonly frames: readonly IServerMessage[];
  readonly replays: () => IReplaySeen[];
  readonly latestReplay: () => IReplaySeen;
  readonly detach: (host: ServerMatchHost) => void;
}

/** Admit and join a bare socket for `playerId` with no cursor held. */
export async function joinObserver(
  host: ServerMatchHost,
  matchId: string,
  playerId: string,
  connectionKey: string,
): Promise<IObserver> {
  const frames: IServerMessage[] = [];
  let readyState = SOCKET_OPEN;
  const socket: IMatchSocket = {
    get readyState() {
      return readyState;
    },
    send(data: string) {
      frames.push(ServerMessageSchema.parse(JSON.parse(data)));
    },
    close() {
      readyState = SOCKET_CLOSED;
    },
  };
  expect(
    await host.admitSocket(socket, playerId, connectionKey, true),
  ).not.toBeNull();
  await host.handleSessionJoin(
    socket,
    playerId,
    undefined,
    matchId,
    undefined,
    REPLAY_FIDELITY_READER_MAX_VERSION,
  );
  const replays = (): IReplaySeen[] => replaysIn(frames);
  return {
    playerId,
    socket,
    frames,
    replays,
    latestReplay: () => {
      const latest = replays().at(-1);
      if (!latest) throw new Error(`${connectionKey} received no replay`);
      return latest;
    },
    detach: (current) => {
      current.detachSocket(socket);
      readyState = SOCKET_CLOSED;
    },
  };
}

/** Type and command stamp of each event, for whole-history comparison. */
export function historyOf(
  events: readonly unknown[],
): { readonly type: unknown; readonly stamp: unknown }[] {
  return events.map((event) => ({
    type:
      event && typeof event === 'object' && 'type' in event
        ? event.type
        : undefined,
    stamp: intentStampOf(event),
  }));
}
