/**
 * How a host answers a P2P reconnect request: refuse it, or stream the
 * events the peer lacks. Pure of any transport or storage; the channel and
 * the event source are passed in.
 */

import type { IGameEvent } from '@/types/gameplay/GameSessionInterfaces';

import { REPLAY_CHUNK_SIZE } from '@/types/multiplayer/Protocol';

import type {
  IPeerRejectedEnvelope,
  IReconnectRejectEnvelope,
  IReconnectRequestEnvelope,
  IReplayStreamEnvelope,
} from './gameSessionEnvelope';

export function createReplayStreamEnvelopes(
  matchId: string,
  events: readonly IGameEvent[],
  chunkSize: number = REPLAY_CHUNK_SIZE,
): IReplayStreamEnvelope[] {
  if (!Number.isInteger(chunkSize) || chunkSize < 1) {
    throw new Error('Replay chunk size must be a positive integer');
  }

  if (events.length === 0) {
    return [
      {
        kind: 'replay-stream',
        matchId,
        events: [],
        done: true,
      },
    ];
  }

  const envelopes: IReplayStreamEnvelope[] = [];
  for (let index = 0; index < events.length; index += chunkSize) {
    const chunk = events.slice(index, index + chunkSize);
    envelopes.push({
      kind: 'replay-stream',
      matchId,
      events: chunk,
      done: index + chunkSize >= events.length,
    });
  }
  return envelopes;
}

export interface IReconnectPeerMetadata {
  readonly hostPeerId?: string | null;
  readonly guestPeerId?: string | null;
}

export type ReconnectRequestCallback = (
  envelope: IReconnectRequestEnvelope,
) => void;

/** What answering reconnect requests needs of a P2P game-session channel. */
export interface IReconnectChannel {
  readonly broadcastRejection: (
    rejection: Omit<IPeerRejectedEnvelope, 'kind'>,
  ) => void;
  readonly onReconnectRequest: (
    callback: ReconnectRequestCallback,
  ) => () => void;
  readonly broadcastReplayStream: (
    stream: Omit<IReplayStreamEnvelope, 'kind'>,
  ) => void;
  readonly broadcastReconnectReject: (
    rejection: Omit<IReconnectRejectEnvelope, 'kind'>,
  ) => void;
}

export type ReconnectResponseChannel = Omit<
  IReconnectChannel,
  'onReconnectRequest'
>;

export type ReconnectResponseResult =
  | 'wrong-match'
  | 'rejected'
  | 'ignored-host'
  | 'streamed';

export async function answerReconnectRequest(
  request: IReconnectRequestEnvelope,
  options: {
    readonly matchId: string;
    readonly metadata: IReconnectPeerMetadata | null | undefined;
    readonly channel: ReconnectResponseChannel;
    readonly getEventsFromSeq: (
      seq: number,
    ) => readonly IGameEvent[] | Promise<readonly IGameEvent[]>;
  },
): Promise<ReconnectResponseResult> {
  if (request.matchId !== options.matchId) {
    options.channel.broadcastRejection({ reason: 'wrong-match' });
    return 'wrong-match';
  }

  const hostPeerId = options.metadata?.hostPeerId ?? null;
  const guestPeerId = options.metadata?.guestPeerId ?? null;
  const peerId = request.authorPeerId;

  if (peerId !== hostPeerId && peerId !== guestPeerId) {
    options.channel.broadcastReconnectReject({
      matchId: options.matchId,
      reason: 'Match in progress',
    });
    return 'rejected';
  }

  if (peerId !== guestPeerId) {
    return 'ignored-host';
  }

  const events = await options.getEventsFromSeq(request.lastLocalSeq + 1);
  for (const stream of createReplayStreamEnvelopes(options.matchId, events)) {
    options.channel.broadcastReplayStream(stream);
  }
  return 'streamed';
}
