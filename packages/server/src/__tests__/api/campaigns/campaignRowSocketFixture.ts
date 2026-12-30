/** The socket the co-op campaign suites bind and join rows through. */

import { EventEmitter } from 'node:events';
import { setImmediate as nextTurn } from 'node:timers/promises';

import type { IMatchSocket } from '@/lib/multiplayer/server/ServerMatchSocketTypes';
import type { IServerMessage } from '@/types/multiplayer/Protocol';

import { bindCampaignSyncConnection } from '@/lib/multiplayer/server/bindCampaignSyncConnection';
import { nowIso } from '@/types/multiplayer/Protocol';

/** A socket the binder writes JSON frames to; `sent` holds them parsed. */
export class RowSocket extends EventEmitter implements IMatchSocket {
  readonly sent: IServerMessage[] = [];
  readyState = 1;

  send(data: string): void {
    this.sent.push(JSON.parse(data) as IServerMessage);
  }

  close(): void {
    if (this.readyState === 3) return;
    this.readyState = 3;
    this.emit('close');
  }

  inbound(message: Record<string, unknown>): void {
    this.emit('message', JSON.stringify(message));
  }
}

/** Give pending socket work one turn, then poll for up to five seconds. */
export async function until(ready: () => boolean): Promise<void> {
  if (ready()) return;
  const deadline = Date.now() + 5000;
  await nextTurn();
  while (!ready() && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

/**
 * The server's own answer to `intentId`, an IntentAck or an Error, among the
 * frames `socket` got from index `from` on. Throws when none came in time.
 */
export async function answerTo(
  socket: RowSocket,
  from: number,
  intentId: string,
): Promise<IServerMessage> {
  const answer = (): IServerMessage | undefined =>
    socket.sent
      .slice(from)
      .find(
        (f) =>
          (f.kind === 'IntentAck' || f.kind === 'Error') &&
          f.intentId === intentId,
      );
  await until(() => answer() !== undefined);
  const frame = answer();
  if (!frame) throw new Error(`the server never answered ${intentId}`);
  return frame;
}

/** Binds a socket for `playerId` and sends its CampaignJoin. */
export async function joined(
  matchId: string,
  playerId: string,
  role: 'host' | 'guest',
): Promise<RowSocket> {
  const socket = new RowSocket();
  await bindCampaignSyncConnection({
    socket,
    matchId,
    verifiedPlayerId: playerId,
    logger: { error: jest.fn(), log: jest.fn(), warn: jest.fn() },
    grantChannel: null,
  });
  socket.inbound({
    kind: 'CampaignJoin',
    matchId,
    ts: nowIso(),
    playerId,
    role,
    ...(role === 'guest' ? { roomCode: 'ABC234' } : {}),
  });
  await until(() => socket.sent.some((f) => f.kind === 'CampaignSnapshot'));
  return socket;
}
