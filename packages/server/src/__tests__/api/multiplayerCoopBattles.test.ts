/**
 * `GET /api/multiplayer/matches/:id/battles`: what the members of a co-op
 * session are told about a launched battle the campaign does not count yet.
 */
import type { NextApiHandler, NextApiRequest, NextApiResponse } from 'next';

import { createMocks } from 'node-mocks-http';
import assert from 'node:assert/strict';

import { _resetRateLimitBucketsForTests } from '@/lib/api/security';
import { recordContractResult } from '@/lib/campaign/contracts/contractCompletion';
import { readDurableCampaignArtifactUse } from '@/lib/interventions/GmCampaignArtifactUseDurable';
import { settleCoopMission } from '@/lib/multiplayer/server/coopBattleSettlement';
import { readCoopMissionOutcome } from '@/lib/multiplayer/server/coopMissionOutcome';
import { getMatchHostRegistry } from '@/lib/multiplayer/server/MatchHostRegistry';
import { DOOR_GUEST_HEADER } from '@/lib/server/homeDoorCampaign';
import matchHandler from '@/pages/api/multiplayer/matches/[id]';
import handler from '@/pages/api/multiplayer/matches/[id]/battles';
import { readCampaign } from '@/services/campaignPersistence/CampaignPersistenceService';
import { revokeCampaignSessionParticipant } from '@/services/campaignPersistence/CampaignSessionParticipantStore';
import { MissionStatus } from '@/types/campaign/enums/MissionStatus';
import { GameSide } from '@/types/gameplay/GameSessionCoreTypes';
import { nowIso } from '@/types/multiplayer/Protocol';
import { logger } from '@/utils/logger';

import { fixtureIdentity } from '../../lib/multiplayer/server/__tests__/coopMissionCreate.fixture';
import {
  MissionReplySchema,
  openRouteFixture,
  post,
} from '../../lib/multiplayer/server/__tests__/coopMissionCreate.harness';
import {
  launchOf,
  raidOf,
  savedRaid,
  sendLaunch,
} from '../../lib/multiplayer/server/__tests__/raidBattles.test-helpers';
import { saveMission } from '../../lib/multiplayer/server/__tests__/saveMission.test-helpers';

jest.mock('@/lib/interventions/GmCampaignArtifactUseDurable', () => {
  const actual = jest.requireActual<
    typeof import('@/lib/interventions/GmCampaignArtifactUseDurable')
  >('@/lib/interventions/GmCampaignArtifactUseDurable');
  return {
    ...actual,
    readDurableCampaignArtifactUse: jest.fn(
      actual.readDurableCampaignArtifactUse,
    ),
  };
});
jest.mock('@/lib/multiplayer/server/coopMissionOutcome', () => {
  const actual = jest.requireActual<
    typeof import('@/lib/multiplayer/server/coopMissionOutcome')
  >('@/lib/multiplayer/server/coopMissionOutcome');
  return {
    ...actual,
    readCoopMissionOutcome: jest.fn(actual.readCoopMissionOutcome),
  };
});
jest.mock('@/lib/multiplayer/server/coopBattleSettlement', () => {
  const actual = jest.requireActual<
    typeof import('@/lib/multiplayer/server/coopBattleSettlement')
  >('@/lib/multiplayer/server/coopBattleSettlement');
  return {
    ...actual,
    settleCoopMission: jest.fn(actual.settleCoopMission),
  };
});

let fixture: Awaited<ReturnType<typeof openRouteFixture>>;
let matchId: string;

beforeEach(async () => {
  fixture = await openRouteFixture();
  const launched = await post(
    {
      ...fixture.request,
      config: {
        ...fixture.request.config,
        contractId: 'mission-1',
        scenarioId: 'scenario-1',
      },
    },
    fixture.host,
  );
  assert.equal(launched.status, 201, JSON.stringify(launched.body));
  matchId = MissionReplySchema.parse(launched.body).matchId;
});
afterEach(async () => {
  await fixture.close();
});

async function list(
  identity?: { readonly wireToken: string },
  id = fixture.entry.matchId,
  /** The campaign the home door is open for, when they ask through it. */
  door?: string,
  route: NextApiHandler = handler,
): Promise<{ readonly status: number; readonly body: unknown }> {
  _resetRateLimitBucketsForTests();
  const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
    method: 'GET',
    query: { id },
    headers: {
      host: '127.0.0.1:3600',
      ...(identity ? { authorization: `Bearer ${identity.wireToken}` } : {}),
      ...(door === undefined ? {} : { [DOOR_GUEST_HEADER]: door }),
    },
  });
  await route(req, res);
  const text = String(res._getData());
  const body: unknown = res._isJSON() ? JSON.parse(text) : text;
  return { status: res.statusCode, body };
}

/** The host's side gives up, so the battle ends with a result. */
async function concede(matchId: string): Promise<void> {
  const host = getMatchHostRegistry().get(matchId);
  assert.ok(host);
  await host.handleIntent(
    {
      kind: 'Intent',
      matchId,
      ts: nowIso(),
      playerId: fixture.host.playerId,
      intentId: `finish-${matchId}`,
      intent: { kind: 'Concede', side: GameSide.Player },
    },
    'host-connection',
    fixture.host.playerId,
  );
}

const battle = (state: string, more: object = {}) => ({
  status: 200,
  body: {
    battles: [
      {
        matchId,
        missionId: 'mission-1',
        scenarioId: 'scenario-1',
        state,
        ...more,
      },
    ],
  },
});

it('tells the host and the players of a running battle, and nobody else', async () => {
  const running = battle('fighting', { settlement: { state: 'open' } });
  expect(await list(fixture.host)).toEqual(running);
  expect(await list(fixture.guest)).toEqual(running);
  expect((await list()).status).toBe(401);
  expect((await list(fixture.host, 'no-such-session')).status).toBe(404);
});

it('says a result is pending until the campaign counts it, then lists nothing', async () => {
  jest.mocked(settleCoopMission).mockResolvedValue(false);
  await concede(matchId);
  expect(await list(fixture.guest)).toEqual(battle('result-pending'));

  jest.mocked(settleCoopMission).mockReset();
  jest
    .mocked(settleCoopMission)
    .mockImplementation(
      jest.requireActual<
        typeof import('@/lib/multiplayer/server/coopBattleSettlement')
      >('@/lib/multiplayer/server/coopBattleSettlement').settleCoopMission,
    );
  // Asking is enough: the server puts the result on the campaign itself.
  expect(await list(fixture.host)).toEqual({
    status: 200,
    body: { battles: [] },
  });
  const stored = readCampaign(fixture.entry.campaignId);
  assert.ok(stored.kind === 'ok');
  expect(stored.record.body.processedBattleIds).toEqual([matchId]);
});

it('names a battle that was closed without an ending', async () => {
  await getMatchHostRegistry().closeMatch(matchId);
  expect(await list(fixture.host)).toEqual({
    status: 200,
    body: {
      battles: [
        {
          matchId,
          missionId: 'mission-1',
          scenarioId: 'scenario-1',
          state: 'no-result',
        },
      ],
    },
  });
});

describe('through the home door', () => {
  const session = () => fixture.entry.matchId;
  const campaign = () => fixture.entry.campaignId;
  const REFUSED = {
    status: 403,
    body: expect.stringContaining('Request Unavailable'),
  };

  it('tells a member which battle runs and where it opens, and no more', async () => {
    expect(await list(fixture.guest, session(), campaign())).toEqual({
      status: 200,
      body: {
        battles: [
          {
            matchId,
            missionId: 'mission-1',
            scenarioId: 'scenario-1',
            state: 'fighting',
          },
        ],
      },
    });
  });

  it('refuses a stranger, a removed member and a member of another campaign', async () => {
    const stranger = fixtureIdentity();
    expect(await list(undefined, session(), campaign())).toEqual(REFUSED);
    expect(await list(stranger, session(), campaign())).toEqual(REFUSED);
    expect(await list(fixture.guest, session(), 'other')).toEqual(REFUSED);
    expect(await list(fixture.guest, 'no-session', campaign())).toEqual(
      REFUSED,
    );
    revokeCampaignSessionParticipant({
      campaignId: campaign(),
      sessionId: session(),
      participantId: fixture.guest.playerId,
      revokedAt: new Date().toISOString(),
    });
    expect(await list(fixture.guest, session(), campaign())).toEqual(REFUSED);
  });

  it('puts no result on the campaign and lists no battle that is over', async () => {
    jest.mocked(settleCoopMission).mockResolvedValue(false);
    await concede(matchId);
    jest.mocked(settleCoopMission).mockClear();
    expect(await list(fixture.guest, session(), campaign())).toEqual({
      status: 200,
      body: { battles: [] },
    });
    expect(settleCoopMission).not.toHaveBeenCalled();
  });
});

/**
 * The match id of a battle follows how many battles its contract counts. Here
 * another one is counted, fought alone, while the first is still being fought.
 */
describe('when the contract counts another battle meanwhile', () => {
  const alone = {
    matchId: 'alone',
    appliedOn: '3025-07-05T12:00:00.000Z',
    result: 'victory',
  } as const;
  const contract = raidOf(['scenario-1', 'scenario-2']);

  const running = (id: string, scenarioId: string) => ({
    matchId: id,
    missionId: 'mission-1',
    scenarioId,
    state: 'fighting',
    settlement: { state: 'open' },
  });
  const pending = (id: string, scenarioId: string) => ({
    matchId: id,
    missionId: 'mission-1',
    scenarioId,
    state: 'result-pending',
  });
  const battles = (...listed: readonly object[]) => ({
    status: 200,
    body: { battles: listed },
  });

  const stored = () => {
    const read = readCampaign(fixture.entry.campaignId);
    assert.ok(read.kind === 'ok');
    return read.record.body;
  };

  /** Launches the contract's second battle beside the first. */
  async function launchSecond(): Promise<string> {
    const { matchId: second } = await sendLaunch(
      fixture,
      launchOf(fixture, 'scenario-2'),
    );
    assert.ok(second);
    return second;
  }

  beforeEach(() => {
    saveMission(
      fixture.entry.campaignId,
      recordContractResult(contract, alone),
    );
  });
  afterEach(() => {
    for (const [mocked, actual] of [
      [
        settleCoopMission,
        jest.requireActual<
          typeof import('@/lib/multiplayer/server/coopBattleSettlement')
        >('@/lib/multiplayer/server/coopBattleSettlement').settleCoopMission,
      ],
      [
        readCoopMissionOutcome,
        jest.requireActual<
          typeof import('@/lib/multiplayer/server/coopMissionOutcome')
        >('@/lib/multiplayer/server/coopMissionOutcome').readCoopMissionOutcome,
      ],
      [
        readDurableCampaignArtifactUse,
        jest.requireActual<
          typeof import('@/lib/interventions/GmCampaignArtifactUseDurable')
        >('@/lib/interventions/GmCampaignArtifactUseDurable')
          .readDurableCampaignArtifactUse,
      ],
    ] as const)
      jest
        .mocked(mocked as jest.Mock)
        .mockReset()
        .mockImplementation(actual);
    jest.restoreAllMocks();
  });

  it('still shows every member the way back into the battle, and nobody else', async () => {
    // A battle of the same mission in a session that is not this one.
    const meta = await fixture.store.getMatchMeta(matchId);
    assert.ok(meta.coopMission);
    await fixture.store.createMatch({
      ...meta,
      matchId: 'elsewhere',
      coopMission: { ...meta.coopMission, sessionId: 'another-session' },
    });

    const first = running(matchId, 'scenario-1');
    expect(await list(fixture.host)).toEqual(battles(first));
    expect(await list(fixture.guest)).toEqual(battles(first));
    const { matchId: session, campaignId } = fixture.entry;
    expect(await list(fixture.guest, session, campaignId)).toEqual(
      battles({
        matchId,
        missionId: 'mission-1',
        scenarioId: 'scenario-1',
        state: 'fighting',
      }),
    );
    expect((await list(fixtureIdentity())).status).toBe(404);
  });

  it('lists two running battles once each, the newest first', async () => {
    const second = await launchSecond();
    const both = battles(
      running(second, 'scenario-2'),
      running(matchId, 'scenario-1'),
    );
    expect(await list(fixture.host)).toEqual(both);
    expect(await list(fixture.guest)).toEqual(both);
  });

  it('keeps listing the battles, the newest first, after the contract ended', async () => {
    const second = await launchSecond();
    saveMission(fixture.entry.campaignId, {
      ...recordContractResult(contract, alone),
      status: MissionStatus.SUCCESS,
    });
    expect(await list(fixture.guest)).toEqual(
      battles(running(second, 'scenario-2'), running(matchId, 'scenario-1')),
    );
  });

  it('lists its waiting result behind the running battle, then counts it once', async () => {
    const second = await launchSecond();
    jest.mocked(settleCoopMission).mockResolvedValue(false);
    await concede(matchId);
    expect(await list(fixture.guest)).toEqual(
      battles(running(second, 'scenario-2'), pending(matchId, 'scenario-1')),
    );
    // Through the door nothing is written, and only a running battle is named.
    jest.mocked(settleCoopMission).mockClear();
    const { matchId: session, campaignId } = fixture.entry;
    expect(await list(fixture.guest, session, campaignId)).toEqual(
      battles({
        matchId: second,
        missionId: 'mission-1',
        scenarioId: 'scenario-2',
        state: 'fighting',
      }),
    );
    expect(settleCoopMission).not.toHaveBeenCalled();

    jest
      .mocked(settleCoopMission)
      .mockImplementation(
        jest.requireActual<
          typeof import('@/lib/multiplayer/server/coopBattleSettlement')
        >('@/lib/multiplayer/server/coopBattleSettlement').settleCoopMission,
      );
    const left = battles(running(second, 'scenario-2'));
    expect(
      await Promise.all([list(fixture.host), list(fixture.guest)]),
    ).toEqual([left, left]);
    const counted = stored();
    expect(counted.processedBattleIds).toEqual([matchId]);
    expect(
      savedRaid(fixture).lifecycle?.results.map((result) => result.matchId),
    ).toEqual(['alone', matchId]);

    expect(await list(fixture.host)).toEqual(left);
    expect(stored()).toEqual(counted);
  });

  it('names a later battle closed without a result beside the running one', async () => {
    const second = await launchSecond();
    await getMatchHostRegistry().closeMatch(second);
    expect(await list(fixture.guest)).toEqual(
      battles(running(matchId, 'scenario-1'), {
        matchId: second,
        missionId: 'mission-1',
        scenarioId: 'scenario-2',
        state: 'no-result',
      }),
    );
  });

  it.each(['closed without a result', 'withdrawn'])(
    'lists nothing for the battle once it is %s: it can be launched again',
    async (how) => {
      if (how === 'withdrawn') {
        jest.mocked(readDurableCampaignArtifactUse).mockReturnValue({
          kind: 'invalidated-artifact',
          artifactKind: 'salvage',
          artifactId: matchId,
          branchId: 'corrected',
          revision: 3,
        });
        await concede(matchId);
      } else await getMatchHostRegistry().closeMatch(matchId);
      expect(await list(fixture.guest)).toEqual(battles());
    },
  );

  it('tells the host alone that a result was withdrawn, so no page counts it', async () => {
    const read = (who: typeof fixture.host) =>
      list(who, matchId, undefined, matchHandler);
    jest.mocked(settleCoopMission).mockResolvedValue(false);
    await concede(matchId);
    const waiting = await read(fixture.host);
    expect(waiting.body).toMatchObject({ onCampaign: false });
    expect(waiting.body).not.toHaveProperty('withdrawn');
    jest.mocked(readDurableCampaignArtifactUse).mockReturnValue({
      kind: 'invalidated-artifact',
      artifactKind: 'salvage',
      artifactId: matchId,
      branchId: 'corrected',
      revision: 3,
    });
    expect((await read(fixture.host)).body).toMatchObject({
      onCampaign: false,
      withdrawn: true,
    });
    expect(Object.keys((await read(fixture.guest)).body as object)).toEqual([
      'meta',
    ]);
  });

  it('keeps an unreadable result from hiding the running battle', async () => {
    const second = await launchSecond();
    jest.spyOn(logger, 'error').mockImplementation(() => undefined);
    jest
      .mocked(readCoopMissionOutcome)
      .mockRejectedValue(new Error('unreadable'));
    await concede(matchId);
    expect(await list(fixture.guest)).toEqual(
      battles(running(second, 'scenario-2'), pending(matchId, 'scenario-1')),
    );
  });
});
