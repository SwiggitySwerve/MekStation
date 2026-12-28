/** The socket the co-op surface suites hand to a real campaign transport. */
import type { ICampaignSyncWebSocket } from '@/lib/campaign/coop/campaignSyncTransport';

import { HEARTBEAT_INTERVAL_MS } from '@/types/multiplayer/Protocol';

export interface IMockCampaignSocket extends ICampaignSyncWebSocket {
  /** Every frame the client sent, as written. */
  readonly sent: string[];
  inject(message: unknown): void;
}

/**
 * An open socket that records what is sent. With `beatMatchId` it beats like
 * the server, which beats every socket, so a quiet channel is never a silent
 * one.
 */
export function mockCampaignSocket(beatMatchId?: string): IMockCampaignSocket {
  let beat: ReturnType<typeof setInterval> | undefined;
  const socket: IMockCampaignSocket = {
    readyState: 1,
    onopen: null,
    onmessage: null,
    onerror: null,
    onclose: null,
    sent: [],
    send(data: string) {
      socket.sent.push(data);
    },
    close() {
      clearInterval(beat);
      socket.readyState = 3;
      socket.onclose?.({});
    },
    inject(message: unknown) {
      socket.onmessage?.({ data: JSON.stringify(message) });
    },
  };
  if (beatMatchId !== undefined) {
    beat = setInterval(
      () =>
        socket.inject({
          kind: 'Heartbeat',
          matchId: beatMatchId,
          ts: '3025-01-01T00:00:00.000Z',
        }),
      HEARTBEAT_INTERVAL_MS,
    );
  }
  return socket;
}
