/** A rejoin that quotes its last sequence gets the events after it, not a new baseline. */

import { EventEmitter } from 'node:events';

import type { IServerMessage } from '@/types/multiplayer/Protocol';

import { createEmptyCampaignState } from '@/types/campaign/CampaignSync';
import { nowIso } from '@/types/multiplayer/Protocol';

import type { ICampaignSessionMembershipPort } from '../bindCampaignSyncConnection';

import { bindCampaignSyncConnection } from '../bindCampaignSyncConnection';
import { CampaignHostRegistry } from '../CampaignHostRegistry';

class Socket extends EventEmitter {
  readonly sent: IServerMessage[] = [];
  readyState = 1;
  send(data: string): void {
    this.sent.push(JSON.parse(data) as IServerMessage);
  }
  close(): void {
    this.readyState = 3;
    this.emit('close');
  }
}

const membership: ICampaignSessionMembershipPort = {
  isActive: () => true,
  isRevoked: () => false,
  bind: () => ({ kind: 'already-bound' }),
  revoke: () => false,
};

const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

describe('campaign rejoin from a sequence', () => {
  const registry = new CampaignHostRegistry();
  const sockets: Socket[] = [];

  async function join(playerId: string, lastSeq?: number): Promise<Socket> {
    const socket = new Socket();
    sockets.push(socket);
    await bindCampaignSyncConnection({
      socket,
      matchId: 'm1',
      verifiedPlayerId: playerId,
      registry,
      membership,
      grantChannel: null,
      replicaStore: null,
    });
    socket.emit(
      'message',
      JSON.stringify({
        kind: 'CampaignJoin',
        matchId: 'm1',
        ts: nowIso(),
        playerId,
        role: playerId === 'pid_host' ? 'host' : 'guest',
        roomCode: 'ABC234',
        ...(lastSeq === undefined ? {} : { lastSeq }),
      }),
    );
    await settle();
    return socket;
  }

  const events = (socket: Socket) =>
    socket.sent.flatMap((message) =>
      message.kind === 'CampaignSnapshot' || message.kind === 'CampaignEvent'
        ? [
            `${message.kind}:${(message.event as { sequence: number }).sequence}`,
          ]
        : [],
    );

  beforeAll(async () => {
    const entry = await registry.register('m1', {
      campaignId: 'c1',
      hostPlayerId: 'pid_host',
      roomCode: 'ABC234',
      state: { ...createEmptyCampaignState('c1'), balance: 100 },
    });
    for (const [index, amount] of [1, 2].entries()) {
      await entry.host.applyHostIntent({
        kind: 'SpendFunds',
        intentId: `spend-${index}`,
        campaignId: 'c1',
        payload: { amount, reason: 'Ammo' },
      });
    }
  });
  afterAll(() => {
    sockets.forEach((socket) => socket.close());
    registry._reset();
  });

  // The log is the opening snapshot (0) and two spends (1, 2).
  it.each(['pid_host', 'pid_guest'])(
    'sends %s only the events after the sequence it quotes',
    async (playerId) => {
      expect(events(await join(playerId, 1))).toEqual(['CampaignEvent:2']);
    },
  );

  it('serves a returning member while the host is still away', async () => {
    sockets.splice(0).forEach((socket) => socket.close());
    expect(registry.get('m1')?.syncSession.isPaused()).toBe(true);
    expect(events(await join('pid_guest', 1))).toEqual(['CampaignEvent:2']);
  });

  it('sends a baseline when nothing is quoted, or more than the log holds', async () => {
    expect(events(await join('pid_host'))).toEqual(['CampaignSnapshot:-1']);
    expect(events(await join('pid_guest', 40))).toEqual([
      'CampaignSnapshot:-1',
    ]);
  });
});
