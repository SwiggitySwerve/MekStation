/**
 * A contract battle settled without playing it, from the Missions page card to
 * the campaign: real launch, real engine, real API handlers, real store.
 */
import '@/lib/p2p/localBattleHost';
import 'fake-indexeddb/auto';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { IDBFactory } from 'fake-indexeddb';
import { createMocks, type RequestMethod } from 'node-mocks-http';
import { deserialize, serialize } from 'node:v8';
import { useStore } from 'zustand';

import type { IContractBattle } from '@/types/campaign/ContractBattle';
import type { IContract } from '@/types/campaign/Mission';

import { ToastProvider } from '@/components/shared/Toast';
import { establishFastForwardCampaign } from '@/lib/campaign/fastForward/fastForwardBattleRules';
import { buildFastForwardFixture } from '@/lib/campaign/fastForward/fastForwardFixture';
import {
  createInProcessApiFetch,
  initializeInProcessApiDatabase,
} from '@/lib/campaign/fastForward/inProcessApiRouter';
import { matchLogStorage } from '@/lib/p2p/matchLogStorage';
import { ContractBattleList } from '@/pages-modules/gameplay/campaigns/ContractBattleList';
import campaignHandler from '@/pages/api/campaigns/[id]';
import battleRulesHandler from '@/pages/api/encounters/[id]/battle-rules';
import encountersHandler from '@/pages/api/encounters/index';
import forcesHandler from '@/pages/api/forces/index';
import pilotRecordsHandler from '@/pages/api/pilots/campaign-roster';
import pilotsHandler from '@/pages/api/pilots/index';
import { getPilotRepository } from '@/services/pilots/PilotRepository';
import { getCanonicalUnitService } from '@/services/units/CanonicalUnitService';
import { getNodeCanonicalUnitService } from '@/services/units/NodeCanonicalUnitService';
import { installCampaignPersistenceWiring } from '@/stores/campaign/campaignPersistenceWiring';
import { settleQueuedBattles } from '@/stores/campaign/settleQueuedBattles';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import { useCampaignStore } from '@/stores/campaign/useCampaignStore';
import { useGameplayStore } from '@/stores/useGameplayStore';
import { createHostCoopSession } from '@/types/campaign/CoopSession';
import { CombatRole } from '@/types/campaign/scenario/scenarioTypes';
import { PilotType } from '@/types/pilot';

import { resetWorld } from './fastForwardTestSupport';

const mockPush = jest.fn(async (_href: string) => true);
jest.mock('next/router', () => ({
  useRouter: () => ({ push: mockPush, query: {}, asPath: '/' }),
}));
// The fixture's units are stock designs with no stored copy.
jest.mock('@/lib/campaign/fetchAssignedDesign', () => ({
  fetchAssignedDesign: jest.fn(async () => ({ kind: 'unbound' })),
}));
jest.mock('@/lib/campaign/readiness/canonicalCatalogAdmission', () => {
  const actual = jest.requireActual<
    typeof import('@/lib/campaign/readiness/canonicalCatalogAdmission')
  >('@/lib/campaign/readiness/canonicalCatalogAdmission');
  return {
    ...actual,
    fetchCanonicalCatalogSnapshot: jest.fn(async () =>
      actual.readyCanonicalCatalog([
        'atlas-as7-d',
        'marauder-mad-3r',
        'hunchback-hbk-4g',
        'locust-lct-1v',
      ]),
    ),
  };
});

const originalClone = Object.getOwnPropertyDescriptor(
  globalThis,
  'structuredClone',
);
beforeAll(() => {
  if (!originalClone)
    Object.defineProperty(globalThis, 'structuredClone', {
      configurable: true,
      writable: true,
      value: <T,>(value: T): T => deserialize(serialize(value)) as T,
    });
});

const BATTLE: IContractBattle = {
  id: 'scn-settle',
  forceId: 'ff-team-force-1',
  role: CombatRole.FRONTLINE,
  enemy: 'Kurita',
  scenarioType: 'probe',
  conditions: {
    light: 'daylight',
    weather: 'clear',
    wind: 'none',
    gravity: 1,
    temperature: 20,
    atmosphere: 'standard',
  },
  strengthPercent: 100,
  offeredOn: '3025-06-12',
  dueOn: '3025-06-19',
};

/** The card as the Missions page draws it: from the live campaign. */
function Card({ campaignId, id }: { campaignId: string; id: string }) {
  const contract = useStore(useCampaignStore(), (state) =>
    state.campaign?.missions.get(id),
  );
  return (
    <ContractBattleList
      campaignId={campaignId}
      contract={contract as IContract}
    />
  );
}

async function respond(
  handler: typeof battleRulesHandler,
  method: RequestMethod,
  url: URL,
  id: string,
  body?: string,
  headers?: Record<string, string>,
): Promise<Response> {
  const { req, res } = createMocks({
    body: body ? JSON.parse(body) : undefined,
    method,
    headers: {
      host: 'localhost',
      ...Object.fromEntries(
        Object.entries(headers ?? {}).map(([name, value]) => [
          name.toLowerCase(),
          value,
        ]),
      ),
    },
    query: { id, ...Object.fromEntries(url.searchParams) },
  });
  await handler(req, res);
  return {
    ok: res._getStatusCode() < 300,
    status: res._getStatusCode(),
    headers: new Headers(),
    json: async () => res._getJSONData(),
  } as Response;
}

beforeEach(async () => {
  resetWorld();
  initializeInProcessApiDatabase();
  matchLogStorage.close();
  Object.defineProperty(globalThis, 'indexedDB', {
    configurable: true,
    writable: true,
    value: new IDBFactory(),
  });
  mockPush.mockClear();
  const disk = getNodeCanonicalUnitService();
  jest
    .spyOn(getCanonicalUnitService(), 'getById')
    .mockImplementation((id, options) => disk.getById(id, options));
  const api = createInProcessApiFetch();
  jest.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = new URL(String(input), 'http://localhost');
    const rules = /^\/api\/encounters\/([^/]+)\/battle-rules$/.exec(
      url.pathname,
    );
    if (rules) return respond(battleRulesHandler, 'GET', url, rules[1]);
    const saved = /^\/api\/campaigns\/([^/]+)$/.exec(url.pathname);
    if (saved)
      return respond(
        campaignHandler,
        (init?.method ?? 'GET') as RequestMethod,
        url,
        saved[1],
        init?.body ? String(init.body) : undefined,
        init?.headers as Record<string, string> | undefined,
      );
    // The lists the pre-battle page loads.
    const list = {
      '/api/encounters': encountersHandler,
      '/api/forces': forcesHandler,
      '/api/pilots': pilotsHandler,
    }[url.pathname];
    if (list && (init?.method ?? 'GET') === 'GET')
      return respond(list, 'GET', url, '');
    if (url.pathname === '/api/pilots/campaign-roster')
      return respond(pilotRecordsHandler, 'POST', url, '', String(init?.body));
    try {
      return await api(input, init);
    } catch (error) {
      // A route this battle does not need.
      return {
        ok: false,
        status: 404,
        headers: new Headers(),
        json: async () => ({ success: false, error: String(error) }),
      } as Response;
    }
  });
});

afterEach(async () => {
  await matchLogStorage.flushPendingWrites();
  matchLogStorage.close();
  jest.restoreAllMocks();
  resetWorld();
});

function seedCampaign(): { campaignId: string; contract: IContract } {
  const fixture = buildFastForwardFixture({
    useRoleBasedSalaries: false,
    combatTeamCount: 4,
  });
  const base = fixture.campaign.missions.get(fixture.contractId) as IContract;
  const contract: IContract = {
    ...base,
    battles: [BATTLE],
    lifecycleRulesVersion: 2,
    lifecycle: {
      termDays: 90,
      results: [],
      installments: { paidThrough: 0, creditedCents: 0 },
    },
  };
  const campaign = {
    ...fixture.campaign,
    missions: new Map([[contract.id, contract]]),
  };
  establishFastForwardCampaign(campaign);
  // The fixture's pilot ids are made up; a force slot needs a saved pilot.
  const saved = new Map(
    useCampaignRosterStore.getState().pilots.map(({ pilotId, pilotName }) => [
      pilotId,
      getPilotRepository().create({
        identity: { name: pilotName },
        type: PilotType.Persistent,
        skills: { gunnery: 4, piloting: 5 },
      }).id!,
    ]),
  );
  useCampaignRosterStore.setState(({ pilots, units }) => ({
    pilots: pilots.map((one) => ({
      ...one,
      pilotId: saved.get(one.pilotId)!,
    })),
    units: units.map((one) => ({ ...one, pilotId: saved.get(one.pilotId!) })),
  }));
  installCampaignPersistenceWiring();
  useCampaignStore().getState().switchCampaign(campaign);
  return { campaignId: campaign.id, contract };
}

it('takes a contract battle to a result the campaign records', async () => {
  const { campaignId, contract } = seedCampaign();
  await useCampaignPersistenceStore.getState().loadCampaign(campaignId);
  const before = useCampaignStore().getState().campaign!;
  expect(before.unitCombatStates?.['ff-roster-unit-1']).toBeUndefined();

  render(
    <ToastProvider>
      <Card campaignId={campaignId} id={contract.id} />
    </ToastProvider>,
  );
  fireEvent.click(screen.getByText('Settle Without Playing'));
  expect(screen.getByText(/The result is final/)).toBeInTheDocument();
  fireEvent.click(screen.getByTestId('contract-battle-settle-confirm'));

  await waitFor(() => expect(mockPush).toHaveBeenCalled(), {
    timeout: 60_000,
  });
  const session = useGameplayStore.getState().session!;
  expect(mockPush.mock.calls[0][0]).toContain(`/gameplay/games/${session.id}`);
  const pending = useCampaignStore().getState().pendingBattleOutcomes;
  expect(pending.map(({ matchId }) => matchId)).toEqual([session.id]);
  // The card now leads to the result, not to a second battle.
  expect(screen.queryByText('Settle Without Playing')).toBeNull();
  expect(screen.getByText('Review Result')).toBeInTheDocument();

  const outcome = pending[0];
  const own = outcome.unitDeltas.filter(({ side }) => side === 'player');
  await settleQueuedBattles();

  const after = useCampaignStore().getState().campaign!;
  const settled = after.missions.get(contract.id) as IContract;
  expect(settled.battles?.[0].matchId).toBe(session.id);
  expect(settled.lifecycle?.results.map(({ matchId }) => matchId)).toEqual([
    session.id,
  ]);
  const unit = after.unitCombatStates?.['ff-roster-unit-1'];
  const pilot = useCampaignRosterStore
    .getState()
    .pilots.find(({ pilotName }) => pilotName === 'Fixture Pilot 1');
  // Damage, spent ammunition, wounds and the contract score are the battle's.
  expect(unit?.currentArmorPerLocation).toEqual(own[0].armorRemaining);
  expect(unit?.ammoRemaining).toEqual(own[0].ammoRemaining);
  expect(pilot?.wounds).toBe(own[0].pilotState.wounds);
  expect(pilot?.campaignMissions).toBe(1);
  expect(useCampaignStore().getState().activityLog).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ about: { matchId: session.id } }),
    ]),
  );
  // Only the force assigned to the battle went.
  expect(own.map(({ unitRef }) => unitRef)).toEqual(['atlas-as7-d']);
}, 120_000);

it('says so when nobody in the assigned force can deploy', async () => {
  const { campaignId, contract } = seedCampaign();
  useCampaignRosterStore.setState(({ units }) => ({
    units: units.map((unit) => ({ ...unit, readiness: 'Destroyed' as const })),
  }));

  render(
    <ToastProvider>
      <Card campaignId={campaignId} id={contract.id} />
    </ToastProvider>,
  );
  fireEvent.click(screen.getByText('Settle Without Playing'));
  fireEvent.click(screen.getByTestId('contract-battle-settle-confirm'));

  expect(
    await screen.findByText(/Nobody in Fixture Patrol Team 1 can deploy\./),
  ).toBeInTheDocument();
  expect(mockPush).not.toHaveBeenCalled();
  expect(useCampaignStore().getState().pendingBattleOutcomes).toEqual([]);
});

it('is not offered in a co-op campaign', () => {
  const { campaignId, contract } = seedCampaign();
  useCampaignStore().setState(({ campaign }) => ({
    campaign: {
      ...campaign!,
      coopSession: createHostCoopSession('host', 'match'),
    },
  }));
  render(
    <ToastProvider>
      <Card campaignId={campaignId} id={contract.id} />
    </ToastProvider>,
  );
  expect(screen.getByText('Fight')).toBeInTheDocument();
  expect(screen.queryByText('Settle Without Playing')).toBeNull();
});
