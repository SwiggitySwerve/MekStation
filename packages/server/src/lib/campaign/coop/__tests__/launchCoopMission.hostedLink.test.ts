/**
 * The browser co-op launch links the repository encounter to the accepted
 * hosted match instead of minting a second local session
 * (complete-encounters-without-page 4.1).
 */
import type { NextApiRequest, NextApiResponse } from 'next';

import { createMocks, type RequestMethod } from 'node-mocks-http';

import type { IContractBattle } from '@/types/campaign/ContractBattle';
import type { IForce } from '@/types/campaign/Force';

import { _resetRateLimitBucketsForTests } from '@/lib/api/security';
import { ALREADY_FOUGHT } from '@/lib/campaign/contracts/contractBattles';
import { readCoopCampaignToken } from '@/lib/campaign/coop/coopCampaignAuthTokenStore';
import {
  type CoopMissionLaunchOperation,
  runCoopMissionLaunch,
} from '@/lib/campaign/coop/coopMissionLaunchAttempt';
import {
  launchCoopMission,
  prepareCoopMissionLaunch,
  type ICoopMissionLaunchProgress,
} from '@/lib/campaign/coop/launchCoopMission';
import { readyCanonicalCatalog } from '@/lib/campaign/readiness/canonicalCatalogAdmission';
import { missionRequest } from '@/lib/multiplayer/server/__tests__/coopMissionCreate.fixture';
import {
  openRouteFixture,
  post,
} from '@/lib/multiplayer/server/__tests__/coopMissionCreate.harness';
import { getMatchHostRegistry } from '@/lib/multiplayer/server/MatchHostRegistry';
import encounterByIdHandler from '@/pages/api/encounters/[id]';
import hostedLinkHandler from '@/pages/api/encounters/[id]/hosted-link';
import encountersHandler from '@/pages/api/encounters/index';
import matchByIdHandler from '@/pages/api/multiplayer/matches/[id]';
import {
  getEncounterRepository,
  resetEncounterRepository,
} from '@/services/encounter/EncounterRepository';
import { resetEncounterService } from '@/services/encounter/EncounterService';
import { getSQLiteService } from '@/services/persistence/SQLiteService';
import { createCampaign } from '@/types/campaign/Campaign';
import { ForceRole, FormationLevel } from '@/types/campaign/enums';
import { MissionStatus } from '@/types/campaign/enums/MissionStatus';
import { createContract } from '@/types/campaign/Mission';
import {
  EncounterStatus,
  TerrainPreset,
  VictoryConditionType,
  type IEncounter,
} from '@/types/encounter';
import { GameSide } from '@/types/gameplay/GameSessionInterfaces';
import { nowIso } from '@/types/multiplayer/Protocol';

import { coopLaunchInputs } from './coopLaunchInputs.test-helpers';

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
      'GET /api/encounters/repo-enc-1',
      'PATCH /api/encounters/repo-enc-1',
      'POST /api/encounters/repo-enc-1/hosted-link',
      'GET /api/encounters/repo-enc-1',
    ]);
    expect(calls[1].body).toMatchObject({ hostedMatchId: 'coop-shared-1' });
    const linkCall = calls[4];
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

  /** The real routes for the match create and the encounter calls. */
  async function dispatch(
    url: string,
    init: RequestInit | undefined,
    beforeLink?: () => void,
  ): Promise<Response> {
    if (url === '/api/multiplayer/matches') {
      const response = await post(JSON.parse(String(init?.body)), fixture.host);
      return {
        ok: response.status < 400,
        status: response.status,
        json: async () => response.body,
      } as Response;
    }
    const match = /^\/api\/encounters(?:\/([^/]+))?(\/hosted-link)?$/.exec(url);
    if (!match) throw new Error(`unrouted ${url}`);
    const [, id, hosted] = match;
    if (hosted) beforeLink?.();
    if (!id) return route(encountersHandler, url, init, {});
    return route(hosted ? hostedLinkHandler : encounterByIdHandler, url, init, {
      id: decodeURIComponent(id),
    });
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
      return dispatch(url, init);
    }) as typeof fetch;
    const { contributions, admission: launchAdmission } = coopLaunchInputs({
      request,
      playerUnits: request.unitBootstrap.filter((u) => u.side === 'player'),
      contributors: fixture.contributors,
      makeForce: force,
      fetchImpl,
    });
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

  /**
   * The real routes behind the global fetch. `failLinks` link requests never
   * reach the server.
   */
  async function withRoutes(
    failLinks: number,
    run: (fetchImpl: typeof fetch) => Promise<void>,
  ): Promise<void> {
    readTokenMock.mockReturnValue({
      matchId: fixture.entry.matchId,
      playerId: fixture.host.playerId,
      wireToken: fixture.host.wireToken,
      displayName: 'Host',
    });
    const catalogFetch = globalThis.fetch;
    let linkFailures = failLinks;
    const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.startsWith('/data/')) return catalogFetch(input, init);
      const matchId = /^\/api\/multiplayer\/matches\/([^/]+)$/.exec(url)?.[1];
      if (matchId)
        return route(matchByIdHandler, url, init, {
          id: decodeURIComponent(matchId),
        });
      return dispatch(url, init, () => {
        if (linkFailures-- > 0) throw new TypeError('network down');
      });
    }) as typeof fetch;
    globalThis.fetch = fetchImpl;
    try {
      await run(fetchImpl);
    } finally {
      globalThis.fetch = catalogFetch;
    }
  }

  const launchEncounterFor = (scenarioId: string): IEncounter => ({
    ...BASE,
    campaignMeta: {
      campaignId: fixture.request.coopCampaign.campaignId,
      contractId: 'contract-1',
      scenarioId,
    },
  });

  /** What the page sends for the mission, the same at each call. */
  function missionLaunch(
    fetchImpl: typeof fetch,
    encounter = launchEncounterFor('scenario-a'),
  ): CoopMissionLaunchOperation {
    const request = missionRequest(fixture.entry);
    const { contributions, admission: launchAdmission } = coopLaunchInputs({
      request,
      playerUnits: request.unitBootstrap,
      contributors: fixture.contributors,
      makeForce: force,
      fetchImpl,
    });
    const progress: ICoopMissionLaunchProgress = {};
    return () =>
      launchCoopMission(
        encounter,
        contributions,
        undefined,
        launchAdmission,
        progress,
      );
  }

  /** The page's first launch of the mission, as far as its link gets. */
  const startMission = (...asked: Parameters<typeof missionLaunch>) =>
    missionLaunch(...asked)();

  /** Ends the battle with a result, as the game master's concession does. */
  async function concede(matchId: string): Promise<void> {
    const { playerId } = fixture.host;
    await getMatchHostRegistry()
      .get(matchId)
      ?.handleIntent(
        {
          kind: 'Intent',
          matchId,
          ts: nowIso(),
          playerId,
          intentId: 'concede',
          intent: { kind: 'Concede', side: GameSide.Player },
        },
        'host-connection',
        playerId,
      );
    expect((await fixture.store.getMatchMeta(matchId)).status).toBe(
      'completed',
    );
  }

  /**
   * The page after a reload. It holds no receipt, and a started match needs
   * no picks and no roster, so none are given.
   */
  async function reloadedLaunch(
    scenarioId = 'scenario-a',
    battleIds: readonly string[] = [],
    /** Battles the contract counts, and results that wait on the page. */
    {
      counted = [],
      waiting = [],
      scenarioIds = [],
      linked = {},
    }: {
      /** The encounters of the mission, the newest first. */
      readonly scenarioIds?: readonly string[];
      /** What each battle holds of its encounters. */
      readonly linked?: Readonly<Record<string, Partial<IContractBattle>>>;
      readonly counted?: readonly string[];
      readonly waiting?: readonly { readonly scenarioId: string }[];
    } = {},
  ) {
    const { campaignId, sessionId, missionId } = fixture.request.coopCampaign;
    const mission = createContract({
      id: missionId,
      name: 'Border Raid',
      employerId: 'davion',
      targetId: 'liao',
      status: MissionStatus.ACTIVE,
    });
    const operation = await prepareCoopMissionLaunch({
      campaign: {
        ...createCampaign('Reloaded', 'mercenary'),
        id: campaignId,
        missions: new Map([
          [
            missionId,
            {
              ...mission,
              lifecycle: {
                termDays: 90,
                results: counted.map((id) => ({
                  matchId: id,
                  appliedOn: '3025-01-05T12:00:00.000Z',
                  result: 'victory' as const,
                })),
                installments: { paidThrough: 0, creditedCents: 0 },
              },
              scenarioIds,
              battles: battleIds.map((id) => ({
                ...linked[id],
                id,
                name: id,
                dueOn: '3025-02-01',
              })),
            },
          ],
        ]),
      },
      missionKey: missionId,
      matchId: sessionId,
      encounter: launchEncounterFor(scenarioId),
      contributions: [],
      selectedUnits: [],
      roster: { units: [], pilots: [] },
      waitingResults: () => waiting,
      beforeLaunch: () => undefined,
      launch: launchCoopMission,
    });
    return operation();
  }

  const encounterRows = () => getEncounterRepository().getAllEncounters();

  it.each([
    ['nothing was changed', 'as before'],
    ['the host chose something else', 'changed'],
  ])(
    'has one battle after a lost answer when %s',
    async (_name, secondRequest) => {
      await withRoutes(0, async (fetchImpl) => {
        let lost = true;
        // The server creates the match, and its answer never arrives.
        const unreliable = (async (input: RequestInfo | URL, init) => {
          const response = await fetchImpl(input, init);
          if (String(input) === '/api/multiplayer/matches' && lost) {
            lost = false;
            throw new TypeError('network down');
          }
          return response;
        }) as typeof fetch;
        const prepare = jest
          .fn<Promise<CoopMissionLaunchOperation>, []>()
          .mockResolvedValueOnce(missionLaunch(unreliable))
          .mockImplementation(async () => () => reloadedLaunch());
        const attempt = (request: string) =>
          runCoopMissionLaunch({
            owner: fixture,
            key: ['mission'],
            request,
            prepare,
            checkpoint: async () => undefined,
            navigate: async () => true,
            setIsLaunching: () => undefined,
          });
        expect(await attempt('as before')).toMatchObject({ kind: 'failed' });
        expect(await attempt(secondRequest)).toEqual({ kind: 'complete' });
        // Another choice asks the server first; the same one is sent again.
        expect(prepare).toHaveBeenCalledTimes(
          secondRequest === 'changed' ? 2 : 1,
        );
        const battles = (await fixture.store.listMatches()).filter(
          (row) => row.coopMission,
        );
        expect(battles).toHaveLength(1);
        expect(encounterRows()).toEqual([
          expect.objectContaining({ gameSessionId: battles[0]!.matchId }),
        ]);
      });
    },
  );

  it('opens the started match after a failed link and a page reload', async () => {
    await withRoutes(1, async (fetchImpl) => {
      expect(await startMission(fetchImpl)).toMatchObject({
        ok: false,
        retryable: true,
      });

      const reloaded = await reloadedLaunch();

      if (!reloaded.ok) throw new Error(reloaded.error);
      expect(reloaded.gameSessionId).toBe(reloaded.missionMatchId);
      expect(encounterRows()).toEqual([
        expect.objectContaining({
          id: reloaded.encounterId,
          status: EncounterStatus.Launched,
          gameSessionId: reloaded.missionMatchId,
        }),
      ]);
    });
  });

  const missionGoal = {
    type: VictoryConditionType.Mission,
    mission: { kind: 'base', attacker: 'player' },
  } as const;
  const limit = { type: VictoryConditionType.TurnLimit, turnLimit: 15 };
  const custom = {
    type: VictoryConditionType.Custom,
    description: 'Hold the gate.',
  };
  const empty = { ...custom, description: '' };

  it.each<[string, IEncounter['victoryConditions']]>([
    ['a custom objective', [custom]],
    ['an empty custom objective', [empty]],
    ['a mission', [missionGoal, limit]],
    ['a mission with a custom objective', [missionGoal, custom, limit]],
    ['a mission with an empty custom objective', [missionGoal, empty, limit]],
  ])(
    'restores %s after a failed link and reload',
    async (_name, victoryConditions) => {
      await withRoutes(1, async (fetchImpl) => {
        const first = await startMission(fetchImpl, {
          ...launchEncounterFor('scenario-a'),
          victoryConditions,
        });
        expect(first).toMatchObject({ ok: false, retryable: true });
        const [pending] = encounterRows();
        const [started] = (await fixture.store.listMatches()).filter(
          (row) => row.coopMission,
        );

        // The reloaded page has no objective. Recover it from the accepted match.
        expect(await reloadedLaunch()).toMatchObject({
          ok: true,
          encounterId: pending.id,
          gameSessionId: started.matchId,
        });
        expect(encounterRows()).toEqual([
          expect.objectContaining({
            id: pending.id,
            gameSessionId: started.matchId,
            victoryConditions,
          }),
        ]);
      });
    },
  );

  it('refuses a match that ended before it was ever linked', async () => {
    await withRoutes(1, async (fetchImpl) => {
      await startMission(fetchImpl);
      const [match] = (await fixture.store.listMatches()).filter(
        (row) => row.coopMission,
      );
      await concede(match.matchId);
      const before = encounterRows();

      expect(await reloadedLaunch()).toEqual({
        ok: false,
        retryable: false,
        error:
          "This mission's battle has already ended. Its result is on the campaign, or will be when you open the campaign again.",
      });
      expect(encounterRows()).toEqual(before);
    });
  });

  it('opens the linked encounter of a match that has ended', async () => {
    await withRoutes(0, async (fetchImpl) => {
      const first = await startMission(fetchImpl);
      if (!first.ok) throw new Error(first.error);
      await concede(first.missionMatchId ?? '');

      expect(await reloadedLaunch()).toMatchObject({
        ok: true,
        encounterId: first.encounterId,
        gameSessionId: first.missionMatchId,
      });
    });
  });

  it('opens a new battle when the last one was closed without a result', async () => {
    await withRoutes(0, async (fetchImpl) => {
      const first = await startMission(fetchImpl);
      if (!first.ok) throw new Error(first.error);
      await getMatchHostRegistry().closeMatch(first.missionMatchId ?? '');

      const again = await startMission(fetchImpl);
      if (!again.ok) throw new Error(again.error);
      expect(again.missionMatchId).not.toBe(first.missionMatchId);
      expect(again.encounterId).not.toBe(first.encounterId);
      // The page that lost its receipt finds the new battle, not the closed one.
      expect(await reloadedLaunch()).toMatchObject({
        ok: true,
        encounterId: again.encounterId,
        gameSessionId: again.missionMatchId,
      });
    });
  });

  it('opens a started contract battle only when that battle is picked', async () => {
    const battles = ['battle-a', 'battle-b'];
    await withRoutes(1, async (fetchImpl) => {
      await startMission(fetchImpl, launchEncounterFor('battle-a'));
      const before = encounterRows();

      expect(await reloadedLaunch('battle-b', battles)).toEqual({
        ok: false,
        retryable: false,
        error:
          'Another battle of this contract has already started. Finish it first.',
      });
      expect(encounterRows()).toEqual(before);
      expect(before[0]?.status).not.toBe(EncounterStatus.Launched);

      expect(await reloadedLaunch('battle-a', battles)).toMatchObject({
        ok: true,
        encounterId: before[0]?.id,
      });
    });
  });

  it('opens a battle that runs since before another one was counted', async () => {
    const battles = ['battle-a', 'battle-b'];
    const counted = ['fought-alone'];
    await withRoutes(1, async (fetchImpl) => {
      await startMission(fetchImpl, launchEncounterFor('battle-a'));
      const [running] = (await fixture.store.listMatches()).filter(
        (row) => row.coopMission,
      );

      // The other battle is a launch of its own; nobody is sent to it here.
      expect(
        await reloadedLaunch('battle-b', battles, { counted }),
      ).toMatchObject({ compositionRejection: 'no-contributions' });
      expect(
        await reloadedLaunch('battle-a', battles, { counted }),
      ).toMatchObject({ ok: true, gameSessionId: running.matchId });
    });
  });

  describe('with encounters saved on the mission', () => {
    const LAUNCHES = { compositionRejection: 'no-contributions' };
    const battles = ['battle-a', 'battle-b'];

    it('launches a battle while the encounter of another one is running', async () => {
      await withRoutes(0, async (fetchImpl) => {
        const a = await startMission(fetchImpl, launchEncounterFor('battle-a'));
        if (!a.ok || !a.encounterId) throw new Error('not launched');
        const { encounterId } = a;
        const mission = {
          counted: ['fought-alone'],
          scenarioIds: ['solo-b', encounterId],
          linked: {
            'battle-a': { encounterId },
            'battle-b': { encounterId: 'solo-b' },
          },
        };
        expect(
          await reloadedLaunch('battle-b', battles, mission),
        ).toMatchObject(LAUNCHES);
        expect(
          await reloadedLaunch('battle-a', battles, mission),
        ).toMatchObject({ ok: true, encounterId });
        // Neither is it an engagement of the player's own.
        expect(
          await reloadedLaunch('mission-1', [], {
            counted: ['fought-alone'],
          }),
        ).toMatchObject({ ok: true, gameSessionId: a.missionMatchId });
      });
    });

    it.each([
      ['its own', { encounterId: 'solo-a' }],
      ['replaced', { encounterId: 'new', replacedEncounterIds: ['solo-a'] }],
    ])(
      'opens no single-player encounter that was begun (%s) as the hosted battle',
      async (_how, link) => {
        getEncounterRepository().createEncounter({ id: 'solo-a', name: 'A' });
        getSQLiteService()
          .getDatabase()
          .prepare(
            "UPDATE encounters SET status = 'launched', game_session_id = 'alone' WHERE id = 'solo-a'",
          )
          .run();
        await withRoutes(0, async () => {
          expect(
            await reloadedLaunch('battle-a', battles, {
              scenarioIds: ['solo-a'],
              linked: { 'battle-a': link },
            }),
          ).toMatchObject(LAUNCHES);
          expect(
            await reloadedLaunch('mission-1', [], { scenarioIds: ['solo-a'] }),
          ).toMatchObject(LAUNCHES);
        });
      },
    );

    it('opens no encounter whose match was closed under an earlier number', async () => {
      await withRoutes(0, async (fetchImpl) => {
        const a = await startMission(fetchImpl, launchEncounterFor('battle-a'));
        if (!a.ok || !a.encounterId) throw new Error('not launched');
        await getMatchHostRegistry().closeMatch(a.missionMatchId ?? '');
        expect(
          await reloadedLaunch('battle-a', battles, {
            counted: ['fought-alone'],
            scenarioIds: [a.encounterId],
            linked: { 'battle-a': { encounterId: a.encounterId } },
          }),
        ).toMatchObject(LAUNCHES);
      });
    });
  });

  it('opens an engagement that runs since before another one was counted', async () => {
    await withRoutes(1, async (fetchImpl) => {
      await startMission(fetchImpl, launchEncounterFor('mission-1'));
      const [running] = (await fixture.store.listMatches()).filter(
        (row) => row.coopMission,
      );
      expect(
        await reloadedLaunch('mission-1', [], { counted: ['fought-alone'] }),
      ).toMatchObject({ ok: true, gameSessionId: running.matchId });
    });
  });

  it('launches no battle whose result waits on the page, but opens one that runs', async () => {
    const battles = ['battle-a', 'battle-b'];
    const waiting = [{ scenarioId: 'battle-a' }];
    await withRoutes(1, async (fetchImpl) => {
      await expect(
        reloadedLaunch('battle-a', battles, { waiting }),
      ).rejects.toThrow(ALREADY_FOUGHT);
      expect(
        await reloadedLaunch('battle-b', battles, { waiting }),
      ).toMatchObject({ compositionRejection: 'no-contributions' });

      await startMission(fetchImpl, launchEncounterFor('battle-a'));
      expect(
        await reloadedLaunch('battle-a', battles, { waiting }),
      ).toMatchObject({ ok: true });
    });
  });

  it('stops when it cannot read whether the mission already started', async () => {
    await withRoutes(0, async () => {
      const routed = globalThis.fetch;
      globalThis.fetch = (async () =>
        ({ ok: false, status: 500 }) as Response) as typeof fetch;
      try {
        await expect(reloadedLaunch()).rejects.toThrow(
          'Could not read whether this mission already started. Try again.',
        );
      } finally {
        globalThis.fetch = routed;
      }
    });
  });
});
