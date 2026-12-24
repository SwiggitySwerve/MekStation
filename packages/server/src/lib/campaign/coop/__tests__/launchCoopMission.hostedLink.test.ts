/**
 * The browser co-op launch links the repository encounter to the accepted
 * hosted match instead of minting a second local session
 * (complete-encounters-without-page 4.1).
 */
import type { NextApiRequest, NextApiResponse } from 'next';

import { createMocks, type RequestMethod } from 'node-mocks-http';

import type { IForce } from '@/types/campaign/Force';

import { _resetRateLimitBucketsForTests } from '@/lib/api/security';
import { readCoopCampaignToken } from '@/lib/campaign/coop/coopCampaignAuthTokenStore';
import {
  launchCoopMission,
  type ICoopMissionLaunchProgress,
} from '@/lib/campaign/coop/launchCoopMission';
import { readyCanonicalCatalog } from '@/lib/campaign/readiness/canonicalCatalogAdmission';
import {
  archiveRouteFixture,
  missionRequest,
} from '@/lib/multiplayer/server/__tests__/coopMissionCreate.fixture';
import {
  openRouteFixture,
  post,
} from '@/lib/multiplayer/server/__tests__/coopMissionCreate.harness';
import encounterByIdHandler from '@/pages/api/encounters/[id]';
import hostedLinkHandler from '@/pages/api/encounters/[id]/hosted-link';
import encountersHandler from '@/pages/api/encounters/index';
import matchByIdHandler from '@/pages/api/multiplayer/matches/[id]';
import { resetEncounterRepository } from '@/services/encounter/EncounterRepository';
import { resetEncounterService } from '@/services/encounter/EncounterService';
import { ForceRole, FormationLevel } from '@/types/campaign/enums';
import {
  EncounterStatus,
  TerrainPreset,
  type IEncounter,
} from '@/types/encounter';

jest.mock('@/lib/campaign/coop/coopCampaignAuthTokenStore', () => ({
  readCoopCampaignToken: jest.fn(),
}));
const readTokenMock = readCoopCampaignToken as jest.MockedFunction<
  typeof readCoopCampaignToken
>;

const EXPECTED_HEAD = {
  branchId: 'accepted-branch',
  revision: 17,
  effectiveGeneration: 3,
} as const;

const BASE: IEncounter = {
  id: 'enc-coop-hosted',
  name: 'Co-op Hosted',
  status: EncounterStatus.Ready,
  mapConfig: {
    radius: 8,
    terrain: TerrainPreset.Clear,
    playerDeploymentZone: 'south',
    opponentDeploymentZone: 'north',
  },
  victoryConditions: [],
  optionalRules: [],
  createdAt: '2026-12-14T00:00:00.000Z',
  updatedAt: '2026-12-14T00:00:00.000Z',
  campaignMeta: {
    campaignId: 'campaign-1',
    contractId: 'contract-1',
    scenarioId: 'scenario-1',
  },
};

function force(id: string, unitIds: string[]): IForce {
  return {
    id,
    name: id,
    subForceIds: [],
    unitIds,
    forceType: ForceRole.STANDARD,
    formationLevel: FormationLevel.LANCE,
    createdAt: BASE.createdAt,
    updatedAt: BASE.createdAt,
  };
}

const unit = (unitId: string, unitRef = 'locust-lct-1v') => ({
  unitId,
  unitName: unitId,
  unitRef,
  unitSource: 'canonical',
});

function admission(fetchImpl: typeof fetch) {
  const identity = {
    campaignId: 'campaign-1',
    matchId: 'match-1',
    revision: 1,
  };
  return {
    snapshot: {
      ...identity,
      catalog: readyCanonicalCatalog(['locust-lct-1v']),
    },
    expected: identity,
    selectedUnits: [unit('u-h1')],
    mission: {
      campaignId: 'campaign-1',
      sessionId: 'match-1',
      missionId: 'mission-1',
      expectedHead: EXPECTED_HEAD,
      fetchImpl,
    },
  };
}

const hostDeploy = () => [
  {
    playerId: 'host',
    role: 'host' as const,
    force: force('force-host', ['u-h1']),
    participation: 'deploy' as const,
  },
];

interface ICall {
  readonly url: string;
  readonly method: string;
  readonly headers: Record<string, string>;
  readonly body: unknown;
}

/** Stub HTTP surface: records calls, answers like the real routes. */
function stubFetch(
  options: { linkFails?: number; linkedSession?: string } = {},
) {
  const calls: ICall[] = [];
  let linkFailures = options.linkFails ?? 0;
  let stored: Record<string, unknown> | null = null;
  const reply = (status: number, body: unknown) =>
    ({ ok: status < 400, status, json: async () => body }) as Response;
  const fetchImpl = jest.fn(
    async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      const call = {
        url,
        method,
        headers: (init?.headers ?? {}) as Record<string, string>,
        body: init?.body ? JSON.parse(String(init.body)) : undefined,
      };
      calls.push(call);
      if (url === '/api/multiplayer/matches')
        return reply(201, { missionMatchId: 'coop-shared-1', meta: {} });
      if (url === '/api/encounters' && method === 'POST') {
        stored = { ...BASE, id: 'repo-enc-1', status: EncounterStatus.Draft };
        return reply(201, { success: true, id: 'repo-enc-1' });
      }
      if (url.endsWith('/hosted-link')) {
        if (linkFailures-- > 0) throw new TypeError('network down');
        stored = {
          ...stored,
          status: EncounterStatus.Launched,
          gameSessionId: options.linkedSession ?? 'coop-shared-1',
        };
        return reply(200, {
          success: true,
          id: 'repo-enc-1',
          encounterId: 'repo-enc-1',
          gameSessionId: 'coop-shared-1',
          status: 'launched',
          linked: 'created',
        });
      }
      if (url === '/api/encounters/repo-enc-1' && method === 'GET')
        return stored ? reply(200, { encounter: stored }) : reply(404, {});
      if (url === '/api/encounters/repo-enc-1')
        return reply(200, { success: true, id: 'repo-enc-1' });
      throw new Error(`unexpected ${method} ${url}`);
    },
  );
  return { calls, fetchImpl: fetchImpl as unknown as typeof fetch };
}

beforeEach(() => {
  readTokenMock.mockReturnValue({
    matchId: 'match-1',
    playerId: 'host',
    wireToken: 'wire-token',
    displayName: 'Host',
  });
});

describe('launchCoopMission hosted link (browser default)', () => {
  it('links the encounter to the accepted match and never mints a local session', async () => {
    const { calls, fetchImpl } = stubFetch();

    const result = await launchCoopMission(
      BASE,
      hostDeploy(),
      undefined,
      admission(fetchImpl),
    );

    expect(result).toMatchObject({
      ok: true,
      missionMatchId: 'coop-shared-1',
      encounterId: 'repo-enc-1',
      gameSessionId: 'coop-shared-1',
    });
    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual([
      'POST /api/multiplayer/matches',
      'POST /api/encounters',
      'PATCH /api/encounters/repo-enc-1',
      'POST /api/encounters/repo-enc-1/hosted-link',
      'GET /api/encounters/repo-enc-1',
    ]);
    const linkCall = calls[3];
    expect(linkCall.headers).toMatchObject({
      Authorization: 'Bearer wire-token',
      'Content-Type': 'application/json',
    });
    expect(linkCall.body).toEqual({
      missionMatchId: 'coop-shared-1',
      campaignId: 'campaign-1',
      sessionId: 'match-1',
      missionId: 'mission-1',
      contractId: 'contract-1',
      scenarioId: 'scenario-1',
    });
    expect(calls.some((c) => c.url.endsWith('/launch'))).toBe(false);
  });

  it('a lost link response retries without a second create or a local launch', async () => {
    const { calls, fetchImpl } = stubFetch({ linkFails: 1 });
    const progress: ICoopMissionLaunchProgress = {};

    const first = await launchCoopMission(
      BASE,
      hostDeploy(),
      undefined,
      admission(fetchImpl),
      progress,
    );
    expect(first).toMatchObject({ ok: false, retryable: true });
    expect(progress).toEqual({
      missionMatchId: 'coop-shared-1',
      encounterId: 'repo-enc-1',
    });

    const retry = await launchCoopMission(
      BASE,
      hostDeploy(),
      undefined,
      admission(fetchImpl),
      progress,
    );

    expect(retry).toMatchObject({
      ok: true,
      encounterId: 'repo-enc-1',
      gameSessionId: 'coop-shared-1',
    });
    const posts = calls.filter((c) => c.method === 'POST').map((c) => c.url);
    expect(posts.filter((u) => u === '/api/multiplayer/matches')).toHaveLength(
      1,
    );
    expect(posts.filter((u) => u === '/api/encounters')).toHaveLength(1);
    expect(calls.some((c) => c.url.endsWith('/launch'))).toBe(false);
  });

  it('refuses an encounter linked to a different battle', async () => {
    const { fetchImpl } = stubFetch({ linkedSession: 'other-session' });

    const result = await launchCoopMission(
      BASE,
      hostDeploy(),
      undefined,
      admission(fetchImpl),
      {},
    );

    expect(result).toMatchObject({ ok: false, retryable: false });
  });
});

describe('launchCoopMission through the real routes', () => {
  let fixture: Awaited<ReturnType<typeof openRouteFixture>>;
  beforeEach(async () => {
    // The service holds the repository it was built with.
    resetEncounterService();
    resetEncounterRepository();
    fixture = await openRouteFixture();
  });
  afterEach(async () => {
    archiveRouteFixture(fixture.root);
    await fixture.close();
    resetEncounterRepository();
  });

  async function route(
    handler: (req: NextApiRequest, res: NextApiResponse) => unknown,
    url: string,
    init: RequestInit | undefined,
    query: Record<string, string>,
  ): Promise<Response> {
    _resetRateLimitBucketsForTests();
    const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
      method: (init?.method ?? 'GET') as RequestMethod,
      url,
      query,
      headers: {
        host: '127.0.0.1:3639',
        ...Object.fromEntries(
          Object.entries((init?.headers ?? {}) as Record<string, string>).map(
            ([key, value]) => [key.toLowerCase(), value],
          ),
        ),
      },
    });
    req.body = init?.body ? JSON.parse(String(init.body)) : undefined;
    await handler(req, res);
    const body: unknown = res._getJSONData();
    return {
      ok: res.statusCode < 400,
      status: res.statusCode,
      json: async () => body,
    } as Response;
  }

  it('creates the match, links the repository encounter and retries to the same link', async () => {
    readTokenMock.mockReturnValue({
      matchId: fixture.entry.matchId,
      playerId: fixture.host.playerId,
      wireToken: fixture.host.wireToken,
      displayName: 'Host',
    });
    const request = fixture.request;
    const calls: string[] = [];
    const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      calls.push(`${init?.method ?? 'GET'} ${url}`);
      if (url === '/api/multiplayer/matches') {
        const response = await post(
          JSON.parse(String(init?.body)),
          fixture.host,
        );
        return {
          ok: response.status < 400,
          status: response.status,
          json: async () => response.body,
        } as Response;
      }
      const match = /^\/api\/encounters(?:\/([^/]+))?(\/hosted-link)?$/.exec(
        url,
      );
      if (!match) throw new Error(`unrouted ${url}`);
      const [, id, hosted] = match;
      if (!id) return route(encountersHandler, url, init, {});
      return route(
        hosted ? hostedLinkHandler : encounterByIdHandler,
        url,
        init,
        { id: decodeURIComponent(id) },
      );
    }) as typeof fetch;
    const playerUnits = request.unitBootstrap.filter(
      (u) => u.side === 'player',
    );
    const contributions = request.coopCampaign.contributions.map(
      (entry, i) => ({
        playerId: fixture.contributors[i]?.playerId ?? `player-${i}`,
        role: i === 0 ? ('host' as const) : ('guest' as const),
        force: force(entry.forceId, [...entry.unitIds]),
        participation: entry.choice,
      }),
    );
    const identity = {
      campaignId: request.coopCampaign.campaignId,
      matchId: request.coopCampaign.sessionId,
      revision: 1,
    };
    const launchAdmission = {
      snapshot: {
        ...identity,
        catalog: readyCanonicalCatalog(playerUnits.map((u) => u.unitRef)),
      },
      expected: identity,
      selectedUnits: playerUnits.map((u) => unit(u.unitId, u.unitRef)),
      mission: { ...request.coopCampaign, fetchImpl },
    };
    const encounter: IEncounter = {
      ...BASE,
      campaignMeta: {
        campaignId: request.coopCampaign.campaignId,
        contractId: 'contract-1',
        scenarioId: request.coopCampaign.missionId,
      },
    };
    const progress: ICoopMissionLaunchProgress = {};

    const first = await launchCoopMission(
      encounter,
      contributions,
      undefined,
      launchAdmission,
      progress,
    );
    if (!first.ok) throw new Error(first.error);
    expect(first.gameSessionId).toBe(first.missionMatchId);
    expect(calls).not.toContainEqual(expect.stringMatching(/\/launch$/));
    const stored = await (
      await fetchImpl(`/api/encounters/${first.encounterId}`)
    ).json();
    expect(stored).toMatchObject({
      encounter: {
        id: first.encounterId,
        status: EncounterStatus.Launched,
        gameSessionId: first.missionMatchId,
      },
    });

    // A fresh attempt with the same receipt (the page retried) re-links nothing.
    const retry = await launchCoopMission(
      encounter,
      contributions,
      undefined,
      launchAdmission,
      progress,
    );
    if (!retry.ok) throw new Error(retry.error);
    expect(retry).toMatchObject({
      encounterId: first.encounterId,
      gameSessionId: first.missionMatchId,
      missionMatchId: first.missionMatchId,
    });
  });

  it('rejoins a started mission after a failed local link and a page reload', async () => {
    readTokenMock.mockReturnValue({
      matchId: fixture.entry.matchId,
      playerId: fixture.host.playerId,
      wireToken: fixture.host.wireToken,
      displayName: 'Host',
    });
    let linkFailures = 1;
    const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === '/api/multiplayer/matches') {
        const response = await post(
          JSON.parse(String(init?.body)),
          fixture.host,
        );
        return {
          ok: response.status < 400,
          status: response.status,
          json: async () => response.body,
        } as Response;
      }
      const matchId = /^\/api\/multiplayer\/matches\/([^/]+)$/.exec(url)?.[1];
      if (matchId)
        return route(matchByIdHandler, url, init, {
          id: decodeURIComponent(matchId),
        });
      const [, id, hosted] =
        /^\/api\/encounters(?:\/([^/]+))?(\/hosted-link)?$/.exec(url) ?? [];
      if (hosted && linkFailures-- > 0) throw new TypeError('network down');
      if (!id) return route(encountersHandler, url, init, {});
      return route(
        hosted ? hostedLinkHandler : encounterByIdHandler,
        url,
        init,
        { id: decodeURIComponent(id) },
      );
    }) as typeof fetch;
    // Each call reads the campaign's current head, as the page does.
    const attempt = () => {
      const request = missionRequest(fixture.entry);
      const playerUnits = request.unitBootstrap;
      const identity = {
        campaignId: request.coopCampaign.campaignId,
        matchId: request.coopCampaign.sessionId,
        revision: 1,
      };
      return launchCoopMission(
        {
          ...BASE,
          campaignMeta: {
            campaignId: request.coopCampaign.campaignId,
            contractId: 'contract-1',
            scenarioId: request.coopCampaign.missionId,
          },
        },
        request.coopCampaign.contributions.map((entry, i) => ({
          playerId: fixture.contributors[i]?.playerId ?? `player-${i}`,
          role: i === 0 ? ('host' as const) : ('guest' as const),
          force: force(entry.forceId, [...entry.unitIds]),
          participation: entry.choice,
        })),
        undefined,
        {
          snapshot: {
            ...identity,
            catalog: readyCanonicalCatalog(playerUnits.map((u) => u.unitRef)),
          },
          expected: identity,
          selectedUnits: playerUnits.map((u) => unit(u.unitId, u.unitRef)),
          mission: { ...request.coopCampaign, fetchImpl },
        },
        {},
      );
    };
    const startedHead = missionRequest(fixture.entry).coopCampaign.expectedHead;

    expect(await attempt()).toMatchObject({ ok: false, retryable: true });
    // Starting the mission moved the campaign head on.
    expect(missionRequest(fixture.entry).coopCampaign.expectedHead).not.toEqual(
      startedHead,
    );

    const retry = await attempt();
    if (!retry.ok) throw new Error(retry.error);
    expect(retry.gameSessionId).toBe(retry.missionMatchId);
  });
});
