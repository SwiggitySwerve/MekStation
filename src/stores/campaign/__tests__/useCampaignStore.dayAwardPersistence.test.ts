/**
 * T6: the auto-award grants of a day reach the server only once the day
 * stands.
 *
 * The awards processor writes the pilot vault inside the day pipeline. Its
 * REST PUT (`updatePilot`, then `reloadPilotsAfterMutation`) used to go out
 * from inside the pipeline as well, so a day that then failed - a later
 * processor threw, or the save was refused - was rolled back in memory while
 * the server kept the award, and the PUT's own reload brought it back into
 * the vault for a day that never happened.
 *
 * The processor here is the real one. Pilot requests go to the real
 * Pages Router handlers (`src/pages/api/pilots/index.ts`,
 * `src/pages/api/pilots/[id].ts`) over the real `PilotService` /
 * `PilotRepository` on an in-memory SQLite database, so a field the
 * repository does not store is dropped exactly as the running app drops
 * it. Only the campaign save endpoint is stubbed.
 */

import type { NextApiRequest, NextApiResponse } from 'next';

import { createMocks, type RequestMethod } from 'node-mocks-http';

import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IPilot } from '@/types/pilot';

import {
  DayPhase,
  getDayPipeline,
  _resetDayPipeline,
  type IDayProcessor,
} from '@/lib/campaign/dayPipeline';
import {
  createAutoAwardsProcessor,
  registerBuiltinProcessors,
  _resetBuiltinRegistration,
} from '@/lib/campaign/processors';
import { loadStarMap } from '@/lib/starmap/starMap';
import pilotByIdHandler from '@/pages/api/pilots/[id]';
import pilotsHandler from '@/pages/api/pilots/index';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import {
  getPilotRepository,
  resetPilotRepository,
  resetPilotService,
} from '@/services/pilots';
import { campaignDayStores } from '@/stores/campaign/campaignDayStores';
import { useAwardNoticeStore } from '@/stores/campaign/useAwardNoticeStore';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import {
  resetCampaignStore,
  useCampaignStore as getCampaignStore,
} from '@/stores/campaign/useCampaignStore';
import { usePilotStore } from '@/stores/usePilotStore';
import { resetPilotRequestsForTests } from '@/stores/usePilotStore.api';
import { clientSafeStorage } from '@/stores/utils/clientSafeStorage';
import { createDefaultAutoAwardConfig } from '@/types/campaign/awards/autoAwardTypes';
import { CampaignPilotStatus } from '@/types/campaign/CampaignInterfaces.types';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';
import { PilotType } from '@/types/pilot/PilotInterfaces';

// A month start draws contract offers, which need the map.
beforeAll(loadStarMap);

const autoAwardsProcessor = createAutoAwardsProcessor(campaignDayStores);

jest.mock('@/components/shared/Toast', () => ({ toast: jest.fn() }));

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { toast } = require('@/components/shared/Toast') as {
  toast: jest.Mock;
};

const FIRST_OF_MONTH = new Date('3025-06-01T00:00:00Z');

const rosterEntry = (pilotId: string): ICampaignRosterEntry => ({
  pilotId,
  pilotName: 'Ace',
  status: CampaignPilotStatus.Active,
  wounds: 0,
  recoveryTime: 0,
  xp: 0,
  campaignXpEarned: 0,
  campaignKills: 10,
  campaignMissions: 0,
  hireDate: new Date('3020-01-01T00:00:00Z'),
  primaryRole: CampaignPersonnelRole.PILOT,
  rankIndex: 0,
});

/** Create the pilot through the real repository, as the app's POST does. */
function createVaultPilot(): string {
  const result = getPilotRepository().create({
    identity: { name: 'Ace' },
    type: PilotType.Persistent,
    skills: { gunnery: 4, piloting: 5 },
  });
  if (!result.success || !result.id) throw new Error(result.error);
  return result.id;
}

/** The pilot as SQLite holds it. */
const serverPilot = (pilotId: string): IPilot | null =>
  getPilotRepository().getById(pilotId);

function jsonResponse(status: number, body: unknown): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: status === 200 ? 'OK' : 'Error',
    json: async () => body,
  } as unknown as Response;
}

/** Run a real Pages Router pilot handler in-process. */
async function callPilotHandler(
  handler: (req: NextApiRequest, res: NextApiResponse) => unknown,
  method: string,
  query: Record<string, string>,
  body: string | undefined,
): Promise<Response> {
  const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
    method: method as RequestMethod,
    query,
    body: body ? (JSON.parse(body) as Record<string, unknown>) : undefined,
  });
  await handler(req, res);
  const raw = res._getData() as unknown;
  return jsonResponse(
    res._getStatusCode(),
    typeof raw === 'string' && raw.length > 0 ? JSON.parse(raw) : raw,
  );
}

/**
 * Route pilot requests to the real handlers; accept campaign saves.
 * Returns every request, in order, as `METHOD url`.
 */
function stubApi(): string[] {
  const requests: string[] = [];
  let campaignVersion = 0;
  global.fetch = jest.fn(
    async (url: unknown, init?: { method?: string; body?: string }) => {
      const method = (init?.method ?? 'GET').toUpperCase();
      const path = String(url);
      requests.push(`${method} ${path}`);
      if (path === '/api/pilots') {
        return callPilotHandler(pilotsHandler, method, {}, init?.body);
      }
      const pilotMatch = /^\/api\/pilots\/([^/]+)$/.exec(path);
      if (pilotMatch) {
        return callPilotHandler(
          pilotByIdHandler,
          method,
          { id: pilotMatch[1] },
          init?.body,
        );
      }
      if (path.startsWith('/api/campaigns/') && method === 'PUT') {
        const body = JSON.parse(init?.body ?? '{}') as {
          envelope: Record<string, unknown>;
        };
        campaignVersion += 1;
        return jsonResponse(200, {
          ...body.envelope,
          version: campaignVersion,
        });
      }
      return jsonResponse(404, {});
    },
  ) as unknown as typeof fetch;
  return requests;
}

/** Let every fire-and-forget PUT and its reload settle. */
async function settle(): Promise<void> {
  for (let i = 0; i < 10; i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
}

const throwing: IDayProcessor = {
  id: 't6-after-awards',
  phase: DayPhase.EVENTS,
  displayName: 'T6 after awards',
  process() {
    throw new Error('later processor exploded');
  },
};

function resetWorld(): void {
  jest.restoreAllMocks();
  resetCampaignStore();
  _resetDayPipeline();
  _resetBuiltinRegistration();
  useCampaignRosterStore.setState({ campaignId: null, units: [], pilots: [] });
  usePilotStore.setState({ pilots: [], error: null });
  resetPilotService();
  resetPilotRepository();
  resetSQLiteService();
  clientSafeStorage.removeItem('campaign-store');
  resetPilotRequestsForTests();
  toast.mockClear();
  useAwardNoticeStore.setState({ notices: [] });
}

/**
 * A single-player campaign on the first of a month, whose one pilot
 * qualifies for a monthly kill award, with only the real awards processor
 * (and `extra`) registered.
 */
function buildWorld(extra: readonly IDayProcessor[] = []) {
  getSQLiteService({ path: ':memory:' }).initialize();
  const pilotId = createVaultPilot();
  const requests = stubApi();
  const store = getCampaignStore();
  store.getState().createCampaign('T6 Awards Co.', 'mercenary');
  const campaign = store.getState().campaign!;
  store.setState({
    campaign: {
      ...campaign,
      currentDate: FIRST_OF_MONTH,
      options: {
        ...campaign.options,
        automaticAwards: true,
        autoAwardConfig: createDefaultAutoAwardConfig(),
      },
    },
  });
  useCampaignRosterStore.getState().initRoster(campaign.id);
  useCampaignRosterStore.getState().addPilot(rosterEntry(pilotId));
  usePilotStore.setState({ pilots: [serverPilot(pilotId)!] });
  registerBuiltinProcessors(campaignDayStores);
  const pipeline = getDayPipeline();
  pipeline.getProcessors().forEach((p) => pipeline.unregister(p.id));
  [autoAwardsProcessor, ...extra].forEach(pipeline.register);
  requests.length = 0;
  toast.mockClear();
  return { store, requests, pilotId };
}

const awardIds = (pilot: IPilot | null | undefined): string[] =>
  (pilot?.awards ?? []).map((a) => a.awardId);

describe('T6 auto-award persistence follows the day', () => {
  beforeEach(resetWorld);
  afterEach(resetWorld);

  it('a day that fails after the awards processor sends no award PUT, and the award does not come back', async () => {
    const { store, requests, pilotId } = buildWorld([throwing]);

    const report = store.getState().advanceDay();
    await settle();

    expect(report).toBeNull();
    expect(requests.filter((r) => r.startsWith('PUT /api/pilots/'))).toEqual(
      [],
    );
    expect(awardIds(serverPilot(pilotId))).toEqual([]);
    expect(awardIds(usePilotStore.getState().pilots[0])).toEqual([]);
    expect(useAwardNoticeStore.getState().notices).toEqual([]);
    expect(store.getState().campaign!.currentDate.toISOString()).toBe(
      FIRST_OF_MONTH.toISOString(),
    );
  });

  it('a day that stands sends the award PUT after its save, and the award survives the reload', async () => {
    const { store, requests, pilotId } = buildWorld();
    const original = store.getState().saveCampaign;
    let putsBeforeSave = -1;
    const save = jest.fn(() => {
      putsBeforeSave = requests.filter((r) =>
        r.startsWith('PUT /api/pilots/'),
      ).length;
      return original();
    });
    store.setState({ saveCampaign: save });

    const report = store.getState().advanceDay();
    await settle();

    expect(report).not.toBeNull();
    expect(save).toHaveBeenCalledTimes(1);
    expect(putsBeforeSave).toBe(0);
    expect(useAwardNoticeStore.getState().notices).toContainEqual(
      expect.objectContaining({ awardId: 'first-blood' }),
    );
    expect(requests.filter((r) => r.startsWith('PUT /api/pilots/'))).toEqual([
      `PUT /api/pilots/${pilotId}`,
    ]);
    expect(awardIds(serverPilot(pilotId))).toContain('first-blood');
    expect(awardIds(usePilotStore.getState().pilots[0])).toContain(
      'first-blood',
    );
  });

  it('the next month does not grant a non-repeatable award the server already holds', async () => {
    const { store, requests, pilotId } = buildWorld();
    store.getState().advanceDay();
    await settle();
    const granted = serverPilot(pilotId)?.awards ?? [];
    expect(granted.filter((a) => a.awardId === 'first-blood')).toHaveLength(1);

    const campaign = store.getState().campaign!;
    store.setState({
      campaign: { ...campaign, currentDate: new Date('3025-07-01T00:00:00Z') },
    });
    requests.length = 0;
    const report = store.getState().advanceDay();
    await settle();

    expect(report).not.toBeNull();
    expect(requests.filter((r) => r.startsWith('PUT /api/pilots/'))).toEqual(
      [],
    );
    expect(serverPilot(pilotId)?.awards).toEqual(granted);
    expect(usePilotStore.getState().pilots[0].awards).toEqual(granted);
  });
});
