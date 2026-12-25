/**
 * `GET /api/multiplayer/matches/:id/participants` and the host's
 * `RemoveParticipant`: who the host of a co-op session sees, and what
 * removing one of them does.
 */
import type { NextApiRequest, NextApiResponse } from 'next';

import { createMocks } from 'node-mocks-http';
import { EventEmitter } from 'node:events';

import type { IServerMessage } from '@/types/multiplayer/Protocol';

import { _resetRateLimitBucketsForTests } from '@/lib/api/security';
import { bindCampaignSyncConnection } from '@/lib/multiplayer/server/bindCampaignSyncConnection';
import { getCampaignHostRegistry } from '@/lib/multiplayer/server/CampaignHostRegistry';
import { createCampaignSessionMembershipPort } from '@/lib/multiplayer/server/campaignSessionMembershipPort';
import { _resetDefaultPlayerStore } from '@/lib/multiplayer/server/InMemoryPlayerStore';
import {
  bootstrapMultiplayerServer,
  getMatchHostRegistry,
} from '@/lib/multiplayer/server/MatchHostRegistry';
import tokenHandler from '@/pages/api/multiplayer/auth/token';
import handler from '@/pages/api/multiplayer/matches/[id]/participants';
import { bindCampaignSessionParticipant } from '@/services/campaignPersistence/CampaignSessionParticipantStore';
import { IdentityRepository } from '@/services/vault/IdentityRepository';
import { createIdentity } from '@/services/vault/IdentityService';
import { LocalSeatCredentialRepository } from '@/services/vault/LocalSeatCredentialRepository';
import { nowIso } from '@/types/multiplayer/Protocol';

import {
  MissionReplySchema,
  openRouteFixture,
  post,
} from '../../lib/multiplayer/server/__tests__/coopMissionCreate.harness';

class Wire extends EventEmitter {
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
  reasons(): string[] {
    return this.sent.flatMap((message) =>
      message.kind === 'Error' || message.kind === 'Close'
        ? [String(message.reason)]
        : [],
    );
  }
}

let fixture: Awaited<ReturnType<typeof openRouteFixture>>;

beforeEach(async () => {
  fixture = await openRouteFixture();
});
afterEach(async () => {
  await fixture.close();
});

async function list(
  sessionId: string,
  identity?: { readonly wireToken: string },
): Promise<{ readonly status: number; readonly body: unknown }> {
  _resetRateLimitBucketsForTests();
  const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
    method: 'GET',
    query: { id: sessionId },
    headers: identity ? { authorization: `Bearer ${identity.wireToken}` } : {},
  });
  await handler(req, res);
  return { status: res.statusCode, body: res._getJSONData() };
}

async function until(done: () => boolean): Promise<void> {
  for (let turn = 0; turn < 200 && !done(); turn += 1) {
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  expect(done()).toBe(true);
}

/** Connect a campaign socket and wait for the server's first answer. */
async function joinCampaign(
  sessionId: string,
  playerId: string,
  role: 'host' | 'guest',
  roomCode: string,
): Promise<Wire> {
  const socket = new Wire();
  await bindCampaignSyncConnection({
    socket,
    registry: getCampaignHostRegistry(),
    matchId: sessionId,
    verifiedPlayerId: playerId,
    membership: createCampaignSessionMembershipPort(),
    logger: { error: jest.fn(), warn: jest.fn(), log: jest.fn() },
  });
  socket.emit(
    'message',
    JSON.stringify({
      kind: 'CampaignJoin',
      matchId: sessionId,
      ts: nowIso(),
      playerId,
      role,
      roomCode,
    }),
  );
  await until(() => socket.sent.length > 0);
  return socket;
}

/** Name the guest's identity the way a provisioned local seat does. */
function nameSeat(wireToken: string, label: string): void {
  const { publicKey } = JSON.parse(
    Buffer.from(wireToken, 'base64').toString('utf8'),
  ) as { publicKey: string };
  new LocalSeatCredentialRepository().provision({
    operationId: 'participants-test',
    fingerprint: 'a'.repeat(64),
    seatId: 'local-seat-1',
    expectedGeneration: 0,
    nowIso: nowIso(),
    label,
    publicKey,
    encryptedPrivateKey: {
      ciphertext: 'x',
      iv: 'x',
      salt: 'x',
      algorithm: 'AES-GCM-256',
    },
  });
}

it('lists the session members with their seat names, for the host only', async () => {
  const { entry, host, guest } = fixture;
  nameSeat(guest.wireToken, 'Sam');

  expect(await list(entry.matchId, host)).toEqual({
    status: 200,
    body: {
      campaignId: entry.campaignId,
      participants: [
        {
          participantId: host.playerId,
          isGameMaster: true,
          displayName: null,
          connected: false,
        },
        {
          participantId: guest.playerId,
          isGameMaster: false,
          displayName: 'Sam',
          connected: false,
        },
      ],
    },
  });
  expect((await list(entry.matchId, guest)).status).toBe(404);
  expect((await list(entry.matchId)).status).toBe(401);
  expect((await list('no-such-session', host)).status).toBe(404);
});

it('names a member after the identity they signed in with, also after a restart', async () => {
  const { entry, host, guest } = fixture;
  const identities = new IdentityRepository();
  const identity = await createIdentity('Alex', 'a-long-password');
  await identities.save(identity);
  await identities.setActive(identity.id);
  const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
    method: 'POST',
    headers: { host: '127.0.0.1:3639' },
  });
  req.body = { password: 'a-long-password' };
  await tokenHandler(req, res);
  expect(res.statusCode).toBe(200);
  const { playerId } = res._getJSONData() as { playerId: string };
  bindCampaignSessionParticipant({
    campaignId: entry.campaignId,
    sessionId: entry.matchId,
    participantId: playerId,
    seat: 'player',
    boundAt: nowIso(),
  });

  const names = async () => {
    const { body } = await list(entry.matchId, host);
    return Object.fromEntries(
      (
        body as {
          participants: { participantId: string; displayName: string | null }[];
        }
      ).participants.map((member) => [
        member.participantId,
        member.displayName,
      ]),
    );
  };
  const expected = {
    [host.playerId]: null,
    [guest.playerId]: null,
    [playerId]: 'Alex',
  };
  expect(await names()).toEqual(expected);

  _resetDefaultPlayerStore();
  expect((await names())[playerId]).toBeNull();
  await bootstrapMultiplayerServer();
  expect(await names()).toEqual(expected);
});

it('removes a player from the session and its battle, until the session is hosted anew', async () => {
  const { entry, host, guest, store } = fixture;
  const roomCode = entry.roomCode ?? '';
  const player = await joinCampaign(
    entry.matchId,
    guest.playerId,
    'guest',
    roomCode,
  );
  const connected = async () =>
    (await list(entry.matchId, host)).body as {
      participants: { participantId: string; connected: boolean }[];
    };
  expect((await connected()).participants[1]).toMatchObject({
    participantId: guest.playerId,
    connected: true,
  });

  const mission = await post(fixture.request, host);
  expect(mission.status).toBe(201);
  const { matchId } = MissionReplySchema.parse(mission.body);
  const battle = getMatchHostRegistry().get(matchId)!;
  const inBattle = new Wire();
  expect(await battle.admitSocket(inBattle, guest.playerId)).not.toBeNull();

  const gm = await joinCampaign(entry.matchId, host.playerId, 'host', roomCode);
  gm.emit(
    'message',
    JSON.stringify({
      kind: 'CampaignHostIntent',
      matchId: entry.matchId,
      ts: nowIso(),
      playerId: host.playerId,
      intent: {
        kind: 'RemoveParticipant',
        campaignId: entry.campaignId,
        intentId: 'remove-guest',
        payload: { participantId: guest.playerId },
      },
    }),
  );
  await until(() => gm.sent.some((message) => message.kind === 'IntentAck'));

  expect((await connected()).participants).toEqual([
    expect.objectContaining({ participantId: host.playerId }),
  ]);
  await until(() => inBattle.readyState === 3);
  expect(inBattle.reasons()).toContain('membership revoked');
  expect(await battle.admitSocket(new Wire(), guest.playerId)).toBeNull();
  // The same invitation does not let them back in.
  const retry = await joinCampaign(
    entry.matchId,
    guest.playerId,
    'guest',
    roomCode,
  );
  expect(retry.reasons()).toContain('membership-revoked');

  // Ending the session and hosting it again does.
  await getMatchHostRegistry().closeMatch(matchId);
  await store.updateMatchMeta(matchId, { status: 'completed' });
  player.close();
  gm.close();
  expect(await getCampaignHostRegistry().endSession(entry.matchId)).not.toBe(
    'battle-in-progress',
  );
  const again = await post(fixture.vessel, host);
  expect(again.status).toBe(201);
  const next = getCampaignHostRegistry().get(
    (again.body as { matchId: string }).matchId,
  )!;
  expect(next.matchId).not.toBe(entry.matchId);
  const back = await joinCampaign(
    next.matchId,
    guest.playerId,
    'guest',
    next.roomCode ?? '',
  );
  expect(back.reasons()).toEqual([]);
  // The old removal is still in the campaign's record, which every later
  // join reads.
  await joinCampaign(next.matchId, host.playerId, 'host', next.roomCode ?? '');
  expect((await list(next.matchId, host)).body).toMatchObject({
    participants: expect.arrayContaining([
      expect.objectContaining({ participantId: guest.playerId }),
    ]),
  });
});
