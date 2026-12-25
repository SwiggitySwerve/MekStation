/**
 * `GET /api/multiplayer/matches/:id/participants` and the host's
 * `RemoveParticipant`: whom the members of a co-op session see, and what
 * removing one of them does. Withdrawing a member's grant
 * (`DELETE /api/campaigns/:id/grants`) removes them the same way.
 */
import type { NextApiRequest, NextApiResponse } from 'next';

import { createMocks } from 'node-mocks-http';
import { EventEmitter } from 'node:events';

import type { ICampaignGrant } from '@/lib/campaign/grants/ICampaignGrantStore';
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
import grantsHandler from '@/pages/api/campaigns/[id]/grants';
import tokenHandler from '@/pages/api/multiplayer/auth/token';
import handler from '@/pages/api/multiplayer/matches/[id]/participants';
import { bindCampaignSessionParticipant } from '@/services/campaignPersistence/CampaignSessionParticipantStore';
import { getSQLiteService } from '@/services/persistence/SQLiteService';
import { IdentityRepository } from '@/services/vault/IdentityRepository';
import { createIdentity } from '@/services/vault/IdentityService';
import { LocalSeatCredentialRepository } from '@/services/vault/LocalSeatCredentialRepository';
import { nowIso } from '@/types/multiplayer/Protocol';

import { fixtureIdentity } from '../../lib/multiplayer/server/__tests__/coopMissionCreate.fixture';
import {
  MissionReplySchema,
  openRouteFixture,
  post,
} from '../../lib/multiplayer/server/__tests__/coopMissionCreate.harness';

class Wire extends EventEmitter {
  readonly sent: IServerMessage[] = [];
  readyState = 1;
  acknowledge?: (revision: number) => void;
  /** Answers each committed event a moment later, as the campaign page does. */
  send(data: string): void {
    const message = JSON.parse(data) as IServerMessage;
    this.sent.push(message);
    if (message.kind !== 'CampaignEvent') return;
    const { sequence } = message.event as { sequence: number };
    if (sequence >= 0) setTimeout(() => this.acknowledge?.(sequence), 0);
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
  roomCode?: string,
): Promise<Wire> {
  const socket = new Wire();
  socket.acknowledge = (revision) =>
    socket.emit(
      'message',
      JSON.stringify({
        kind: 'CampaignAck',
        matchId: sessionId,
        ts: nowIso(),
        playerId,
        campaignId: fixture.entry.campaignId,
        revision,
      }),
    );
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

/** Call the share endpoint as `identity`. */
async function grants(
  method: 'GET' | 'POST' | 'DELETE',
  identity: { readonly wireToken: string },
  input: { readonly grantId?: string; readonly participantId?: string } = {},
): Promise<{ readonly status: number; readonly body: unknown }> {
  const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
    method,
    query: {
      id: fixture.entry.campaignId,
      ...(input.grantId ? { grantId: input.grantId } : {}),
    },
    headers: { authorization: `Bearer ${identity.wireToken}` },
  });
  req.body = {
    participantId: input.participantId,
    issuerPublicKey: 'dGVzdC1wdWJsaWMta2V5LWJhc2U2NA==',
    scopes: ['campaign'],
    expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
  };
  await grantsHandler(req, res);
  return { status: res.statusCode, body: res._getJSONData() };
}

async function share(participantId: string): Promise<ICampaignGrant> {
  const issued = await grants('POST', fixture.host, { participantId });
  expect(issued.status).toBe(201);
  return issued.body as ICampaignGrant;
}

/** The grants `participantId` holds, newest first. */
async function grantsOf(
  participantId: string,
): Promise<readonly ICampaignGrant[]> {
  const listed = await grants('GET', fixture.host);
  return (listed.body as readonly ICampaignGrant[]).filter(
    (grant) => grant.participantId === participantId,
  );
}

/** How often the campaign's record removes `participantId`. */
async function removals(participantId: string): Promise<number> {
  const events = await fixture.entry.host.getEventLog().getCampaignEvents(0);
  return events.filter(
    (event) =>
      event.type === 'ParticipantRemoved' &&
      event.payload.participantId === participantId,
  ).length;
}

async function advanceDay(intentId: string): Promise<void> {
  const { entry } = fixture;
  expect(
    await entry.host.applyHostIntent({
      kind: 'AdvanceDay',
      campaignId: entry.campaignId,
      intentId,
      payload: {},
    }),
  ).toMatchObject({ ok: true });
}

const daysSeen = (socket: Wire): number =>
  socket.sent.filter(
    (message) =>
      message.kind === 'CampaignEvent' &&
      (message.event as { type: string }).type === 'CampaignDayAdvanced',
  ).length;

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

it('lists the session members with their seat names, for members only', async () => {
  const { entry, host, guest, ally: outsider } = fixture;
  nameSeat(guest.wireToken, 'Sam');

  const answer = await list(entry.matchId, host);
  expect(answer).toEqual({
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
  expect(await list(entry.matchId, guest)).toEqual(answer);
  expect((await list(entry.matchId, outsider)).status).toBe(404);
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

it.each(['Remove Player', 'Revoke'])(
  '%s removes a player from the session and its battle, until the session is hosted anew',
  async (way) => {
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
    expect((await list(entry.matchId, guest)).status).toBe(200);

    const mission = await post(fixture.request, host);
    expect(mission.status).toBe(201);
    const { matchId } = MissionReplySchema.parse(mission.body);
    const battle = getMatchHostRegistry().get(matchId)!;
    const inBattle = new Wire();
    expect(await battle.admitSocket(inBattle, guest.playerId)).not.toBeNull();

    const gm = await joinCampaign(
      entry.matchId,
      host.playerId,
      'host',
      roomCode,
    );
    const picks = () =>
      entry
        .getParticipationRecords('mission-1')
        .map(({ playerId }) => playerId)
        .sort();
    expect(picks()).toEqual([host.playerId, guest.playerId].sort());
    if (way === 'Revoke') {
      const { grantId } = await share(guest.playerId);
      expect((await grants('DELETE', host, { grantId })).status).toBe(200);
    } else {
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
      await until(() =>
        gm.sent.some((message) => message.kind === 'IntentAck'),
      );
    }

    await until(() => player.readyState === 3);
    expect(player.reasons()).toContain('membership-revoked');
    expect(picks()).toEqual([host.playerId]);

    expect((await connected()).participants).toEqual([
      expect.objectContaining({ participantId: host.playerId }),
    ]);
    expect((await list(entry.matchId, guest)).status).toBe(404);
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
    await until(() => back.sent.some(({ kind }) => kind === 'MatchResumed'));
    expect(back.sent[0].kind).toBe('CampaignSnapshot');
    expect(back.reasons()).toEqual([]);
    // The old removal is still in the campaign's record, which every later
    // join reads.
    await joinCampaign(
      next.matchId,
      host.playerId,
      'host',
      next.roomCode ?? undefined,
    );
    expect((await list(next.matchId, host)).body).toMatchObject({
      participants: expect.arrayContaining([
        expect.objectContaining({ participantId: guest.playerId }),
      ]),
    });
  },
);

describe('Revoke for a guest of the running session', () => {
  /** A guest who came with the room code, and the grant that made. */
  async function invite() {
    const { entry, host } = fixture;
    const guest = fixtureIdentity();
    await joinCampaign(entry.matchId, host.playerId, 'host');
    const join = () =>
      joinCampaign(
        entry.matchId,
        guest.playerId,
        'guest',
        entry.roomCode ?? undefined,
      );
    const socket = await join();
    await until(() => socket.sent.length > 1);
    const [grant] = await grantsOf(guest.playerId);
    return { guest, socket, join, grantId: grant.grantId };
  }

  async function expectCutOff(sockets: readonly Wire[]): Promise<void> {
    await until(() => sockets.every((socket) => socket.readyState === 3));
    const seen = sockets.map(daysSeen);
    await advanceDay('after-the-revoke');
    expect(sockets.map(daysSeen)).toEqual(seen);
    sockets.forEach((socket) =>
      expect(socket.reasons()).toContain('membership-revoked'),
    );
  }

  it('cuts off a connected guest for good', async () => {
    const { guest, socket, join, grantId } = await invite();
    await advanceDay('before-the-revoke');
    expect(daysSeen(socket)).toBe(1);

    const revoked = await grants('DELETE', fixture.host, { grantId });

    expect(revoked.status).toBe(200);
    expect(revoked.body).toMatchObject({
      grantId,
      revokedAt: expect.any(String),
    });
    await expectCutOff([socket]);
    expect((await join()).reasons()).toContain('membership-revoked');
    expect(await removals(guest.playerId)).toBe(1);
  });

  it('cuts off a guest who reloaded before', async () => {
    const { socket, join, grantId } = await invite();
    socket.close();
    const reloaded = await join();

    await grants('DELETE', fixture.host, { grantId });

    await expectCutOff([reloaded]);
    expect((await join()).reasons()).toContain('membership-revoked');
  });

  it('cuts off both tabs of a guest', async () => {
    const { socket, join, grantId } = await invite();
    const second = await join();

    await grants('DELETE', fixture.host, { grantId });

    await expectCutOff([socket, second]);
  });

  it.each(['the session still open', 'the session no longer in memory'])(
    'refuses a guest who was away, with %s',
    async (memory) => {
      const { socket, join, grantId } = await invite();
      socket.close();
      if (memory === 'the session no longer in memory')
        getCampaignHostRegistry().dispose(fixture.entry.matchId);

      expect((await grants('DELETE', fixture.host, { grantId })).status).toBe(
        200,
      );

      expect((await join()).reasons()).toContain('membership-revoked');
    },
  );

  it('answers a second press like the first and removes once', async () => {
    const { guest, grantId } = await invite();
    const answers = await Promise.all([
      grants('DELETE', fixture.host, { grantId }),
      grants('DELETE', fixture.host, { grantId }),
    ]);
    answers.push(await grants('DELETE', fixture.host, { grantId }));

    expect(answers.map(({ status }) => status)).toEqual([200, 200, 200]);
    expect(new Set(answers.map(({ body }) => JSON.stringify(body))).size).toBe(
      1,
    );
    expect(await removals(guest.playerId)).toBe(1);
  });

  it('finishes on a repeat when a write failed the first time', async () => {
    const { guest, join, grantId } = await invite();
    const db = getSQLiteService().getDatabase();
    const failing = (table: string, column: string) => {
      db.exec(`CREATE TRIGGER refuse_revoke BEFORE UPDATE OF ${column}
        ON ${table} BEGIN SELECT RAISE(ABORT, 'disk full'); END`);
      return () => db.exec('DROP TRIGGER refuse_revoke');
    };

    // The removal is in the record, the seat is not taken away yet.
    let repair = failing('campaign_session_participant', 'revoked_at');
    expect((await grants('DELETE', fixture.host, { grantId })).status).toBe(
      500,
    );
    repair();
    expect((await grantsOf(guest.playerId))[0].revokedAt).toBeNull();

    // The seat goes, the grant does not.
    repair = failing('campaign_grant', 'revoked_at');
    expect((await grants('DELETE', fixture.host, { grantId })).status).toBe(
      500,
    );
    repair();
    expect((await join()).reasons()).toContain('membership-revoked');

    expect((await grants('DELETE', fixture.host, { grantId })).status).toBe(
      200,
    );
    expect((await grantsOf(guest.playerId))[0].revokedAt).not.toBeNull();
    expect(await removals(guest.playerId)).toBe(1);
  });

  it('keeps the grant while the session does not take the removal', async () => {
    const { guest, grantId } = await invite();
    fixture.entry.host.close();

    expect(await grants('DELETE', fixture.host, { grantId })).toMatchObject({
      status: 409,
      body: { reason: 'player-not-removed' },
    });
    expect((await grantsOf(guest.playerId))[0].revokedAt).toBeNull();
  });

  it('says so when the clock was set back and the seat stays', async () => {
    const { guest, grantId } = await invite();
    getSQLiteService()
      .getDatabase()
      .prepare(
        `UPDATE campaign_session_participant SET bound_at = '2999-01-01T00:00:00.000Z'
         WHERE participant_id = ?`,
      )
      .run(guest.playerId);

    expect((await grants('DELETE', fixture.host, { grantId })).status).toBe(
      409,
    );
    expect((await grantsOf(guest.playerId))[0].revokedAt).toBeNull();
  });

  it('withdraws one grant at a time, and sharing again does not readmit', async () => {
    const { guest, join, grantId } = await invite();
    const other = await share(guest.playerId);

    await grants('DELETE', fixture.host, { grantId });
    expect(
      (await grantsOf(guest.playerId)).map((grant) => [
        grant.grantId,
        grant.revokedAt === null,
      ]),
    ).toEqual(
      expect.arrayContaining([
        [other.grantId, true],
        [grantId, false],
      ]),
    );
    expect((await join()).reasons()).toContain('membership-revoked');
    expect(
      (await grants('DELETE', fixture.host, { grantId: other.grantId })).status,
    ).toBe(200);

    await share(guest.playerId);
    expect((await join()).reasons()).toContain('membership-revoked');
  });

  it('refuses a guest who asks, and never removes the game master', async () => {
    const { guest, socket, grantId } = await invite();
    expect(await grants('DELETE', guest, { grantId })).toMatchObject({
      status: 403,
      body: { reason: 'not-campaign-gm' },
    });
    expect(socket.readyState).toBe(1);

    const own = await share(fixture.host.playerId);
    expect(
      (await grants('DELETE', fixture.host, { grantId: own.grantId })).status,
    ).toBe(200);
    expect(await removals(fixture.host.playerId)).toBe(0);
    expect(
      (await list(fixture.entry.matchId, fixture.host)).body,
    ).toMatchObject({
      participants: expect.arrayContaining([
        expect.objectContaining({ participantId: fixture.host.playerId }),
      ]),
    });
  });

  it('only withdraws the grant of a person without a seat', async () => {
    const { entry, host } = fixture;
    const stranger = fixtureIdentity();
    const { grantId } = await share(stranger.playerId);
    const before = await entry.host.getEventLog().nextSequence();

    expect((await grants('DELETE', host, { grantId })).status).toBe(200);
    expect(await grants('DELETE', host, { grantId })).toMatchObject({
      status: 400,
      body: { reason: 'invalid-request' },
    });

    expect(await entry.host.getEventLog().nextSequence()).toBe(before);
    // Nothing keeps them out of a session they are invited to later.
    const joined = await joinCampaign(
      entry.matchId,
      stranger.playerId,
      'guest',
      entry.roomCode ?? undefined,
    );
    expect(joined.reasons()).toEqual([]);
  });
});
