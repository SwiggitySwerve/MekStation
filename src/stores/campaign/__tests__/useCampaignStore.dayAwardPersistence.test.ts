/**
 * The auto-award grants of a day reach the server only once the day stands.
 *
 * The awards processor and the pilot routes are real, over `PilotService` and
 * `PilotRepository` on an in-memory SQLite database. Only the campaign save
 * endpoint is stubbed.
 */

import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IPilot } from '@/types/pilot';

import {
  DayPhase,
  getDayPipeline,
  type IDayProcessor,
} from '@/lib/campaign/dayPipeline';
import { createAutoAwardsProcessor } from '@/lib/campaign/processors';
import { loadStarMap } from '@/lib/starmap/starMap';
import pilotByIdHandler from '@/pages/api/pilots/[id]';
import pilotsHandler from '@/pages/api/pilots/index';
import {
  callPilotHandler,
  jsonResponse,
  serverPilot,
} from '@/stores/__tests__/heldPilotRequests.test-helpers';
import { campaignDayStores } from '@/stores/campaign/campaignDayStores';
import { useAwardNoticeStore } from '@/stores/campaign/useAwardNoticeStore';
import { usePilotStore } from '@/stores/usePilotStore';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';

import { buildDayWorld, resetDayWorld } from './campaignDayWorld.test-helpers';

// A month start draws contract offers, which need the map.
beforeAll(loadStarMap);

const autoAwardsProcessor = createAutoAwardsProcessor(campaignDayStores);

jest.mock('@/components/shared/Toast', () => ({ toast: jest.fn() }));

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
  resetDayWorld();
  useAwardNoticeStore.setState({ notices: [] });
}

/**
 * A single-player campaign on the first of a month, whose one pilot
 * qualifies for a monthly kill award, with only the real awards processor
 * (and `extra`) registered.
 */
async function buildWorld(extra: readonly IDayProcessor[] = []) {
  const { store, pilotId } = await buildDayWorld('single', {
    matchId: 'match-t6',
    date: FIRST_OF_MONTH,
    processor: autoAwardsProcessor,
    rosterEntry,
  });
  extra.forEach(getDayPipeline().register);
  // Installed after the world, whose own fetch holds pilot requests.
  const requests = stubApi();
  return { store, requests, pilotId };
}

const awardIds = (pilot: IPilot | null | undefined): string[] =>
  (pilot?.awards ?? []).map((a) => a.awardId);

describe('T6 auto-award persistence follows the day', () => {
  beforeEach(resetWorld);
  afterEach(resetWorld);

  it('a day that fails after the awards processor sends no award PUT, and the award does not come back', async () => {
    const { store, requests, pilotId } = await buildWorld([throwing]);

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
    const { store, requests, pilotId } = await buildWorld();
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
    const { store, requests, pilotId } = await buildWorld();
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
