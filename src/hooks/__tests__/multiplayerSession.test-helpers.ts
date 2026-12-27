/**
 * In-memory socket and hook mount shared by the multiplayer session suites.
 */

import { renderHook } from '@testing-library/react';

import type { IClientWebSocket } from '@/lib/multiplayer/client';
import type { IServerMessage } from '@/types/multiplayer/Protocol';

import { useMultiplayerSession } from '@/hooks/useMultiplayerSession';

export class MockSocket implements IClientWebSocket {
  sent: string[] = [];
  readyState = 1;
  onopen: ((ev: unknown) => void) | null = null;
  onmessage: ((ev: { data: unknown }) => void) | null = null;
  onerror: ((ev: unknown) => void) | null = null;
  onclose: ((ev: unknown) => void) | null = null;

  send(data: string): void {
    this.sent.push(data);
  }

  close(): void {
    this.readyState = 3;
  }

  emit(message: IServerMessage): void {
    this.onmessage?.({ data: JSON.stringify(message) });
  }
}

export const auth = { playerId: 'pid_host', token: 'token' };

/** Mounts the hook on `match-1`; every socket it opens is added to `sockets`. */
export function mountSession(sockets: MockSocket[]) {
  return renderHook(() =>
    useMultiplayerSession('ws://example.test/socket', 'match-1', auth, {
      reconnect: false,
      socketFactory: () => {
        const socket = new MockSocket();
        sockets.push(socket);
        return socket;
      },
    }),
  );
}
