/**
 * Hosted encounter link route through real auth, campaign session, co-op
 * mission create and SQLite (complete-encounters-without-page 4.1).
 */
import type { NextApiRequest, NextApiResponse } from 'next';

import { createMocks } from 'node-mocks-http';
import assert from 'node:assert/strict';

import type { HostedEncounterLinkBody } from '@/lib/campaign/coop/hostedEncounterLinkRequest';

import { _resetRateLimitBucketsForTests } from '@/lib/api/security';
import { coopMissionMatchId } from '@/lib/campaign/coop/coopMissionMatchId';
import {
  archiveRouteFixture,
  FIXTURE_AT,
} from '@/lib/multiplayer/server/__tests__/coopMissionCreate.fixture';
import {
  MissionReplySchema,
  openRouteFixture,
  post,
} from '@/lib/multiplayer/server/__tests__/coopMissionCreate.harness';
import handler from '@/pages/api/encounters/[id]/hosted-link';
import encountersHandler from '@/pages/api/encounters/index';
import { revokeCampaignSessionParticipant } from '@/services/campaignPersistence/CampaignSessionParticipantStore';
import {
  getEncounterRepository,
  resetEncounterRepository,
} from '@/services/encounter/EncounterRepository';
import { isHostedEncounterLink } from '@/services/encounter/HostedEncounterLink';
import { getSQLiteService } from '@/services/persistence/SQLiteService';
import { EncounterStatus, type IEncounter } from '@/types/encounter';
import { GameSide } from '@/types/gameplay';
import {
  GameEventType,
  type IGameEvent,
} from '@/types/gameplay/GameSessionInterfaces';
import {
  endGame,
  hydrateGameSessionFromEvents,
} from '@/utils/gameplay/gameSession';

let fixture: Awaited<ReturnType<typeof openRouteFixture>>;

beforeEach(async () => {
  resetEncounterRepository();
  fixture = await openRouteFixture();
});
afterEach(async () => {
  archiveRouteFixture(fixture.root);
  await fixture.close();
  resetEncounterRepository();
  jest.restoreAllMocks();
});

async function link(
  encounterId: string,
  body: unknown,
  token: string | null = fixture.host.wireToken,
  headers: Record<string, string> = {},
) {
  _resetRateLimitBucketsForTests();
  const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
    method: 'POST',
    query: { id: encounterId },
    headers: {
      host: '127.0.0.1:3639',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
  });
  req.body = body;
  await handler(req, res);
  return {
    status: res.statusCode,
    body: res._getJSONData() as Record<string, unknown>,
  };
}

async function acceptedMission(): Promise<string> {
  const response = await post(fixture.request, fixture.host);
  assert.equal(response.status, 201, JSON.stringify(response.body));
  return MissionReplySchema.parse(response.body).missionMatchId;
}

/** A repository encounter configured like the fixture mission (radius 8). */
function readyEncounter(radius = 8): string {
  const repo = getEncounterRepository();
  const created = repo.createEncounter({ name: 'Hosted mission' });
  assert.ok(created.success && created.id);
  const updated = repo.updateEncounter(created.id, {
    mapConfig: { radius } as IEncounter['mapConfig'],
  });
  assert.ok(updated.success, updated.error);
  return created.id;
}

function bodyFor(missionMatchId: string): HostedEncounterLinkBody {
  const mission = fixture.request.coopCampaign;
  return {
    missionMatchId,
    campaignId: mission.campaignId,
    sessionId: mission.sessionId,
    missionId: mission.missionId,
    contractId: null,
    scenarioId: null,
  };
}

function encounter(id: string) {
  const row = getEncounterRepository().getEncounterById(id);
  assert.ok(row);
  return row;
}

const db = () => getSQLiteService().getDatabase();

/** A real concede `GameEnded` after the match's durable log. */
async function gameEnded(matchId: string): Promise<IGameEvent> {
  const events = JSON.parse(
    JSON.stringify(await fixture.store.getEvents(matchId)),
  ) as IGameEvent[];
  const ended = endGame(
    hydrateGameSessionFromEvents(matchId, events),
    GameSide.Player,
    'concede',
  ).events.at(-1);
  assert.equal(ended?.type, GameEventType.GameEnded);
  return ended;
}

describe('POST /api/encounters/:id/hosted-link', () => {
  it('links the accepted match, exposes only ids and status, and retries idempotently', async () => {
    const matchId = await acceptedMission();
    const encounterId = readyEncounter();

    const first = await link(encounterId, bodyFor(matchId));

    expect(first).toEqual({
      status: 200,
      body: {
        success: true,
        id: encounterId,
        encounterId,
        gameSessionId: matchId,
        status: 'launched',
        linked: 'created',
      },
    });
    const linked = encounter(encounterId);
    expect(linked).toMatchObject({
      status: EncounterStatus.Launched,
      gameSessionId: matchId,
    });
    expect(isHostedEncounterLink(db(), encounterId)).toBe(true);
    expect(isHostedEncounterLink(db(), 'other-encounter', matchId)).toBe(true);
    expect(JSON.stringify(first.body)).not.toContain(fixture.host.wireToken);

    // A later local config edit cannot unsettle an accepted link.
    db()
      .prepare('UPDATE encounters SET optional_rules_json = ? WHERE id = ?')
      .run(JSON.stringify(['edited-after-link']), encounterId);
    const retry = await link(encounterId, bodyFor(matchId));
    expect(retry).toEqual({
      status: 200,
      body: { ...first.body, linked: 'existing' },
    });
    expect(encounter(encounterId).updatedAt).toBe(linked.updatedAt);
  });

  it('refuses public client settings in the body', async () => {
    const matchId = await acceptedMission();
    const encounterId = readyEncounter();

    const response = await link(encounterId, {
      ...bodyFor(matchId),
      config: { mapRadius: 8, turnLimit: 20, houseRules: {} },
    });

    expect(response.status).toBe(400);
    expect(encounter(encounterId).status).not.toBe(EncounterStatus.Launched);
    expect(isHostedEncounterLink(db(), encounterId, matchId)).toBe(false);
  });

  it('re-authenticates the current GM: missing, non-host and revoked bearers fail', async () => {
    const matchId = await acceptedMission();
    const encounterId = readyEncounter();

    expect((await link(encounterId, bodyFor(matchId), null)).status).toBe(401);
    expect(
      await link(encounterId, bodyFor(matchId), fixture.guest.wireToken),
    ).toMatchObject({
      status: 403,
      body: { code: 'HOSTED_LINK_HOST_REQUIRED' },
    });
    revokeCampaignSessionParticipant({
      campaignId: fixture.entry.campaignId,
      sessionId: fixture.entry.matchId,
      participantId: fixture.host.playerId,
      // A removal from before the seat was given would leave it.
      revokedAt: new Date().toISOString(),
    });
    expect(await link(encounterId, bodyFor(matchId))).toMatchObject({
      status: 403,
      body: { code: 'COOP_MISSION_FORBIDDEN' },
    });
    expect(isHostedEncounterLink(db(), encounterId, matchId)).toBe(false);
  });

  it('guards untrusted match ids and mismatched mission identity', async () => {
    const matchId = await acceptedMission();
    const encounterId = readyEncounter();

    // Malformed mission ids stop at the authenticated boundary, before any
    // store read; an unauthenticated caller still learns nothing.
    const read = jest.spyOn(fixture.store, 'getMatchMeta');
    for (const forged of [
      'coop-forged-match',
      fixture.entry.matchId,
      `coop-${'A'.repeat(64)}`,
      `${matchId}0`,
    ]) {
      expect((await link(encounterId, bodyFor(forged), null)).status).toBe(401);
      expect(await link(encounterId, bodyFor(forged))).toMatchObject({
        status: 400,
        body: { code: 'HOSTED_LINK_INVALID_MATCH_ID' },
      });
    }
    expect(read).not.toHaveBeenCalled();
    read.mockRestore();
    expect(
      await link(encounterId, bodyFor(coopMissionMatchId('c', 's', 'm'))),
    ).toMatchObject({
      status: 404,
      body: { code: 'HOSTED_LINK_MATCH_NOT_FOUND' },
    });
    // A stored match with a mission-shaped id is still not a co-op mission.
    const plain = coopMissionMatchId('plain', 'match', 'id');
    await fixture.store.createMatch({
      matchId: plain,
      hostPlayerId: fixture.host.playerId,
      playerIds: [fixture.host.playerId],
      sideAssignments: [{ playerId: fixture.host.playerId, side: 'player' }],
      status: 'active',
      createdAt: FIXTURE_AT,
      updatedAt: FIXTURE_AT,
      config: { mapRadius: 8, turnLimit: 20 },
    });
    expect(await link(encounterId, bodyFor(plain))).toMatchObject({
      status: 409,
      body: { code: 'HOSTED_LINK_NOT_COOP_MISSION' },
    });
    for (const drift of [
      { missionId: 'mission-2' },
      { contractId: 'contract-x', scenarioId: 'scenario-x' },
    ]) {
      expect(
        await link(encounterId, { ...bodyFor(matchId), ...drift }),
      ).toMatchObject({
        status: 409,
        body: { code: 'HOSTED_LINK_IDENTITY_MISMATCH' },
      });
    }
    expect(encounter(encounterId).gameSessionId).toBeUndefined();
    expect(isHostedEncounterLink(db(), encounterId, matchId)).toBe(false);
  });

  it('refuses duplicate linkage and settings that differ from the stored match', async () => {
    const matchId = await acceptedMission();
    const mismatched = readyEncounter(6);
    expect(await link(mismatched, bodyFor(matchId))).toMatchObject({
      status: 409,
      body: { code: 'HOSTED_LINK_CONFIG_MISMATCH' },
    });
    const first = readyEncounter();
    expect((await link(first, bodyFor(matchId))).status).toBe(200);
    const second = readyEncounter();

    expect(await link(second, bodyFor(matchId))).toMatchObject({
      status: 409,
      body: { code: 'HOSTED_LINK_DUPLICATE' },
    });
    expect(encounter(second).gameSessionId).toBeUndefined();
    expect(encounter(first).gameSessionId).toBe(matchId);
  });

  it('refuses cross-host requests before reading the body', async () => {
    const matchId = await acceptedMission();
    const encounterId = readyEncounter();
    const response = await link(
      encounterId,
      bodyFor(matchId),
      fixture.host.wireToken,
      { origin: 'https://evil.example' },
    );
    expect(response.status).toBe(403);
    expect(isHostedEncounterLink(db(), encounterId, matchId)).toBe(false);
  });

  it('a retry after the match ended completes the encounter; teardown alone never does', async () => {
    const matchId = await acceptedMission();
    const encounterId = readyEncounter();
    expect((await link(encounterId, bodyFor(matchId))).status).toBe(200);
    // Host teardown: closed without a terminal event.
    await fixture.store.closeMatch(matchId);

    const afterTeardown = await link(encounterId, bodyFor(matchId));
    expect(afterTeardown.body).toMatchObject({ status: 'launched' });
    expect(encounter(encounterId).status).toBe(EncounterStatus.Launched);

    // A GameEnded a rewind cut away is not terminal evidence.
    const ended = await gameEnded(matchId);
    await fixture.store.appendEvent(matchId, ended);
    await fixture.store.supersedeFrom(matchId, ended.sequence, FIXTURE_AT);
    const afterCut = await link(encounterId, bodyFor(matchId));
    expect(afterCut.body).toMatchObject({ status: 'launched' });
    expect(encounter(encounterId).status).toBe(EncounterStatus.Launched);

    // The durable log ended, but completion ran before this link existed.
    expect(
      await fixture.store.appendCommandBatch(matchId, {
        commandId: 'forfeit',
        actorId: fixture.host.playerId,
        expectedRevision: ended.sequence,
        events: [ended],
        journalAuthorityCommand: true,
      }),
    ).toMatchObject({ kind: 'committed' });
    const repaired = await link(encounterId, bodyFor(matchId));
    expect(repaired.body).toMatchObject({
      status: 'completed',
      linked: 'existing',
    });
    expect(encounter(encounterId)).toMatchObject({
      status: EncounterStatus.Completed,
      gameSessionId: matchId,
    });
  });

  it('refuses a new link to a match that is no longer active', async () => {
    const matchId = await acceptedMission();
    await fixture.store.closeMatch(matchId);
    const encounterId = readyEncounter();
    expect(await link(encounterId, bodyFor(matchId))).toMatchObject({
      status: 409,
      body: { code: 'HOSTED_LINK_MATCH_NOT_ACTIVE' },
    });
  });
});

describe('the hosted link announces the launch', () => {
  const announced = async () =>
    (await fixture.entry.host.getEventLog().getCampaignEvents(0)).filter(
      (event) => event.type === 'CampaignMissionLaunched',
    );

  /** A match whose create stored it but could not tell the guests. */
  async function unannouncedMission(failures: readonly Error[]) {
    const announce = jest.spyOn(fixture.entry.host, 'announceMissionLaunched');
    for (const failure of [new Error('lost'), ...failures])
      announce.mockRejectedValueOnce(failure);
    expect((await post(fixture.request, fixture.host)).status).toBe(500);
    const match = (await fixture.store.listMatches()).find(
      (row) => row.coopMission,
    );
    assert.ok(match);
    expect(await announced()).toEqual([]);
    return match.matchId;
  }

  it('tells the guests once, however often the link is sent', async () => {
    const matchId = await unannouncedMission([]);
    const encounterId = readyEncounter();

    expect((await link(encounterId, bodyFor(matchId))).status).toBe(200);
    expect((await link(encounterId, bodyFor(matchId))).status).toBe(200);

    expect(await announced()).toHaveLength(1);
  });

  it('answers a failed announcement as the mission create does', async () => {
    const refusal = Object.assign(new Error('COOP_MISSION_STALE_HEAD'), {
      name: 'CampaignMissionLaunchRefusal',
    });
    const matchId = await unannouncedMission([refusal, new Error('disk')]);
    const encounterId = readyEncounter();

    expect(await link(encounterId, bodyFor(matchId))).toMatchObject({
      status: 409,
      body: { code: 'COOP_MISSION_STALE_HEAD' },
    });
    expect((await link(encounterId, bodyFor(matchId))).status).toBe(500);
    expect((await link(encounterId, bodyFor(matchId))).status).toBe(200);
    expect(await announced()).toHaveLength(1);
  });
});

describe('POST /api/encounters for a hosted match', () => {
  async function create(hostedMatchId: string) {
    const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
      method: 'POST',
    });
    req.body = { name: 'Hosted mission', hostedMatchId };
    await encountersHandler(req, res);
    return {
      status: res.statusCode,
      body: res._getJSONData() as { id?: string },
    };
  }
  const rows = () => getEncounterRepository().getAllEncounters();

  it('keeps one encounter for a match, also for concurrent creates', async () => {
    const matchId = coopMissionMatchId('campaign', 'session', 'mission');

    const both = await Promise.all([create(matchId), create(matchId)]);

    expect(both.map(({ status }) => status)).toEqual([201, 201]);
    expect(both.map(({ body }) => body.id)).toEqual([
      `encounter-${matchId}`,
      `encounter-${matchId}`,
    ]);
    expect(rows()).toHaveLength(1);
  });

  it('returns the encounter already linked to the match', async () => {
    const matchId = await acceptedMission();
    const encounterId = readyEncounter();
    expect((await link(encounterId, bodyFor(matchId))).status).toBe(200);

    expect((await create(matchId)).body.id).toBe(encounterId);
    expect(rows()).toHaveLength(1);
  });

  it('refuses a match id that is not a co-op mission id', async () => {
    expect((await create('mission-1')).status).toBe(400);
    expect((await create('')).status).toBe(400);
    expect(rows()).toEqual([]);
  });
});
