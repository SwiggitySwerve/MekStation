/**
 * A contract battle settled without playing it, from the Missions page card to
 * the campaign: real launch, real engine, real API handlers, real store.
 */
import '@/lib/p2p/localBattleHost';
import 'fake-indexeddb/auto';
import {
  act,
  cleanup,
  configure,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
} from '@testing-library/react';
import { IDBFactory } from 'fake-indexeddb';
import { createMocks, type RequestMethod } from 'node-mocks-http';
import { deserialize, serialize } from 'node:v8';
import { useStore } from 'zustand';

import type {
  IContractBattle,
  IReinforcementResult,
} from '@/types/campaign/ContractBattle';
import type { IForce } from '@/types/campaign/Force';
import type { IContract } from '@/types/campaign/Mission';
import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';
import type { ICombatOutcome } from '@/types/combat/CombatOutcome';
import type { RecordedHouseRules } from '@/types/gameplay/HouseRules';

import { ToastProvider } from '@/components/shared/Toast';
import { MAX_WOUNDS } from '@/constants/PilotConstants';
import { subscribeToCombatOutcome } from '@/engine/combatOutcomeBus';
import { createPendingOutcomePublication } from '@/engine/combatOutcomeJournal';
import {
  recoverInteractiveSession,
  type InteractiveSession,
} from '@/engine/InteractiveSession';
import { establishFastForwardCampaign } from '@/lib/campaign/fastForward/fastForwardBattleRules';
import { buildFastForwardFixture } from '@/lib/campaign/fastForward/fastForwardFixture';
import {
  createInProcessApiFetch,
  initializeInProcessApiDatabase,
} from '@/lib/campaign/fastForward/inProcessApiRouter';
import { fetchAssignedDesign } from '@/lib/campaign/fetchAssignedDesign';
import { lifecycleRulesRequestHeaders } from '@/lib/campaign/persistence/lifecycleReaderGate';
import { matchLogStorage } from '@/lib/p2p/matchLogStorage';
import { useCampaignRouteLoader } from '@/pages-modules/gameplay/campaigns/campaignPageShell';
import { ContractBattleList } from '@/pages-modules/gameplay/campaigns/ContractBattleList';
import { CampaignSaveStatusCard } from '@/pages-modules/gameplay/campaigns/dashboard/CampaignSaveStatusCard';
import { prepareSoloMissionEncounter } from '@/pages-modules/gameplay/campaigns/missionLaunchPage.solo';
import {
  prepareContractBattleSettlement,
  readSettlementRoster,
  type SettlementLaunch,
} from '@/pages-modules/gameplay/campaigns/settleContractBattle';
import { prepareEncounterBattle } from '@/pages-modules/gameplay/encounters/prepareEncounterBattle';
import {
  launchPreBattle,
  usePreBattleLaunch,
} from '@/pages-modules/gameplay/encounters/usePreBattleLaunch';
import { useGameSessionLifecycle } from '@/pages-modules/gameplay/games/GameSessionPage.lifecycle';
import { persistEncounterFromSession } from '@/pages-modules/gameplay/games/persistEncounterFromSession';
import { findUnfinishedBattles } from '@/pages-modules/gameplay/games/unfinishedBattles';
import campaignHandler from '@/pages/api/campaigns/[id]';
import battleRulesHandler from '@/pages/api/encounters/[id]/battle-rules';
import encountersHandler from '@/pages/api/encounters/index';
import forcesHandler from '@/pages/api/forces/index';
import pilotRecordsHandler from '@/pages/api/pilots/campaign-roster';
import pilotsHandler from '@/pages/api/pilots/index';
import { linkEncounterSession } from '@/services/encounter/encounterLifecycleClient';
import { getPilotRepository } from '@/services/pilots/PilotRepository';
import { getCanonicalUnitService } from '@/services/units/CanonicalUnitService';
import { getNodeCanonicalUnitService } from '@/services/units/NodeCanonicalUnitService';
import { deliverKeptBattles } from '@/stores/campaign/campaignKeptBattles';
import {
  installCampaignPersistenceWiring,
  uninstallCampaignPersistenceWiring,
} from '@/stores/campaign/campaignPersistenceWiring';
import { assignCampaignPilot } from '@/stores/campaign/campaignPilotAssignment';
import { readSavedCampaignAgain } from '@/stores/campaign/campaignWindowSync';
import { settleQueuedBattles } from '@/stores/campaign/settleQueuedBattles';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import {
  resetCampaignStore,
  useCampaignStore,
} from '@/stores/campaign/useCampaignStore';
import { useEncounterStore } from '@/stores/useEncounterStore';
import { useGameplayStore } from '@/stores/useGameplayStore';
import { usePilotStore } from '@/stores/usePilotStore';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { createHostCoopSession } from '@/types/campaign/CoopSession';
import { ForceRole } from '@/types/campaign/enums';
import { CombatRole } from '@/types/campaign/scenario/scenarioTypes';
import { EncounterStatus, type IEncounter } from '@/types/encounter';
import { GameEventType, GameSide, type IGameEvent } from '@/types/gameplay';
import { PilotType } from '@/types/pilot';

import { resetWorld } from './fastForwardTestSupport';
import { skipPauses } from './storeApi.test-helpers';

// Several engines and servers run in this file: a busy machine needs longer.
configure({ asyncUtilTimeout: 10_000 });

const mockPush = jest.fn(async (_href: string) => true);
/** The next save of a finished battle's session fails once. */
let failNextCompletion = false;
/** Whether the server refuses to save the campaign now. */
let campaignSaveDown = (): boolean => false;
/** The dice of every battle here. With them the first battle that is settled
 * alone costs the player the field, and a limb that was blown off whole. */
const mockBattleSeed = 1253;
jest.mock('@/utils/gameplay/identitySeed', () => {
  const actual = jest.requireActual<
    typeof import('@/utils/gameplay/identitySeed')
  >('@/utils/gameplay/identitySeed');
  return {
    ...actual,
    resolveBattleSeed: (seed = mockBattleSeed) =>
      actual.resolveBattleSeed(seed),
  };
});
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
        'vehicles:manticore-heavy-tank',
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
  // Every test uses one campaign id: drop what the last one saved under it.
  window.localStorage.clear();
  useCampaignPersistenceStore.getState().reset();
  initializeInProcessApiDatabase();
  matchLogStorage.close();
  Object.defineProperty(globalThis, 'indexedDB', {
    configurable: true,
    writable: true,
    value: new IDBFactory(),
  });
  mockPush.mockClear();
  failNextCompletion = false;
  campaignSaveDown = () => false;
  const disk = getNodeCanonicalUnitService();
  jest
    .spyOn(getCanonicalUnitService(), 'getById')
    .mockImplementation((id, options) => disk.getById(id, options));
  const api = createInProcessApiFetch();
  jest.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = new URL(String(input), 'http://localhost');
    if (
      failNextCompletion &&
      init?.method === 'PATCH' &&
      url.pathname.endsWith('/session')
    ) {
      failNextCompletion = false;
      return {
        ok: false,
        status: 500,
        headers: new Headers(),
        json: async () => ({ success: false, error: 'The disk is full.' }),
      } as Response;
    }
    const rules = /^\/api\/encounters\/([^/]+)\/battle-rules$/.exec(
      url.pathname,
    );
    if (rules) return respond(battleRulesHandler, 'GET', url, rules[1]);
    const saved = /^\/api\/campaigns\/([^/]+)$/.exec(url.pathname);
    if (saved && init?.method === 'PUT' && campaignSaveDown())
      throw new TypeError('network down');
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
  // The next launch gets a new campaign store and needs its own dirty listener.
  uninstallCampaignPersistenceWiring();
  resetWorld();
});

/** `forceSize` puts that many roster units into the battle's force. */
function seedCampaign(
  forceSize = 1,
  battle = BATTLE,
): {
  campaignId: string;
  contract: IContract;
} {
  const fixture = buildFastForwardFixture({
    useRoleBasedSalaries: false,
    combatTeamCount: 4,
  });
  const base = fixture.campaign.missions.get(fixture.contractId) as IContract;
  const contract: IContract = {
    ...base,
    battles: [battle],
    lifecycleRulesVersion: 2,
    lifecycle: {
      termDays: 90,
      results: [],
      installments: { paidThrough: 0, creditedCents: 0 },
    },
  };
  const ids = Array.from(
    { length: forceSize },
    (_, index) => `ff-roster-unit-${index + 1}`,
  );
  const campaign = {
    ...fixture.campaign,
    missions: new Map([[contract.id, contract]]),
    forces:
      forceSize === 1
        ? fixture.campaign.forces
        : new Map(
            Array.from(fixture.campaign.forces, ([id, force]) => [
              id,
              { ...force, unitIds: id === BATTLE.forceId ? ids : [] },
            ]),
          ),
  };
  establishFastForwardCampaign(campaign);
  // The fixture has four units; a larger force gets copies of the first.
  useCampaignRosterStore.setState(({ pilots, units }) => ({
    pilots: pilots.concat(
      ids.slice(units.length).map((_, index) => ({
        ...pilots[0],
        pilotId: `vault-pilot-extra-${index}`,
        pilotName: `Fixture Pilot ${units.length + index + 1}`,
      })),
    ),
    units: units.concat(
      ids.slice(units.length).map((unitId, index) => ({
        ...units[0],
        unitId,
        pilotId: `vault-pilot-extra-${index}`,
      })),
    ),
  }));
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

function renderCard(campaignId: string, contract: IContract): void {
  render(
    <ToastProvider>
      <Card campaignId={campaignId} id={contract.id} />
    </ToastProvider>,
  );
}

const confirmButton = () =>
  screen.getByTestId('contract-battle-settle-confirm');

/** Opens the dialog and waits for the force's units to be listed. */
async function openSettle(): Promise<void> {
  fireEvent.click(screen.getByText('Settle Without Playing'));
  await screen.findAllByRole('checkbox');
}

const unitBox = (pilot: number) =>
  screen.getByRole('checkbox', {
    name: new RegExp(`Fixture Pilot ${pilot}\\b`),
  });

const playerRefs = () =>
  useCampaignStore()
    .getState()
    .pendingBattleOutcomes.flatMap(({ unitDeltas }) =>
      unitDeltas.filter(({ side }) => side === 'player'),
    )
    .map(({ unitRef }) => unitRef);

const markDestroyed = (unitId: string) =>
  useCampaignRosterStore.setState(({ units }) => ({
    units: units.map((unit) =>
      unit.unitId === unitId
        ? { ...unit, readiness: 'Destroyed' as const }
        : unit,
    ),
  }));

it('lets the employer’s unit fight along without putting it on the roster', async () => {
  const { campaignId, contract } = seedCampaign(1, {
    ...BATTLE,
    allies: [{ unitRef: 'griffin-grf-1n', name: 'Griffin GRF-1N' }],
  });
  await useCampaignPersistenceStore.getState().loadCampaign(campaignId);
  const pilots = useCampaignRosterStore.getState().pilots.length;
  renderCard(campaignId, contract);
  expect(
    screen.getByText('Griffin GRF-1N, played by the computer'),
  ).toBeInTheDocument();
  await openSettle();
  fireEvent.click(confirmButton());
  await waitFor(() => expect(mockPush).toHaveBeenCalled(), {
    timeout: 60_000,
  });

  const { units, events } = useGameplayStore.getState().session!;
  const ally = units.find(({ unitRef }) => unitRef === 'griffin-grf-1n')!;
  expect(ally).toMatchObject({ side: 'player', playedBy: 'computer' });
  expect(events.some(({ actorId }) => actorId === ally.id)).toBe(true);
  expect(units.filter(({ playedBy }) => playedBy)).toHaveLength(1);
  const [outcome] = useCampaignStore().getState().pendingBattleOutcomes;
  expect(
    outcome.unitDeltas.find(({ unitId }) => unitId === ally.id)?.playedBy,
  ).toBe('computer');

  await settleQueuedBattles();
  const after = useCampaignStore().getState().campaign!;
  const settled = after.missions.get(contract.id) as IContract;
  expect(settled.battles?.[0].matchId).toBe(outcome.matchId);
  expect(Object.keys(after.unitCombatStates ?? {})).toEqual([
    'ff-roster-unit-1',
  ]);
  expect(useCampaignRosterStore.getState().pilots).toHaveLength(pilots);
});

it('takes a contract battle to a result the campaign records', async () => {
  const { campaignId, contract } = seedCampaign();
  await useCampaignPersistenceStore.getState().loadCampaign(campaignId);
  const before = useCampaignStore().getState().campaign!;
  expect(before.unitCombatStates?.['ff-roster-unit-1']).toBeUndefined();

  renderCard(campaignId, contract);
  await openSettle();
  expect(screen.getByText(/The result is final/)).toBeInTheDocument();
  expect(unitBox(1)).toBeChecked();
  fireEvent.click(confirmButton());

  await waitFor(() => expect(mockPush).toHaveBeenCalled(), {
    timeout: 60_000,
  });
  const session = useGameplayStore.getState().session!;
  expect(mockPush.mock.calls[0][0]).toContain(`/gameplay/games/${session.id}`);
  const pending = useCampaignStore().getState().pendingBattleOutcomes;
  expect(pending.map(({ matchId }) => matchId)).toEqual([session.id]);
  // The card now leads to the result, not to a second battle.
  expect(screen.queryByText('Settle Without Playing')).toBeNull();
  expect(screen.queryByText('Fight')).toBeNull();
  expect(screen.queryByText('Decline')).toBeNull();
  expect(screen.getByText('Review Result')).toBeInTheDocument();

  // Nor does a launch of it from an older page.
  await expect(
    prepareContractBattleSettlement({
      campaign: useCampaignStore().getState().campaign!,
      missionId: contract.id,
      battle: BATTLE,
      selectedRosterUnitIds: ['ff-roster-unit-1'],
      router: { push: mockPush } as never,
      onSilent: jest.fn(),
      isHere: () => true,
      left: new AbortController().signal,
    }),
  ).rejects.toThrow('Its result is waiting to be applied.');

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
  // A limb blown off whole keeps its armor in the result. On a field the player
  // lost nobody picks it up, so the campaign records none.
  const leftBehind =
    outcome.report.winner === GameSide.Player
      ? []
      : own[0].destroyedLocations.filter(
          (place) =>
            /^head$|_(arm|leg)$/.test(place) &&
            own[0].internalsRemaining[place] > 0,
        );
  expect(unit?.currentArmorPerLocation).toEqual({
    ...own[0].armorRemaining,
    ...Object.fromEntries(leftBehind.map((place) => [place, 0])),
  });
  // The rounds in a location the battle destroyed are lost with it.
  expect(unit?.ammoRemaining).toEqual(
    Object.fromEntries(
      Object.entries(own[0].ammoRemaining).map(([bin, rounds]) => [
        bin,
        own[0].destroyedLocations.some((lost) => bin.startsWith(`${lost}-`))
          ? 0
          : rounds,
      ]),
    ),
  );
  // Six hits kill. A battle can deal more, and the campaign counts no further.
  expect(pilot?.wounds).toBe(Math.min(MAX_WOUNDS, own[0].pilotState.wounds));
  expect(pilot?.campaignMissions).toBe(1);
  expect(useCampaignStore().getState().activityLog).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ about: { matchId: session.id } }),
    ]),
  );
  // Only the force assigned to the battle went.
  expect(own.map(({ unitRef }) => unitRef)).toEqual(['atlas-as7-d']);
}, 120_000);

/** A seeded, loaded campaign whose contract battle has been prepared. */
async function prepareSeededBattle() {
  const { campaignId, contract } = seedCampaign();
  await useCampaignPersistenceStore.getState().loadCampaign(campaignId);
  const started = await prepareContractBattleSettlement({
    campaign: useCampaignStore().getState().campaign!,
    missionId: contract.id,
    battle: BATTLE,
    selectedRosterUnitIds: ['ff-roster-unit-1'],
    router: { push: mockPush } as never,
    onSilent: jest.fn(),
    isHere: () => true,
    left: new AbortController().signal,
  });
  return { campaignId, contract, started };
}

/** The player's units as the prepared battle would open with them now. */
async function opening(started: SettlementLaunch) {
  const { prepared } = await prepareEncounterBattle({
    playerForce: started.playerForce!,
    opponentForce: started.opponentForce!,
    pilots: started.pilots,
    resolved: { campaignId: started.linkage!.campaignId!, conflict: false },
    mapConfig: started.mapConfig,
    reviewedRules: () => ({}) as RecordedHouseRules,
  });
  return prepared.gameUnits.filter(({ side }) => side === 'player');
}

it('fights a contract battle with hidden information to a result that counts', async () => {
  const { contract, started } = await prepareSeededBattle();
  // Chosen on the pre-battle page, and read back from the server.
  const encounterId = started.linkage!.encounterId!;
  const encounters = useEncounterStore.getState();
  await encounters.updateEncounter(encounterId, {
    mapConfig: { ...started.mapConfig!, hiddenInformation: 'exact' },
  });
  await encounters.loadEncounters();
  const { mapConfig } = encounters.getEncounter(encounterId)!;
  const showToast = jest.fn();
  await launchPreBattle(
    'interactive',
    { ...started, mapConfig, showToast },
    { current: null },
    new AbortController().signal,
  );
  expect(showToast).toHaveBeenCalledWith(
    expect.objectContaining({ variant: 'success' }),
  );

  /** What the page knows of the enemy, and the names it shows. */
  const shown = () => {
    const { session, pilotNames } = useGameplayStore.getState();
    return {
      enemies: session!.units
        .filter(({ side }) => side === GameSide.Opponent)
        .map(({ name }) => name),
      pilots: Object.values(pilotNames),
    };
  };
  const { id, config } = useGameplayStore.getState().session!;
  expect(config).toMatchObject({ fogOfWar: true, fogDetail: 'exact' });
  const before = { enemies: [], pilots: ['Fixture Pilot 1'] };
  expect(shown()).toEqual(before);

  // Another visit reads the battle back from this device.
  await matchLogStorage.flushPendingWrites();
  useGameplayStore.getState().reset();
  await useGameplayStore.getState().loadSession(id);
  expect(shown()).toEqual(before);

  useGameplayStore.getState().interactiveSession!.concede(GameSide.Opponent);
  // Once over, all is open, and the whole battle is what is saved.
  const completed = useGameplayStore
    .getState()
    .interactiveSession!.getSession();
  expect(completed.units.some(({ side }) => side === GameSide.Opponent)).toBe(
    true,
  );
  await persistEncounterFromSession(completed);
  // The result comes once the battle's ending is saved.
  await waitFor(() =>
    expect(
      useCampaignStore().getState().pendingBattleOutcomes,
    ).not.toHaveLength(0),
  );
  const pending = useCampaignStore().getState().pendingBattleOutcomes;
  expect(pending).toEqual([
    expect.objectContaining({
      matchId: id,
      contractId: contract.id,
      scenarioId: started.linkage!.scenarioId,
    }),
  ]);
  expect(pending[0].unitDeltas.map(({ side }) => side)).toEqual(
    expect.arrayContaining(['player', 'opponent']),
  );
  await settleQueuedBattles();
  const settled = useCampaignStore()
    .getState()
    .campaign!.missions.get(contract.id) as IContract;
  expect(settled.battles?.[0].matchId).toBe(id);
  expect(settled.lifecycle?.results.map(({ matchId }) => matchId)).toEqual([
    id,
  ]);
}, 120_000);

it('hides nothing in a battle the player only watches or settles', async () => {
  const { started } = await prepareSeededBattle();
  for (const mode of ['spectator', 'auto'] as const) {
    await launchPreBattle(
      mode,
      {
        ...started,
        mapConfig: { ...started.mapConfig!, hiddenInformation: 'contact' },
        showToast: jest.fn(),
      },
      { current: null },
      new AbortController().signal,
    );
    const { units, config } = useGameplayStore.getState().session!;
    expect(config.fogOfWar).toBeUndefined();
    expect(units.some(({ side }) => side === GameSide.Opponent)).toBe(true);
    useGameplayStore.getState().reset();
  }
}, 120_000);

it('settles a battle the player had begun, whose own result then no longer counts', async () => {
  const { campaignId, contract, started } = await prepareSeededBattle();
  await launchPreBattle(
    'interactive',
    { ...started, showToast: jest.fn() },
    { current: null },
    new AbortController().signal,
  );
  const begun = useGameplayStore.getState().session!.id;
  const listed = async () =>
    (await findUnfinishedBattles()).battles.map(({ id }) => id);
  expect(await listed()).toEqual([begun]);

  mockPush.mockClear();
  // While the check fails, the page offers no second fight.
  const readsRecords = jest.mocked(globalThis.fetch).getMockImplementation()!;
  jest.mocked(globalThis.fetch).mockImplementation(async (input, init) => {
    if (!init?.method && String(input).includes('/api/encounters/'))
      throw new TypeError('Failed to fetch');
    return readsRecords(input, init);
  });
  renderCard(campaignId, contract);
  const again = await screen.findByRole('button', { name: 'Try Again' });
  expect(screen.queryByText('Fight')).toBeNull();
  await openSettle();
  expect(
    screen.getByText(
      /If this battle is already running, it ends without a result/,
    ),
  ).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  jest.mocked(globalThis.fetch).mockImplementation(readsRecords);
  fireEvent.click(again);
  expect(await screen.findByText('Continue Battle')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Try Again' })).toBeNull();
  await openSettle();
  expect(
    screen.getByText(/The battle you started ends without a result/),
  ).toBeInTheDocument();
  fireEvent.click(confirmButton());
  await waitFor(() => expect(mockPush).toHaveBeenCalled(), {
    timeout: 60_000,
  });
  expect(await listed()).toEqual([]);

  // Finished in another tab, before and after the settled result is applied.
  const store = useCampaignStore();
  const [settled] = store.getState().pendingBattleOutcomes;
  expect(settled.matchId).not.toBe(begun);
  const late = { ...settled, matchId: begun };
  store.getState().enqueueOutcome(late);
  expect(store.getState().pendingBattleOutcomes).toEqual([settled]);
  await settleQueuedBattles();
  store.getState().enqueueOutcome(late);
  expect(store.getState().pendingBattleOutcomes).toEqual([]);
  const after = store.getState().campaign!.missions.get(contract.id);
  expect(
    (after as IContract).lifecycle?.results.map(({ matchId }) => matchId),
  ).toEqual([settled.matchId]);
}, 120_000);

it('keeps a tank home from toxic air and says why, here and at the launch', async () => {
  const { campaignId, contract } = seedCampaign(2);
  const battle: IContractBattle = {
    ...BATTLE,
    conditions: { ...BATTLE.conditions, taint: 'toxic' },
  };
  useCampaignRosterStore.setState(({ units }) => ({
    units: units.map((unit) =>
      unit.unitId === 'ff-roster-unit-2'
        ? { ...unit, unitRef: 'vehicles:manticore-heavy-tank' }
        : unit,
    ),
  }));
  const store = useCampaignStore().getState();
  store.switchCampaign({
    ...store.campaign!,
    missions: new Map([[contract.id, { ...contract, battles: [battle] }]]),
  });
  renderCard(campaignId, contract);
  expect(screen.getByText(/Toxic Air/)).toBeInTheDocument();
  await openSettle();
  expect(unitBox(1)).toBeChecked();
  expect(unitBox(2)).not.toBeChecked();
  expect(
    screen.getByText(/Cannot fight in toxic air: it has no environmental/),
  ).toBeInTheDocument();
  await expect(
    prepareContractBattleSettlement({
      campaign: useCampaignStore().getState().campaign!,
      missionId: contract.id,
      battle,
      selectedRosterUnitIds: ['ff-roster-unit-2'],
      router: { push: mockPush } as never,
      onSilent: jest.fn(),
      isHere: () => true,
      left: new AbortController().signal,
    }),
  ).rejects.toThrow(/Cannot fight in toxic air/);
});

it('says so when nobody in the assigned force can deploy', async () => {
  const { campaignId, contract } = seedCampaign();
  useCampaignRosterStore.setState(({ units }) => ({
    units: units.map((unit) => ({ ...unit, readiness: 'Destroyed' as const })),
  }));

  renderCard(campaignId, contract);
  await openSettle();

  expect(
    screen.getByText(/Nobody in Fixture Patrol Team 1 can deploy\./),
  ).toBeInTheDocument();
  expect(confirmButton()).toBeDisabled();
  expect(mockPush).not.toHaveBeenCalled();
  expect(useCampaignStore().getState().pendingBattleOutcomes).toEqual([]);
});

it('says in the dialog that the server is silent, and settles once it answers', async () => {
  skipPauses();
  const { campaignId, contract } = seedCampaign();
  await useCampaignPersistenceStore.getState().loadCampaign(campaignId);
  const server = jest.mocked(globalThis.fetch);
  const answering = server.getMockImplementation()!;
  let down = true;
  server.mockImplementation(async (input, init) => {
    if (down && /^\/api\/forces/.test(String(input)))
      throw new TypeError('Failed to fetch');
    return answering(input, init);
  });
  renderCard(campaignId, contract);
  await openSettle();
  fireEvent.click(confirmButton());
  expect(await screen.findByText(/Trying again…/)).toBeInTheDocument();
  expect(mockPush).not.toHaveBeenCalled();
  down = false;
  // Nothing was stored, so the player settles it again.
  expect(
    await screen.findByText(/The connection was lost before/),
  ).toBeInTheDocument();
  expect(screen.queryByText(/Trying again…/)).toBeNull();
});

it('is not offered in a co-op campaign', () => {
  const { campaignId, contract } = seedCampaign();
  useCampaignStore().setState(({ campaign }) => ({
    campaign: {
      ...campaign!,
      coopSession: createHostCoopSession('host', 'match'),
    },
  }));
  renderCard(campaignId, contract);
  expect(screen.getByText('Fight')).toBeInTheDocument();
  expect(screen.queryByText('Settle Without Playing')).toBeNull();
});

it('sends the units the player chose, and only those', async () => {
  const { campaignId, contract } = seedCampaign(2);
  await useCampaignPersistenceStore.getState().loadCampaign(campaignId);
  renderCard(campaignId, contract);
  await openSettle();
  expect(unitBox(1)).toBeChecked();
  expect(unitBox(2)).toBeChecked();

  fireEvent.click(unitBox(1));
  fireEvent.click(confirmButton());

  await waitFor(() => expect(mockPush).toHaveBeenCalled(), {
    timeout: 60_000,
  });
  expect(playerRefs()).toEqual(['marauder-mad-3r']);
}, 120_000);

it('ticks four by default and sends none or thirteen to nobody', async () => {
  const { campaignId, contract } = seedCampaign(13);
  renderCard(campaignId, contract);
  await openSettle();
  for (const pilot of [1, 2, 3, 4]) expect(unitBox(pilot)).toBeChecked();
  expect(unitBox(5)).not.toBeChecked();
  expect(confirmButton()).toBeEnabled();

  const all = Array.from({ length: 13 }, (_, index) => index + 1);
  for (const pilot of all.slice(4, 12)) fireEvent.click(unitBox(pilot));
  expect(confirmButton()).toBeEnabled();
  fireEvent.click(unitBox(13));
  expect(confirmButton()).toBeDisabled();
  expect(
    screen.getByText('A battle takes at most 12 of your units. Take 1 off.'),
  ).toBeInTheDocument();

  for (const pilot of all) fireEvent.click(unitBox(pilot));
  expect(confirmButton()).toBeDisabled();
  expect(
    screen.getByText('Select at least 1 deployable unit before launch.'),
  ).toBeInTheDocument();
});

it('cannot choose a unit that is unable to go', async () => {
  const { campaignId, contract } = seedCampaign(2);
  markDestroyed('ff-roster-unit-1');
  renderCard(campaignId, contract);
  await openSettle();

  expect(unitBox(1)).toBeDisabled();
  expect(unitBox(1)).not.toBeChecked();
  expect(unitBox(2)).toBeChecked();
  expect(
    screen.getByText('Unit is destroyed and cannot deploy.'),
  ).toBeInTheDocument();
  expect(confirmButton()).toBeEnabled();
});

/**
 * Four one-unit lances; the second was sent to the first one's battle before,
 * and these are the units each lance has now.
 */
async function seedSent(
  result: IReinforcementResult['result'],
  unitIds: Readonly<Record<string, readonly string[]>> = {},
) {
  const { campaignId, contract } = seedCampaign(1, {
    ...BATTLE,
    reinforcements: {
      'ff-team-force-2': {
        result,
        ...(result === 'late' && { delay: 3 }),
        unitIds: ['ff-roster-unit-2'],
      },
    },
  });
  await useCampaignPersistenceStore.getState().loadCampaign(campaignId);
  const store = useCampaignStore().getState();
  const campaign = store.campaign!;
  const forces = new Map(
    Array.from(campaign.forces, ([id, force]) => [
      id,
      { ...force, unitIds: [...(unitIds[id] ?? force.unitIds)] },
    ]),
  );
  // A later save reads the forces from their own store.
  store.forcesStore!.setState({ forces: new Map(forces) });
  await store.updateCampaign({
    options: { ...campaign.options, reinforcementsArriveLater: true },
    forces,
  });
  return { campaignId, contract };
}

it('sends the reinforcements of an earlier launch too, and they arrive late', async () => {
  const { campaignId, contract } = await seedSent('late');
  renderCard(campaignId, contract);
  await openSettle();
  expect(screen.getAllByRole('checkbox')).toHaveLength(2);
  expect(unitBox(1)).toBeChecked();
  expect(unitBox(1)).toBeEnabled();
  // On its way: it can no longer be taken off.
  expect(unitBox(2)).toBeChecked();
  expect(unitBox(2)).toBeDisabled();
  expect(screen.getAllByText(/Already Sent/)).toHaveLength(1);

  fireEvent.click(confirmButton());
  await waitFor(() => expect(mockPush).toHaveBeenCalled(), {
    timeout: 60_000,
  });
  const own = useGameplayStore
    .getState()
    .session!.units.filter(({ side }) => side === 'player');
  expect(own.map(({ unitRef }) => unitRef)).toEqual([
    'atlas-as7-d',
    'marauder-mad-3r',
  ]);
  expect(own[0].arrivesOnTurn).toBeUndefined();
  expect(own[1].arrivesOnTurn).toBeGreaterThan(1);
  expect(
    useCampaignStore().getState().campaign!.missions.get(contract.id),
  ).toMatchObject({
    battles: [
      { reinforcements: { 'ff-team-force-2': { result: 'late', delay: 3 } } },
    ],
  });
}, 120_000);

it('takes the commander by the skills on record, though no page has read them', async () => {
  const { contract } = await seedSent('late', {
    'ff-team-force-1': ['ff-roster-unit-1', 'ff-roster-unit-3'],
    'ff-team-force-3': [],
  });
  const store = useCampaignStore();
  const { units, pilots } = useCampaignRosterStore.getState();
  const better = units.find(({ unitId }) => unitId === 'ff-roster-unit-3')!;
  getPilotRepository().update(better.pilotId!, {
    skills: { gunnery: 2, piloting: 3 },
  });
  const arrival = async (strategy: number) => {
    useCampaignRosterStore.setState({
      pilots: pilots.map((one) =>
        one.pilotId === better.pilotId ? { ...one, strategy } : one,
      ),
    });
    usePilotStore.setState({ pilots: [], vaultLoaded: false });
    const campaign = store.getState().campaign!;
    const { mapConfig } = await prepareContractBattleSettlement({
      campaign,
      missionId: contract.id,
      battle: (campaign.missions.get(contract.id) as IContract).battles![0],
      selectedRosterUnitIds: ['ff-roster-unit-1', 'ff-roster-unit-3'],
      router: { push: mockPush } as never,
      onSilent: jest.fn(),
      isHere: () => true,
      left: new AbortController().signal,
    });
    const [turn] = Object.values(mapConfig?.arrivals ?? {});
    return turn;
  };
  const turn = await arrival(0);
  expect(await arrival(1)).toBe(turn - 1);
}, 60_000);

it('refuses a chosen unit that was turned back after the list was read', async () => {
  const { contract } = await seedSent('turnedBack');
  const campaign = useCampaignStore().getState().campaign!;
  await expect(
    prepareContractBattleSettlement({
      campaign,
      missionId: contract.id,
      battle: (campaign.missions.get(contract.id) as IContract).battles![0],
      selectedRosterUnitIds: ['ff-roster-unit-1', 'ff-roster-unit-2'],
      router: { push: mockPush } as never,
      onSilent: jest.fn(),
      isHere: () => true,
      left: new AbortController().signal,
    }),
  ).rejects.toThrow('The units that can go have changed.');
});

it.each([
  ['turnedBack', /was turned back and cannot reach this battle/],
  ['intercepted', /Caught on the way and did not get through/],
] as const)(
  'keeps out a unit that was %s, even from the battle’s own force',
  async (result, reason) => {
    const { campaignId, contract } = await seedSent(result, {
      'ff-team-force-1': ['ff-roster-unit-1', 'ff-roster-unit-2'],
      'ff-team-force-2': [],
    });
    renderCard(campaignId, contract);
    await openSettle();
    expect(unitBox(1)).toBeChecked();
    expect(unitBox(2)).not.toBeChecked();
    expect(unitBox(2)).toBeDisabled();
    expect(screen.getByText(reason)).toBeInTheDocument();
    const battle = (
      useCampaignStore()
        .getState()
        .campaign!.missions.get(contract.id) as IContract
    ).battles![0];
    await expect(
      prepareContractBattleSettlement({
        campaign: useCampaignStore().getState().campaign!,
        missionId: contract.id,
        battle,
        selectedRosterUnitIds: ['ff-roster-unit-2'],
        router: { push: mockPush } as never,
        onSilent: jest.fn(),
        isHere: () => true,
        left: new AbortController().signal,
      }),
    ).rejects.toThrow();
  },
);

it('offers a unit that fought its way out, and does not tick it', async () => {
  const { campaignId, contract } = await seedSent('intercepted');
  const [battle] = contract.battles!;
  const store = useCampaignStore().getState();
  await store.updateCampaign({
    missions: new Map([
      [
        contract.id,
        {
          ...contract,
          battles: [
            battle,
            {
              ...BATTLE,
              id: `${BATTLE.id}-intercepted-ff-team-force-2`,
              forceId: 'ff-team-force-2',
              interceptedFrom: {
                battleId: BATTLE.id,
                unitIds: ['ff-roster-unit-2'],
              },
              matchId: 'way-out',
            },
          ],
          lifecycle: {
            ...contract.lifecycle!,
            results: [
              {
                matchId: 'way-out',
                result: 'victory',
                appliedOn: '3025-06-13',
              },
            ],
          },
        } as IContract,
      ],
    ]),
  });
  renderCard(campaignId, contract);
  await openSettle();
  expect(unitBox(1)).toBeChecked();
  expect(unitBox(2)).toBeEnabled();
  expect(unitBox(2)).not.toBeChecked();
});

it('does not list a unit from elsewhere that was turned back', async () => {
  const { campaignId, contract } = await seedSent('turnedBack');
  renderCard(campaignId, contract);
  await openSettle();
  expect(screen.getAllByRole('checkbox')).toHaveLength(1);
  expect(unitBox(1)).toBeChecked();
});

it('refuses a chosen unit that became unable to go, without swapping it', async () => {
  const { campaignId, contract } = seedCampaign(5);
  renderCard(campaignId, contract);
  await openSettle();
  markDestroyed('ff-roster-unit-1');

  fireEvent.click(confirmButton());

  expect(
    await screen.findByText(
      /atlas-as7-d: Unit is destroyed and cannot deploy\./,
      undefined,
      { timeout: 30_000 },
    ),
  ).toBeInTheDocument();
  expect(mockPush).not.toHaveBeenCalled();
  expect(useCampaignStore().getState().pendingBattleOutcomes).toEqual([]);
  // The list is read again: the unit can be taken off, and nobody replaced it.
  await waitFor(() => expect(unitBox(1)).toBeEnabled());
  expect(unitBox(1)).toBeChecked();
  expect(unitBox(5)).not.toBeChecked();
  expect(confirmButton()).toBeDisabled();
  fireEvent.click(unitBox(1));
  expect(confirmButton()).toBeEnabled();
}, 60_000);

it('gives the reason when the only unit became unable to go', async () => {
  const { campaignId, contract } = seedCampaign();
  renderCard(campaignId, contract);
  await openSettle();
  markDestroyed('ff-roster-unit-1');

  fireEvent.click(confirmButton());

  expect(
    await screen.findByText(
      /atlas-as7-d: Unit is destroyed and cannot deploy\./,
      undefined,
      { timeout: 30_000 },
    ),
  ).toBeInTheDocument();
  expect(mockPush).not.toHaveBeenCalled();
}, 60_000);

it('settles nothing when the player leaves mid-battle, and once on the next try', async () => {
  const { campaignId, contract } = seedCampaign();
  await useCampaignPersistenceStore.getState().loadCampaign(campaignId);
  const started = jest.fn();
  const postMessage = jest.fn();
  const terminate = jest.fn();
  const original = Object.getOwnPropertyDescriptor(globalThis, 'Worker');
  // Takes the battle and never answers.
  Object.defineProperty(globalThis, 'Worker', {
    configurable: true,
    value: class {
      postMessage = postMessage;
      terminate = terminate;
      constructor() {
        started();
      }
    },
  });
  try {
    renderCard(campaignId, contract);
    expect(started).not.toHaveBeenCalled();
    // The question loads the worker that then plays the battle.
    await openSettle();
    expect(started).toHaveBeenCalledTimes(1);
    fireEvent.click(confirmButton());
    await waitFor(() => expect(postMessage).toHaveBeenCalled(), {
      timeout: 60_000,
    });
    expect(started).toHaveBeenCalledTimes(1);
    expect(terminate).not.toHaveBeenCalled();
    cleanup();
    await waitFor(() => expect(terminate).toHaveBeenCalled());
  } finally {
    if (original) Object.defineProperty(globalThis, 'Worker', original);
    else Reflect.deleteProperty(globalThis, 'Worker');
  }
  expect(mockPush).not.toHaveBeenCalled();
  expect(useCampaignStore().getState().pendingBattleOutcomes).toEqual([]);

  renderCard(campaignId, contract);
  await openSettle();
  fireEvent.click(confirmButton());
  await waitFor(() => expect(mockPush).toHaveBeenCalled(), {
    timeout: 60_000,
  });
  expect(mockPush).toHaveBeenCalledTimes(1);
  expect(useCampaignStore().getState().pendingBattleOutcomes).toHaveLength(1);
}, 120_000);

/** Holds the first `method` request to a matching path until let go. */
function holdRequest(path: RegExp, method = 'GET') {
  const asked = Promise.withResolvers<void>();
  const letGo = Promise.withResolvers<void>();
  const fetchMock = jest.mocked(globalThis.fetch);
  const send = fetchMock.getMockImplementation()!;
  let held = false;
  fetchMock.mockImplementation(async (input, init) => {
    const { pathname } = new URL(String(input), 'http://localhost');
    if (!held && (init?.method ?? 'GET') === method && path.test(pathname)) {
      held = true;
      asked.resolve();
      await letGo.promise;
    }
    return send(input, init);
  });
  return { asked: asked.promise, letGo: letGo.resolve };
}

describe('a settlement whose player opened another campaign', () => {
  const puts = () =>
    jest
      .mocked(globalThis.fetch)
      .mock.calls.filter(([, init]) => init?.method === 'PUT')
      .map(([url]) => String(url).split('/').at(-1));
  const missionsNow = () => useCampaignStore().getState().campaign!.missions;

  it.each([
    // The battle has its encounter from an earlier try, which is used again.
    ['reads its encounter', 'another campaign'],
    ['reads its encounter', 'this campaign again'],
    // The encounter is on the campaign, and the battle would start next.
    ['reads its rules', 'another campaign'],
    ['reads its rules', 'this campaign again'],
  ])(
    'while it %s changes nothing in %s',
    async (step, then) => {
      const { campaignId, contract, started } = await prepareSeededBattle();
      const encounterId = started.linkage!.encounterId!;
      renderCard(campaignId, contract);
      await openSettle();
      const held = holdRequest(
        new RegExp(
          step === 'reads its rules'
            ? `/${encounterId}/battle-rules$`
            : `/${encounterId}$`,
        ),
      );
      fireEvent.click(confirmButton());
      await held.asked;

      // Back at once, the page is not drawn in between and gives no leave signal.
      if (then === 'another campaign') cleanup();
      const store = useCampaignStore().getState();
      const own = store.campaign!;
      store.switchCampaign({ ...own, id: 'other', missions: new Map() });
      if (then === 'this campaign again') {
        const later = own.missions.get(contract.id)!;
        store.switchCampaign({
          ...own,
          missions: new Map([
            [contract.id, { ...later, name: 'As saved later' }],
          ]),
        });
      }
      const there = Array.from(missionsNow().values());
      jest.mocked(globalThis.fetch).mockClear();
      held.letGo();
      await new Promise((resolve) => setTimeout(resolve, 1500));

      expect(Array.from(missionsNow().values())).toEqual(there);
      expect(puts()).toEqual([]);
      expect(mockPush).not.toHaveBeenCalled();
      expect(useCampaignStore().getState().pendingBattleOutcomes).toEqual([]);
      expect(
        jest
          .mocked(globalThis.fetch)
          .mock.calls.filter(([url]) => String(url).endsWith('/session')),
      ).toEqual([]);
    },
    60_000,
  );

  it('settles as usual for a player who stays while the server is slow', async () => {
    const { campaignId, contract, started } = await prepareSeededBattle();
    renderCard(campaignId, contract);
    await openSettle();
    const held = holdRequest(new RegExp(`/${started.linkage!.encounterId!}$`));
    fireEvent.click(confirmButton());
    await held.asked;
    held.letGo();
    await waitFor(() => expect(mockPush).toHaveBeenCalled(), {
      timeout: 60_000,
    });
    expect(useCampaignStore().getState().pendingBattleOutcomes).toHaveLength(1);
  }, 120_000);
});

describe('a settlement whose campaign another window saves meanwhile', () => {
  // The battle on show is asked for, and one of an earlier test may be there.
  beforeEach(() => useGameplayStore.getState().reset());
  const url = (id: string) => `/api/campaigns/${id}`;
  const headers = lifecycleRulesRequestHeaders();
  const onServer = async (id: string) =>
    (await (await fetch(url(id), { headers })).json()) as SerializedCampaign;
  /** The other window saves, and this one reads the campaign again. */
  async function savedElsewhere(
    id: string,
    change: (
      missions: Map<string, IContract>,
      body: SerializedCampaign['body'],
    ) => Partial<SerializedCampaign['body']> | void,
  ) {
    // This window's own changes are saved by then: it reads nothing over them.
    await useCampaignPersistenceStore.getState().saveCampaign();
    const stored = await onServer(id);
    const missions = new Map(stored.body.missions as [string, IContract][]);
    const changed = change(missions, stored.body);
    const answer = await fetch(url(id), {
      method: 'PUT',
      headers,
      body: JSON.stringify({
        baseVersion: stored.version,
        envelope: {
          ...stored,
          version: stored.version + 1,
          originDeviceId: 'another-window',
          body: {
            ...stored.body,
            missions: Array.from(missions),
            ...changed,
          },
        },
      }),
    });
    expect(answer.status).toBe(200);
    await readSavedCampaignAgain(id, stored.version + 1);
    expect(useCampaignPersistenceStore.getState().baseVersion).toBe(
      stored.version + 1,
    );
  }
  const missionsOf = async (id: string) =>
    new Map((await onServer(id)).body.missions as [string, IContract][]);

  it('keeps what that window saved, and settles', async () => {
    const { campaignId, contract } = seedCampaign();
    await useCampaignPersistenceStore.getState().loadCampaign(campaignId);
    renderCard(campaignId, contract);
    await openSettle();
    const held = holdRequest(/^\/api\/encounters$/, 'POST');
    fireEvent.click(confirmButton());
    await held.asked;
    await savedElsewhere(campaignId, (missions) => {
      const war = missions.get(contract.id)!;
      missions.set(contract.id, {
        ...war,
        name: 'Renamed elsewhere',
        battles: [
          ...war.battles!,
          { ...BATTLE, id: 'scn-2', refusedOn: '3025-06-12', declined: true },
        ],
      });
      missions.set('signed', { ...war, id: 'signed', battles: [] });
    });
    held.letGo();
    await waitFor(() => expect(mockPush).toHaveBeenCalled(), {
      timeout: 60_000,
    });
    const missions = await missionsOf(campaignId);
    expect(Array.from(missions.keys())).toEqual([contract.id, 'signed']);
    const war = missions.get(contract.id)!;
    expect(war.name).toBe('Renamed elsewhere');
    expect(war.battles).toEqual([
      expect.objectContaining({ encounterId: war.scenarioIds[0] }),
      expect.objectContaining({ id: 'scn-2', declined: true }),
    ]);
    const [outcome] = useCampaignStore().getState().pendingBattleOutcomes;
    expect(outcome.scenarioId).toBe(war.scenarioIds[0]);
  }, 120_000);

  it('takes its own encounter back when that window launched the battle', async () => {
    const { campaignId, contract } = seedCampaign();
    await useCampaignPersistenceStore.getState().loadCampaign(campaignId);
    renderCard(campaignId, contract);
    await openSettle();
    const held = holdRequest(/^\/api\/encounters$/, 'POST');
    fireEvent.click(confirmButton());
    await held.asked;
    let theirs: IContract;
    await savedElsewhere(campaignId, (missions) => {
      theirs = {
        ...missions.get(contract.id)!,
        scenarioIds: ['theirs'],
        battles: [{ ...BATTLE, encounterId: 'theirs' }],
      };
      missions.set(contract.id, theirs);
    });
    held.letGo();
    const refused = () =>
      screen.queryAllByText(/^This mission changed while its battle/);
    await waitFor(
      () =>
        expect(refused().length + mockPush.mock.calls.length).toBeGreaterThan(
          0,
        ),
      { timeout: 60_000 },
    );
    expect((await missionsOf(campaignId)).get(contract.id)).toEqual(theirs!);
    const { encounters } = await (await fetch('/api/encounters')).json();
    const { forces } = await (await fetch('/api/forces')).json();
    expect([encounters, forces]).toEqual([[], []]);
    expect(refused()).toHaveLength(1);
    expect(mockPush).not.toHaveBeenCalled();
    expect(useCampaignStore().getState().pendingBattleOutcomes).toEqual([]);
  }, 60_000);

  type Body = SerializedCampaign['body'];
  const UNIT = 'ff-roster-unit-1';
  const roster = (
    { rosterProjection }: Body,
    change: Partial<NonNullable<Body['rosterProjection']>>,
  ): Partial<Body> => ({
    rosterProjection: { ...rosterProjection!, ...change },
  });
  const pilotNow = (body: Body, status: CampaignPilotStatus) =>
    roster(body, {
      pilots: body.rosterProjection!.pilots.map((pilot, index) =>
        index === 0 ? { ...pilot, status } : pilot,
      ),
    });
  it.each<[string, RegExp, (body: Body) => Partial<Body>]>([
    [
      'sends its pilot on leave',
      /Fixture Pilot 1 is on leave and cannot deploy/,
      (body) => pilotNow(body, CampaignPilotStatus.OnLeave),
    ],
    [
      'retires its pilot',
      /Fixture Pilot 1 has retired and cannot deploy/,
      (body) => pilotNow(body, CampaignPilotStatus.Retired),
    ],
    [
      'swaps two pilots',
      /or its pilot changed while the battle was being prepared/,
      (body) => {
        const [one, two, ...rest] = body.rosterProjection!.units;
        return roster(body, {
          units: [
            { ...one, pilotId: two.pilotId },
            { ...two, pilotId: one.pilotId },
            ...rest,
          ],
        });
      },
    ],
    [
      'sells the unit',
      /or its pilot changed while the battle was being prepared/,
      (body) =>
        roster(body, {
          units: body.rosterProjection!.units.filter(
            ({ unitId }) => unitId !== UNIT,
          ),
        }),
    ],
    [
      'puts the unit into refit',
      /being refit and cannot deploy/,
      () => ({
        refitOrders: [
          { id: 'refit', unitId: UNIT, status: 'in-progress' },
        ] as unknown as Body['refitOrders'],
      }),
    ],
    [
      'puts the unit on guard duty',
      /on guard duty/,
      (body) => ({
        forces: (body.forces as [string, IForce][]).map(([id, force]) => [
          id,
          force.unitIds.includes(UNIT)
            ? { ...force, forceType: ForceRole.SECURITY }
            : force,
        ]) as Body['forces'],
      }),
    ],
  ])(
    'fights nothing and takes its encounter back when that window %s',
    async (_name, words, change) => {
      const { campaignId, contract } = seedCampaign();
      await useCampaignPersistenceStore.getState().loadCampaign(campaignId);
      renderCard(campaignId, contract);
      await openSettle();
      const held = holdRequest(/^\/api\/encounters$/, 'POST');
      fireEvent.click(confirmButton());
      await held.asked;
      await savedElsewhere(campaignId, (_missions, body) => change(body));
      const theirs = (await missionsOf(campaignId)).get(contract.id);
      held.letGo();
      await waitFor(
        () =>
          expect(
            screen.queryAllByText(words).length + mockPush.mock.calls.length,
          ).toBeGreaterThan(0),
        { timeout: 60_000 },
      );
      expect(mockPush).not.toHaveBeenCalled();
      expect(useCampaignStore().getState().pendingBattleOutcomes).toEqual([]);
      expect((await missionsOf(campaignId)).get(contract.id)).toEqual(theirs);
      const { encounters } = await (await fetch('/api/encounters')).json();
      const { forces } = await (await fetch('/api/forces')).json();
      expect([encounters, forces]).toEqual([[], []]);
    },
    60_000,
  );

  it('fights with the damage that window saved when the unit can still go', async () => {
    const { campaignId, contract, started } = await prepareSeededBattle();
    const [design] = await opening(started);
    const { armor, structure, ammo } = design.campaignCondition!;
    renderCard(campaignId, contract);
    await openSettle();
    const held = holdRequest(new RegExp(`/${started.linkage!.encounterId!}$`));
    fireEvent.click(confirmButton());
    await held.asked;
    await savedElsewhere(campaignId, () => ({
      unitCombatStates: {
        [UNIT]: {
          unitId: UNIT,
          currentArmorPerLocation: { ...armor, center_torso: 11 },
          currentStructurePerLocation: structure,
          destroyedLocations: [],
          destroyedComponents: [],
          ammoRemaining: ammo,
          heatEnd: 0,
          combatReady: true,
          lastCombatOutcomeId: null,
          lastUpdated: '3025-06-13T00:00:00.000Z',
        },
      },
    }));
    held.letGo();
    await waitFor(() => expect(mockPush).toHaveBeenCalled(), {
      timeout: 60_000,
    });
    const own = useGameplayStore
      .getState()
      .session!.units.find(({ side }) => side === 'player')!;
    expect(armor.center_torso).toBeGreaterThan(11);
    expect(own.campaignCondition?.armor).toEqual({
      ...armor,
      center_torso: 11,
    });
  }, 60_000);

  const ownPilots = () =>
    useGameplayStore
      .getState()
      .session?.units.filter(({ side }) => side === 'player')
      .map(({ pilotRef }) => pilotRef);
  const seat = () =>
    useCampaignRosterStore
      .getState()
      .units.find(({ unitId }) => unitId === UNIT)?.pilotId;
  const spare = () => useCampaignRosterStore.getState().pilots[1].pilotId;
  const host = () =>
    useCampaignStore().setState(({ campaign }) => ({
      campaign: {
        ...campaign!,
        coopSession: createHostCoopSession('ROOM1', 'match-1'),
      },
    }));
  const war = (id: string) =>
    useCampaignStore().getState().campaign!.missions.get(id) as IContract;
  const REFIT = [
    { id: 'refit', unitId: UNIT, status: 'in-progress' },
  ] as unknown as NonNullable<Body['refitOrders']>;
  /** What becomes of the unit once its battle is saved on the campaign. */
  const CHANGES: Record<
    string,
    [RegExp, () => void, (b: Body) => Partial<Body>]
  > = {
    'swaps the pilot': [
      /or its pilot changed since this battle was prepared/,
      () => expect(assignCampaignPilot(UNIT, spare()).applied).toBe(true),
      (body) => {
        const [one, two, ...rest] = body.rosterProjection!.units;
        return roster(body, {
          units: [
            { ...one, pilotId: two.pilotId },
            { ...two, pilotId: one.pilotId },
            ...rest,
          ],
        });
      },
    ],
    'sends the pilot on leave': [
      /Fixture Pilot 1 is on leave and cannot deploy/,
      () =>
        useCampaignRosterStore.setState(({ pilots }) => ({
          pilots: pilots.map((pilot, index) =>
            index === 0
              ? { ...pilot, status: CampaignPilotStatus.OnLeave }
              : pilot,
          ),
        })),
      (body) => pilotNow(body, CampaignPilotStatus.OnLeave),
    ],
    'puts the unit into refit': [
      /being refit and cannot deploy/,
      () =>
        useCampaignStore().setState(({ campaign }) => ({
          campaign: { ...campaign!, refitOrders: REFIT },
        })),
      () => ({ refitOrders: REFIT }),
    ],
    'sells the unit': [
      /is not uniquely present in the linked campaign roster/,
      () =>
        useCampaignRosterStore.setState(({ units }) => ({
          units: units.filter(({ unitId }) => unitId !== UNIT),
        })),
      (body) =>
        roster(body, {
          units: body.rosterProjection!.units.filter(
            ({ unitId }) => unitId !== UNIT,
          ),
        }),
    ],
  };

  it.each(
    Object.keys(CHANGES).flatMap((change) => [
      ['this', change],
      ['another', change],
    ]),
  )(
    'fights nothing when %s window %s after the battle was saved',
    async (window, change) => {
      const [words, here, there] = CHANGES[change];
      const { campaignId, contract } = seedCampaign();
      await useCampaignPersistenceStore.getState().loadCampaign(campaignId);
      renderCard(campaignId, contract);
      await openSettle();
      const held = holdRequest(/\/battle-rules$/);
      fireEvent.click(confirmButton());
      await held.asked;
      const { encounterId } = war(contract.id).battles![0];
      expect(encounterId).toBeTruthy();
      const { finances } = useCampaignStore().getState().campaign!;
      if (window === 'this') here();
      else await savedElsewhere(campaignId, (_missions, body) => there(body));
      held.letGo();
      await waitFor(
        () =>
          expect(
            screen.queryAllByText(words).length + mockPush.mock.calls.length,
          ).toBeGreaterThan(0),
        { timeout: 60_000 },
      );
      expect(ownPilots()).toBeUndefined();
      expect(mockPush).not.toHaveBeenCalled();
      expect(useCampaignStore().getState().pendingBattleOutcomes).toEqual([]);
      expect(useCampaignStore().getState().campaign!.finances).toEqual(
        finances,
      );
      // The battle is still there to be launched again.
      expect(war(contract.id).battles![0]).toMatchObject({ encounterId });
      expect(screen.queryByText(/The battle has started/)).toBeNull();
    },
    60_000,
  );

  it('is settled by the new pilot, once, after the old one was refused', async () => {
    const { campaignId, contract } = seedCampaign();
    await useCampaignPersistenceStore.getState().loadCampaign(campaignId);
    renderCard(campaignId, contract);
    await openSettle();
    const held = holdRequest(/\/battle-rules$/);
    fireEvent.click(confirmButton());
    await held.asked;
    const pilot = spare();
    CHANGES['swaps the pilot'][1]();
    held.letGo();
    await waitFor(
      () =>
        expect(
          screen.queryAllByText(CHANGES['swaps the pilot'][0]).length +
            mockPush.mock.calls.length,
        ).toBeGreaterThan(0),
      { timeout: 60_000 },
    );
    expect(mockPush).not.toHaveBeenCalled();
    fireEvent.click(confirmButton());
    await waitFor(() => expect(mockPush).toHaveBeenCalledTimes(1), {
      timeout: 60_000,
    });
    expect(ownPilots()).toEqual([pilot]);
    await settleQueuedBattles();
    expect(war(contract.id).lifecycle?.results).toHaveLength(1);
  }, 120_000);

  it.each([
    ['is saved', /^\/api\/encounters$/, 'POST'],
    ['is fought', /\/battle-rules$/, 'GET'],
  ])(
    'is refused when its campaign is hosted before the battle %s',
    async (step, path, method) => {
      const { campaignId, contract } = seedCampaign();
      await useCampaignPersistenceStore.getState().loadCampaign(campaignId);
      const held = holdRequest(path, method);
      const settling = prepareContractBattleSettlement({
        campaign: useCampaignStore().getState().campaign!,
        missionId: contract.id,
        battle: BATTLE,
        selectedRosterUnitIds: [UNIT],
        router: { push: mockPush } as never,
        onSilent: jest.fn(),
        isHere: () => true,
        left: new AbortController().signal,
      }).then(
        () => 'fights',
        ({ message }: Error) => message,
      );
      await held.asked;
      const saved = step === 'is fought';
      const before = war(contract.id);
      expect(before.battles![0].encounterId !== undefined).toBe(saved);
      host();
      held.letGo();
      expect(await settling).toMatch(
        /^The co-op session of this campaign changed while/,
      );
      expect(war(contract.id)).toBe(before);
      const { encounters } = await (await fetch('/api/encounters')).json();
      expect(encounters).toHaveLength(saved ? 1 : 0);
    },
    60_000,
  );

  describe('opened directly, long after it was prepared', () => {
    const start = async (
      started: SettlementLaunch,
      mode: 'auto' | 'interactive' | 'spectator' = 'interactive',
    ) => {
      const toasts: string[] = [];
      await launchPreBattle(
        mode,
        {
          ...started,
          showToast: ({ message, variant }) => {
            if (variant === 'error') toasts.push(message);
          },
        },
        { current: null },
        new AbortController().signal,
      );
      return toasts;
    };
    it('opens its own campaign after a read already under way', async () => {
      const { campaignId, started } = await prepareSeededBattle();
      establishFastForwardCampaign({
        ...useCampaignStore().getState().campaign!,
        id: 'other',
      });
      useCampaignPersistenceStore.getState().reset();
      useCampaignRosterStore.getState().reset();
      useCampaignStore().setState({ campaign: null });
      const held = holdRequest(/^\/api\/campaigns\/other$/);
      const reading = useCampaignPersistenceStore
        .getState()
        .loadCampaign('other');
      await held.asked;
      const launched = start(started);
      held.letGo();
      expect(await reading).toBe(true);
      const messages = await launched;
      expect(useCampaignStore().getState().campaign?.id).toBe(campaignId);
      expect(messages).toEqual([]);
      expect(mockPush).toHaveBeenCalledTimes(1);
    }, 60_000);

    it.each([
      ['its own page', [], true],
      ['another campaign and back', ['third'], false],
    ] as const)(
      'after a slow save and %s it settles the waiting battle: %#',
      async (_way, visits, goesOn) => {
        const { campaignId, contract, started } = await prepareSeededBattle();
        // A battle that was really fought and waits to be applied.
        expect(await start(started, 'auto')).toEqual([]);
        const state = () => useCampaignStore().getState();
        const [waiting] = state().pendingBattleOutcomes;
        const saves = () => useCampaignPersistenceStore.getState();
        expect((await saves().saveCampaign()).status).toBe('saved');
        for (const id of ['other', 'third'])
          establishFastForwardCampaign({
            ...state().campaign!,
            id,
            pendingBattleOutcomes: [],
          });
        expect(await saves().loadCampaign('other')).toBe(true);
        state().updateCampaign({ name: 'Changed here' });
        const held = holdRequest(/^\/api\/campaigns\/other$/, 'PUT');
        mockPush.mockClear();

        const launched = start(started);
        await held.asked;
        for (const id of [...visits, campaignId])
          expect(await saves().loadCampaign(id)).toBe(true);
        expect(state().pendingBattleOutcomes).toEqual([waiting]);
        held.letGo();
        const messages = await launched;

        expect(state().campaign!.id).toBe(campaignId);
        const results = () => war(contract.id).lifecycle?.results ?? [];
        if (!goesOn) {
          expect(messages).toHaveLength(1);
          expect(mockPush).not.toHaveBeenCalled();
          expect(state().pendingBattleOutcomes).toEqual([waiting]);
          expect(state().processedBattleIds).not.toContain(waiting.matchId);
          expect(results()).toEqual([]);
          await settleQueuedBattles();
        }
        expect(state().pendingBattleOutcomes).not.toContainEqual(waiting);
        expect(state().processedBattleIds).toEqual([waiting.matchId]);
        expect(results()).toHaveLength(1);
      },
      120_000,
    );

    it.each(
      (['auto', 'interactive', 'spectator'] as const).flatMap((mode) =>
        Object.keys(CHANGES).map((change) => [mode, change] as const),
      ),
    )(
      'it does not start (%s) after the player %s',
      async (mode, change) => {
        const { started } = await prepareSeededBattle();
        CHANGES[change][1]();
        const toasts = await start(started, mode);
        expect(ownPilots()).toBeUndefined();
        expect(mockPush).not.toHaveBeenCalled();
        expect(toasts).toEqual([expect.stringMatching(CHANGES[change][0])]);
      },
      60_000,
    );

    it.each(['swaps the pilot', 'sends the pilot on leave', 'sells the unit'])(
      'it does not start when the player %s while its designs are read',
      async (change) => {
        const { started } = await prepareSeededBattle();
        jest.mocked(fetchAssignedDesign).mockImplementationOnce(async () => {
          CHANGES[change][1]();
          return { kind: 'unbound' };
        });
        expect(await start(started)).toEqual([
          expect.stringMatching(
            change === 'sells the unit'
              ? CHANGES['swaps the pilot'][0]
              : CHANGES[change][0],
          ),
        ]);
        expect(ownPilots()).toBeUndefined();
      },
      60_000,
    );

    it.each([
      'another campaign',
      'another roster',
      'the same campaign reopened',
    ])(
      'does not start with %s after loading the designs, even with the same units',
      async (later) => {
        const { started } = await prepareSeededBattle();
        jest.mocked(fetchAssignedDesign).mockImplementationOnce(async () => {
          if (later === 'another roster') {
            useCampaignRosterStore.setState({ campaignId: 'another' });
          } else {
            const store = useCampaignStore();
            const own = store.getState().campaign!;
            store.setState({ campaign: { ...own, id: 'another' } });
            if (later === 'the same campaign reopened')
              store.setState({ campaign: own });
          }
          return { kind: 'unbound' };
        });
        expect(await start(started)).toEqual([
          expect.stringMatching(/Another campaign was opened/),
        ]);
        expect(ownPilots()).toBeUndefined();
        expect(mockPush).not.toHaveBeenCalled();
      },
      60_000,
    );

    it('it is ready with its own pilot in a campaign that is hosted now', async () => {
      const { started } = await prepareSeededBattle();
      host();
      expect((await opening(started)).map(({ pilotRef }) => pilotRef)).toEqual([
        seat(),
      ]);
    }, 60_000);

    it('but not with another pilot in it', async () => {
      const { started } = await prepareSeededBattle();
      host();
      CHANGES['swaps the pilot'][1]();
      expect(await start(started)).toEqual([
        expect.stringMatching(CHANGES['swaps the pilot'][0]),
      ]);
      expect(mockPush).not.toHaveBeenCalled();
    }, 60_000);

    it.each<[string, () => void]>([
      ['nothing changed', () => undefined],
      [
        'another unit lost its pilot',
        () =>
          useCampaignRosterStore.setState(({ units }) => ({
            units: units.map((unit) =>
              unit.unitId === UNIT ? unit : { ...unit, pilotId: undefined },
            ),
          })),
      ],
      [
        'the unit waits for a repair',
        () =>
          useCampaignStore().setState(({ campaign }) => ({
            campaign: {
              ...campaign!,
              repairQueue: [
                {
                  ticketId: 'later',
                  unitId: UNIT,
                  kind: 'armor',
                  partsRequired: [],
                  status: 'queued',
                },
              ] as unknown as NonNullable<typeof campaign>['repairQueue'],
            },
          })),
      ],
    ])(
      'it starts with its own pilot when %s',
      async (_what, change) => {
        const { started } = await prepareSeededBattle();
        const pilot = seat();
        change();
        expect(await start(started)).toEqual([]);
        expect(ownPilots()).toEqual([pilot]);
        expect(mockPush).toHaveBeenCalledTimes(1);
      },
      60_000,
    );

    it.each([
      ['starts while nobody sits in it', undefined, 1],
      ['does not start once somebody does', 'somebody', 0],
    ])(
      'a unit sent without a pilot %s',
      async (_what, sitter, starts) => {
        const { started } = await prepareSeededBattle();
        useCampaignRosterStore.setState(({ units }) => ({
          units: units.map((unit) =>
            unit.unitId === UNIT
              ? { ...unit, pilotId: sitter ? spare() : (null as never) }
              : unit,
          ),
        }));
        const { playerForce } = started;
        const toasts = await start({
          ...started,
          playerForce: {
            ...playerForce!,
            assignments: playerForce!.assignments.map((slot) => ({
              ...slot,
              pilotId: null,
            })),
          },
        });
        expect(toasts).toHaveLength(1 - starts);
        expect(mockPush).toHaveBeenCalledTimes(starts);
      },
      60_000,
    );
  });
});

it.each([
  ['the same pilot', 0, 'the same encounter'],
  ['another pilot', 1, 'a new encounter'],
])(
  'launched again with %s, it is fought by the pilot in the seat',
  async (_who, seat, encounter) => {
    const { campaignId, contract, started } = await prepareSeededBattle();
    const pilot = useCampaignRosterStore.getState().pilots[seat].pilotId;
    expect(assignCampaignPilot('ff-roster-unit-1', pilot).applied).toBe(true);
    renderCard(campaignId, contract);
    await openSettle();
    fireEvent.click(confirmButton());
    await waitFor(() => expect(mockPush).toHaveBeenCalled(), {
      timeout: 60_000,
    });
    const own = useGameplayStore
      .getState()
      .session!.units.filter(({ side }) => side === 'player');
    expect(own.map(({ pilotRef }) => pilotRef)).toEqual([pilot]);
    const war = useCampaignStore()
      .getState()
      .campaign!.missions.get(contract.id) as IContract;
    expect(war.battles![0].encounterId === started.linkage!.encounterId).toBe(
      encounter === 'the same encounter',
    );
  },
  60_000,
);

describe('a contract battle launched again before it was fought', () => {
  const FIRST = 'ff-roster-unit-1';
  const store = useCampaignStore;
  const campaignNow = () => store().getState().campaign!;

  /** Opens the battle twice; the second time another encounter replaces it. */
  async function launchedTwice(change: 'pilot' | 'units') {
    const { campaignId, contract } = seedCampaign(2);
    await useCampaignPersistenceStore.getState().loadCampaign(campaignId);
    const war = () => campaignNow().missions.get(contract.id) as IContract;
    const prepare = (unitId: string) =>
      prepareContractBattleSettlement({
        campaign: campaignNow(),
        missionId: contract.id,
        battle: war().battles![0],
        selectedRosterUnitIds: [unitId],
        router: { push: mockPush } as never,
        onSilent: jest.fn(),
        isHere: () => true,
        left: new AbortController().signal,
      });
    const old = await prepare(FIRST);
    const again = async () => {
      if (change === 'pilot') {
        const { pilots } = useCampaignRosterStore.getState();
        expect(assignCampaignPilot(FIRST, pilots[2].pilotId).applied).toBe(
          true,
        );
      }
      const next = await prepare(
        change === 'pilot' ? FIRST : 'ff-roster-unit-2',
      );
      expect(next.linkage!.encounterId).not.toBe(old.linkage!.encounterId);
      return next;
    };
    const results = () =>
      war().lifecycle!.results.map(({ matchId }) => matchId);
    return { contract, war, old, again, results };
  }

  /** Launches what a page holds, and gives what it told the player. */
  async function launch(
    page: SettlementLaunch,
    mode: 'auto' | 'interactive' = 'auto',
  ): Promise<readonly string[]> {
    const told: string[] = [];
    await launchPreBattle(
      mode,
      { ...page, showToast: ({ message }) => void told.push(message) },
      { current: null },
      new AbortController().signal,
    );
    return told;
  }

  const onServer = async (page: SettlementLaunch) => {
    const id = page.linkage!.encounterId!;
    return (await (await fetch(`/api/encounters/${id}`)).json()).encounter;
  };

  it.each(['pilot', 'units'] as const)(
    'with another %s: the old encounter cannot start, and one result counts',
    async (change) => {
      const { war, old, again, results } = await launchedTwice(change);
      const paid = campaignNow().finances;
      const next = await again();
      expect(campaignNow().finances).toEqual(paid);

      // The old page still holds everything it needs to launch.
      expect(await launch(old)).toEqual([
        // The pilot's new seat is noticed before the server is asked.
        expect.stringMatching(
          change === 'pilot'
            ? /or its pilot changed since this battle was prepared/
            : /^This battle was launched again/,
        ),
      ]);
      expect(mockPush).not.toHaveBeenCalled();
      expect(await onServer(old)).toMatchObject({ status: 'ready' });
      expect(store().getState().pendingBattleOutcomes).toEqual([]);
      expect(campaignNow().unitCombatStates ?? {}).toEqual({});
      expect(campaignNow().finances).toEqual(paid);

      expect(await launch(next)).toEqual([
        expect.stringMatching(/^Battle resolved/),
      ]);
      await settleQueuedBattles();
      const { matchId } = war().battles![0];
      expect(matchId).toBeTruthy();
      expect(results()).toEqual([matchId]);
      const settled = campaignNow();
      expect(Object.keys(settled.unitCombatStates ?? {})).toEqual([
        change === 'pilot' ? FIRST : 'ff-roster-unit-2',
      ]);

      // Nor can it start once the battle is decided.
      await launch(old);
      await settleQueuedBattles();
      expect(results()).toEqual([matchId]);
      expect(campaignNow().finances).toEqual(settled.finances);
      expect(campaignNow().unitCombatStates).toEqual(settled.unitCombatStates);
    },
    120_000,
  );

  it.each(['before', 'after'] as const)(
    'while the old one was being played, whose result %s the new one does not count',
    async (when) => {
      const { war, old, again, results } = await launchedTwice('units');
      await launch(old, 'interactive');
      const played = useGameplayStore.getState();
      const { id } = played.session!;
      const listed = async () =>
        (await findUnfinishedBattles()).battles.map((battle) => battle.id);
      expect(await listed()).toEqual([id]);
      const next = await again();
      expect(await listed()).toEqual([]);
      // An answer that was lost is asked for again: the same match goes on.
      await linkEncounterSession(played.session!, { restart: true });

      const finishOld = async () => {
        // Its result is offered once its ending is stored, which takes a moment.
        const offered = new Promise<void>((resolve) => {
          const stop = subscribeToCombatOutcome(({ matchId }) => {
            if (matchId !== id) return;
            stop();
            resolve();
          });
        });
        played.interactiveSession!.concede(GameSide.Opponent);
        await persistEncounterFromSession(
          played.interactiveSession!.getSession(),
        );
        await offered;
        await settleQueuedBattles();
      };
      if (when === 'before') {
        await finishOld();
        expect(await onServer(old)).toMatchObject({ gameSessionId: id });
        expect(results()).toEqual([]);
        expect(campaignNow().unitCombatStates ?? {}).toEqual({});
      }
      await launch(next);
      await settleQueuedBattles();
      const { matchId } = war().battles![0];
      expect(matchId).not.toBe(id);
      if (when === 'after') await finishOld();
      expect(results()).toEqual([matchId]);
      expect(war().battles![0].matchId).toBe(matchId);
      expect(Object.keys(campaignNow().unitCombatStates ?? {})).toEqual([
        'ff-roster-unit-2',
      ]);
    },
    120_000,
  );

  it('and an engagement of the player’s own afterwards is another battle', async () => {
    const { contract, war, old, again, results } = await launchedTwice('units');
    await launch(await again());
    await settleQueuedBattles();
    const [decided] = war().battles!;
    const engage = async () => {
      const roster = await readSettlementRoster(
        campaignNow(),
        contract.id,
        // Only for the units that can go; no battle is open.
        decided,
      );
      return prepareSoloMissionEncounter({
        campaign: campaignNow(),
        missionKey: contract.id,
        readinessProjection: roster([FIRST]),
        store: store(),
        isHere: () => true,
        onSilent: jest.fn(),
        left: new AbortController().signal,
      });
    };
    const own = await engage();
    // The replaced encounter has the same unit, but was the other battle's.
    expect(own).not.toBe(old.linkage!.encounterId);
    expect(await engage()).toBe(own);
    const saved = useEncounterStore.getState();
    await saved.loadEncounters();
    const encounter = saved.getEncounter(own)!;
    const { forces } = await (await fetch('/api/forces')).json();
    const force = (id?: string) =>
      forces.find((one: { id: string }) => one.id === id);
    const linkage = { ...old.linkage!, encounterId: own, scenarioId: own };
    expect(
      await launch({
        ...old,
        playerForce: force(encounter.playerForce?.forceId),
        opponentForce: force(encounter.opponentForce?.forceId),
        mapConfig: encounter.mapConfig,
        gameConfig: { ...old.gameConfig!, ...linkage },
        linkage,
        reviewedRules: { ...old.reviewedRules!, encounterId: own },
      }),
    ).toEqual([expect.stringMatching(/^Battle resolved/)]);
    await settleQueuedBattles();
    expect(results()).toHaveLength(2);
    expect(war().battles).toEqual([decided]);
  }, 120_000);
});

it('shows a launch refused while a battle is settled, not the one before', async () => {
  const { campaignId, contract } = seedCampaign();
  await useCampaignPersistenceStore.getState().loadCampaign(campaignId);
  const refuse = (revision: number) =>
    act(() =>
      useCampaignPersistenceStore.getState().reportLaunchConflict({
        code: 'STALE_REVISION',
        reason: 'moved on',
        activeHead: { branchId: 'root', revision, effectiveGeneration: 1 },
        resyncAction: 'resync-to-active-head',
      }),
    );
  refuse(3);
  renderCard(campaignId, contract);
  render(<CampaignSaveStatusCard />);
  const shown = () => screen.queryByTestId('campaign-launch-conflict');
  expect(shown()).toHaveTextContent('moved on to revision 3');
  await openSettle();
  const held = holdRequest(/^\/api\/pilots$/);
  fireEvent.click(confirmButton());
  await held.asked;
  expect(shown()).toBeNull();
  refuse(9);
  held.letGo();
  await waitFor(() => expect(mockPush).toHaveBeenCalled(), {
    timeout: 60_000,
  });
  expect(shown()).toHaveTextContent('moved on to revision 9');
}, 60_000);

it('keeps the units of a started battle when it is tried again', async () => {
  const { campaignId, contract } = seedCampaign(2);
  await useCampaignPersistenceStore.getState().loadCampaign(campaignId);
  renderCard(campaignId, contract);
  await openSettle();
  fireEvent.click(unitBox(1));
  failNextCompletion = true;
  fireEvent.click(confirmButton());
  expect(
    await screen.findByText('The disk is full.', undefined, {
      timeout: 60_000,
    }),
  ).toBeInTheDocument();

  // Closing and opening the dialog does not unlock the choice either.
  fireEvent.click(screen.getByTestId('cancel-delete-btn'));
  await openSettle();
  expect(unitBox(1)).toBeDisabled();
  expect(unitBox(1)).not.toBeChecked();
  expect(unitBox(2)).toBeDisabled();
  expect(unitBox(2)).toBeChecked();
  expect(
    screen.getByText(/The battle has started with these units\./),
  ).toBeInTheDocument();

  // To finish it is no new launch, which would clear this.
  act(() =>
    useCampaignPersistenceStore.getState().reportLaunchConflict({
      code: 'STALE_REVISION',
      reason: 'moved on',
      activeHead: { branchId: 'root', revision: 9, effectiveGeneration: 1 },
      resyncAction: 'resync-to-active-head',
    }),
  );
  fireEvent.click(confirmButton());
  await waitFor(() => expect(mockPush).toHaveBeenCalled(), {
    timeout: 60_000,
  });
  expect(useCampaignStore().getState().pendingBattleOutcomes).toHaveLength(1);
  expect(playerRefs()).toEqual(['marauder-mad-3r']);
  expect(useCampaignPersistenceStore.getState().launchConflict).not.toBeNull();
}, 120_000);

it('leaves a guest only Review Result while a result waits', () => {
  const { campaignId, contract } = seedCampaign();
  useCampaignStore().setState(({ campaign }) => ({
    campaign: {
      ...campaign!,
      coopSession: {
        ...createHostCoopSession('host', 'match'),
        mode: 'guest',
      },
    },
    pendingBattleOutcomes: [
      { matchId: 'match-1', scenarioId: BATTLE.id } as ICombatOutcome,
    ],
  }));
  renderCard(campaignId, contract);
  expect(screen.getByText('Review Result')).toHaveAttribute(
    'href',
    '/gameplay/games/match-1/review',
  );
  expect(screen.queryByText('Fight')).toBeNull();
  expect(screen.queryByText('Decline')).toBeNull();
});

/** Room for the notes of a launch, not for a battle's result. */
function fillStorage(): jest.SpyInstance {
  const used = (): number =>
    Object.keys(localStorage).reduce(
      (sum, key) => sum + key.length + localStorage.getItem(key)!.length,
      0,
    );
  const room = used() + 2_000;
  const write = Storage.prototype.setItem;
  return jest
    .spyOn(Storage.prototype, 'setItem')
    .mockImplementation(function (this: Storage, key, value) {
      const old = this.getItem(key);
      const freed = old === null ? 0 : key.length + old.length;
      if (used() - freed + key.length + value.length > room)
        throw new DOMException('exceeded the quota', 'QuotaExceededError');
      write.call(this, key, value);
    });
}

describe('while the browser storage is full', () => {
  const savedResults = async (campaignId: string): Promise<string[]> => {
    const response = await fetch(`/api/campaigns/${campaignId}`, {
      headers: lifecycleRulesRequestHeaders(),
    });
    const { body } = (await response.json()) as SerializedCampaign;
    return (body.pendingBattleOutcomes ?? []).map(({ matchId }) => matchId);
  };
  const results = (): string[] =>
    useCampaignStore()
      .getState()
      .pendingBattleOutcomes.map(({ matchId }) => matchId);

  it('settles once the server has the result, and says where it is', async () => {
    const { campaignId, contract } = seedCampaign();
    await useCampaignPersistenceStore.getState().loadCampaign(campaignId);
    renderCard(campaignId, contract);
    await openSettle();
    fillStorage();
    fireEvent.click(confirmButton());

    await waitFor(() => expect(mockPush).toHaveBeenCalled(), {
      timeout: 60_000,
    });
    const session = useGameplayStore.getState().session!;
    expect(await savedResults(campaignId)).toEqual([session.id]);
    expect(
      screen.getByText(/result of this battle is kept on the server/),
    ).toBeInTheDocument();
  }, 120_000);

  it('fights no battle when the server cannot take the result either', async () => {
    const { campaignId, contract } = seedCampaign();
    await useCampaignPersistenceStore.getState().loadCampaign(campaignId);
    renderCard(campaignId, contract);
    await openSettle();
    fillStorage();
    campaignSaveDown = () => true;
    fireEvent.click(confirmButton());

    expect(
      await screen.findByText(
        /^The battle was not fought.*storage is full.*make room/,
        undefined,
        { timeout: 60_000 },
      ),
    ).toBeInTheDocument();
    expect(mockPush).not.toHaveBeenCalled();
    expect(results()).toEqual([]);
    expect(screen.queryByText(/The battle has started/)).toBeNull();
  }, 120_000);

  it('keeps a fought battle in the dialog until its result is stored', async () => {
    const { campaignId, contract } = seedCampaign();
    await useCampaignPersistenceStore.getState().loadCampaign(campaignId);
    renderCard(campaignId, contract);
    await openSettle();
    const full = fillStorage();
    // The server goes away while the battle is fought.
    campaignSaveDown = () => results().length > 0;
    fireEvent.click(confirmButton());

    expect(
      await screen.findByText(
        /^The battle is over, but its result is not stored yet/,
        undefined,
        { timeout: 60_000 },
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Battle resolved/)).toBeNull();
    expect(mockPush).not.toHaveBeenCalled();
    const fought = results();
    expect(fought).toHaveLength(1);

    full.mockRestore();
    fireEvent.click(confirmButton());
    await waitFor(() => expect(mockPush).toHaveBeenCalledTimes(1), {
      timeout: 60_000,
    });
    expect(results()).toEqual(fought);
    expect(localStorage.getItem('campaign-store')).toContain(fought[0]);
  }, 120_000);
});

describe('a battle whose campaign is left before its result is in', () => {
  const OTHER = 'other-campaign';
  const open = (id: string) =>
    useCampaignPersistenceStore.getState().loadCampaign(id);
  const store = () => useCampaignStore().getState();
  const results = () =>
    store().pendingBattleOutcomes.map(({ matchId }) => matchId);
  /** The battles sent to the server to be linked: every fight is one. */
  const fought = () => sent('POST').map(({ gameId }) => gameId);
  const sent = (method: string) =>
    jest
      .mocked(globalThis.fetch)
      .mock.calls.filter(
        ([url, init]) =>
          init?.method === method && String(url).endsWith('/session'),
      )
      .map(
        ([, init]) =>
          JSON.parse(String(init!.body)) as {
            gameId: string;
            events: IGameEvent[];
          },
      );
  /** What the server says of the encounter the battle was linked to. */
  const encounterStatus = async (): Promise<string> => {
    const link = jest
      .mocked(globalThis.fetch)
      .mock.calls.map(([url]) => String(url))
      .find((url) => url.endsWith('/session'))!;
    const response = await fetch(link.replace(/\/session$/, ''));
    return ((await response.json()) as { encounter: IEncounter }).encounter
      .status;
  };
  const pause = (ms = 500) => new Promise((resolve) => setTimeout(resolve, ms));

  /** The server has a second campaign, which has no contracts. */
  function serveOther(campaignId: string): void {
    const server = jest.mocked(globalThis.fetch);
    const send = server.getMockImplementation()!;
    server.mockImplementation(async (input, init) => {
      const path = String(input);
      if (!path.includes(OTHER)) return send(input, init);
      const answer = await send(path.replace(OTHER, campaignId), {
        headers: init?.headers,
      });
      const record = JSON.parse(
        JSON.stringify(await answer.json()).replaceAll(campaignId, OTHER),
      ) as { body?: object };
      const body = {
        ...record.body,
        missions: [],
        pendingBattleOutcomes: [],
        battleUnitManifests: {},
      };
      return {
        ok: true,
        status: 200,
        headers: new Headers(),
        json: async () => ({ ...record, body }),
      } as Response;
    });
  }

  type Launch = (campaignId: string, contract: IContract) => Promise<void>;
  const settle: Launch = async (campaignId, contract) => {
    renderCard(campaignId, contract);
    await openSettle();
    fireEvent.click(confirmButton());
  };
  /** A start on the pre-battle page of the battle's encounter. */
  const onPage =
    (started: SettlementLaunch, mode: 'auto' | 'interactive'): Launch =>
    async () => {
      const { result } = renderHook(() =>
        usePreBattleLaunch({ ...started, showToast: jest.fn() }),
      );
      act(() => void result.current(mode));
    };

  async function begin(how: string) {
    const { campaignId, contract, started } = await prepareSeededBattle();
    expect(
      (await useCampaignPersistenceStore.getState().saveCampaign()).status,
    ).toBe('saved');
    serveOther(campaignId);
    return {
      campaignId,
      contract,
      started,
      launch:
        how === 'settled'
          ? settle
          : onPage(started, how === 'played' ? 'interactive' : 'auto'),
    };
  }

  async function expectCountedOnce(
    campaignId: string,
    contract: IContract,
  ): Promise<void> {
    const [matchId] = fought();
    await waitFor(() => expect(results()).toEqual([matchId]), {
      timeout: 12_000,
    });
    // It is over for the server, and no longer waits in this browser.
    expect(await encounterStatus()).toBe(EncounterStatus.Completed);
    await waitFor(async () =>
      expect(await matchLogStorage.getPendingOutcomes()).toEqual([]),
    );
    const [outcome] = store().pendingBattleOutcomes;
    const { events } = sent('PATCH')[0];
    expect(outcome.report.log).toEqual(events);
    expect(
      Object.values(store().campaign!.battleUnitManifests![matchId].units),
    ).toEqual([expect.objectContaining({ rosterUnitId: 'ff-roster-unit-1' })]);
    await settleQueuedBattles();
    const war = store().campaign!.missions.get(contract.id) as IContract;
    expect(war.battles![0].matchId).toBe(matchId);
    expect(store().processedBattleIds).toEqual([matchId]);
    expect(Object.keys(store().campaign!.unitCombatStates ?? {})).toEqual([
      'ff-roster-unit-1',
    ]);
    // Opened again, it does not come back.
    expect(await open(OTHER)).toBe(true);
    expect(await open(campaignId)).toBe(true);
    await pause();
    expect(results()).toEqual([]);
    expect(store().processedBattleIds).toEqual([matchId]);
    expect(new Set(fought())).toEqual(new Set([matchId]));
  }

  const CASES = ['settled', 'auto-resolved'].flatMap((how) =>
    ['linked', 'completed'].map((step) => [how, step] as const),
  );
  const held = (step: string) =>
    holdRequest(/\/session$/, step === 'linked' ? 'POST' : 'PATCH');

  it.each(CASES)(
    'keeps a battle that is %s while it is %s for its own campaign',
    async (how, step) => {
      const { campaignId, contract, launch } = await begin(how);
      const request = held(step);
      await launch(campaignId, contract);
      await request.asked;
      cleanup();
      expect(await open(OTHER)).toBe(true);
      expect(store().campaign?.id).toBe(OTHER);
      request.letGo();
      await waitFor(() => expect(sent('PATCH').length).toBeGreaterThan(0), {
        timeout: 12_000,
      });
      await pause();
      expect(results()).toEqual([]);
      expect(store().campaign?.battleUnitManifests ?? {}).toEqual({});
      expect(mockPush).not.toHaveBeenCalled();

      expect(await open(campaignId)).toBe(true);
      await expectCountedOnce(campaignId, contract);
    },
    120_000,
  );

  it.each(CASES)(
    'counts a battle that is %s once when its campaign is back before it is %s',
    async (how, step) => {
      const { campaignId, contract, launch } = await begin(how);
      const request = held(step);
      await launch(campaignId, contract);
      await request.asked;
      cleanup();
      expect(await open(OTHER)).toBe(true);
      expect(await open(campaignId)).toBe(true);
      request.letGo();
      await expectCountedOnce(campaignId, contract);
    },
    120_000,
  );

  it.each(CASES)(
    'finishes the battle that was %s when it is asked for again while it is %s',
    async (how, step) => {
      const { campaignId, contract, launch } = await begin(how);
      const request = held(step);
      await launch(campaignId, contract);
      await request.asked;
      // The page is left, and its campaign stays open.
      cleanup();
      await launch(campaignId, contract);
      await pause();
      request.letGo();
      await expectCountedOnce(campaignId, contract);
    },
    120_000,
  );

  const leaveDuringCompletion = async (how: string) => {
    const begun = await begin(how);
    const request = held('completed');
    await begun.launch(begun.campaignId, begun.contract);
    await request.asked;
    cleanup();
    expect(await open(OTHER)).toBe(true);
    return { ...begun, request };
  };

  it.each(['settled', 'auto-resolved'])(
    'completes a battle that is %s when its campaign is back, had the server failed',
    async (how) => {
      const { campaignId, contract, request } =
        await leaveDuringCompletion(how);
      failNextCompletion = true;
      request.letGo();
      await waitFor(() => expect(failNextCompletion).toBe(false));
      await pause();
      expect(results()).toEqual([]);

      expect(await open(campaignId)).toBe(true);
      await expectCountedOnce(campaignId, contract);
    },
    120_000,
  );

  it('keeps the receipt until the server identifies the battle in that encounter', async () => {
    const { campaignId, contract, request } =
      await leaveDuringCompletion('settled');
    request.letGo();
    await waitFor(() => expect(sent('PATCH')).toHaveLength(1));
    const pending = await matchLogStorage.getPendingOutcomes();
    expect(pending.map(({ matchId }) => matchId)).toEqual(fought());
    const server = jest.mocked(globalThis.fetch);
    const send = server.getMockImplementation()!;
    const unknown = [
      () => ({}),
      (encounter: IEncounter) => ({
        encounter: { ...encounter, id: 'other', gameSessionId: 'other-battle' },
      }),
      (encounter: IEncounter) => ({
        encounter: { ...encounter, gameSessionId: undefined },
      }),
      (encounter: IEncounter) => ({
        encounter: { ...encounter, gameSessionId: '  ' },
      }),
      (encounter: IEncounter) => ({
        encounter: {
          ...encounter,
          status: 'unknown',
          gameSessionId: 'other-battle',
        },
      }),
    ];
    try {
      for (const changed of unknown) {
        server.mockImplementation(async (input, init) => {
          const answer = await send(input, init);
          if (!/^\/api\/encounters\/[^/]+$/.test(String(input))) return answer;
          const { encounter } = (await answer.json()) as {
            encounter: IEncounter;
          };
          return {
            ...answer,
            json: async () => changed(encounter),
          } as Response;
        });
        await expect(deliverKeptBattles(campaignId)).rejects.toThrow(
          /encounter/i,
        );
        expect(await matchLogStorage.getPendingOutcomes()).toEqual(pending);
        expect(results()).toEqual([]);
        expect(sent('PATCH')).toHaveLength(1);
      }
    } finally {
      server.mockImplementation(send);
    }
    expect(await open(campaignId)).toBe(true);
    await expectCountedOnce(campaignId, contract);
  }, 120_000);

  it('drops a kept battle whose encounter has another one by now', async () => {
    const { campaignId, request } = await leaveDuringCompletion('settled');
    request.letGo();
    await pause();
    const [{ matchId }] = await matchLogStorage.getPendingOutcomes();
    expect(matchId).toBe(fought()[0]);
    const server = jest.mocked(globalThis.fetch);
    const send = server.getMockImplementation()!;
    server.mockImplementation(async (input, init) => {
      const answer = await send(input, init);
      if (!/^\/api\/encounters\/[^/]+$/.test(String(input))) return answer;
      const text = JSON.stringify(await answer.json());
      return {
        ...answer,
        json: async () =>
          JSON.parse(text.replaceAll(matchId, 'another-battle')),
      } as Response;
    });

    expect(await open(campaignId)).toBe(true);
    await waitFor(async () =>
      expect(await matchLogStorage.getPendingOutcomes()).toEqual([]),
    );
    expect(results()).toEqual([]);
  }, 120_000);

  it('keeps a result the storage had no room for when its campaign is left during the send', async () => {
    const { campaignId, contract, launch } = await begin('settled');
    const link = held('linked');
    const full = fillStorage();
    await launch(campaignId, contract);
    await link.asked;
    const save = holdRequest(/^\/api\/campaigns\/[^/]+$/, 'PUT');
    link.letGo();
    await save.asked;
    expect(results()).toEqual(fought());
    cleanup();
    // No room to keep the unsaved result aside: its campaign stays open.
    expect(await open(OTHER)).toBe(false);
    expect(store().campaign?.id).toBe(campaignId);
    expect(results()).toEqual(fought());

    full.mockRestore();
    const opening = open(OTHER);
    await pause();
    campaignSaveDown = () => true;
    save.letGo();
    expect(await opening).toBe(true);
    await pause();
    expect(results()).toEqual([]);

    campaignSaveDown = () => false;
    expect(await open(campaignId)).toBe(true);
    await expectCountedOnce(campaignId, contract);
  }, 120_000);

  it('opens a battle whose campaign was closed for a player who stayed, and counts it later', async () => {
    const { campaignId, contract, launch } = await begin('auto-resolved');
    const request = held('completed');
    await launch(campaignId, contract);
    await request.asked;
    useCampaignStore().setState({ campaign: null });
    request.letGo();
    await waitFor(() => expect(mockPush).toHaveBeenCalledTimes(1), {
      timeout: 12_000,
    });
    expect(results()).toEqual([]);
    expect(await open(campaignId)).toBe(true);
    await expectCountedOnce(campaignId, contract);
  }, 120_000);

  describe('and a battle that follows it', () => {
    const [UNIT, OTHER_UNIT] = ['ff-roster-unit-1', 'ff-roster-unit-2'];
    const receipts = async () =>
      (await matchLogStorage.getPendingOutcomes()).map(
        ({ matchId }) => matchId,
      );
    const damaged = () => Object.keys(store().campaign!.unitCombatStates ?? {});
    /** Puts `answer()`, when there is one, in place of what the server has. */
    function encounterReads(answer: () => Response | null): void {
      const server = jest.mocked(globalThis.fetch);
      const send = server.getMockImplementation()!;
      server.mockImplementation(async (input, init) => {
        if (
          (init?.method ?? 'GET') === 'GET' &&
          /^\/api\/encounters\/[^/]+$/.test(String(input))
        ) {
          const instead = answer();
          if (instead) return instead;
        }
        return send(input, init);
      });
    }
    const noAnswer = (): never => {
      throw new TypeError('network down');
    };
    const UNCHECKED =
      'A finished battle could not be checked. Check that MekStation is running, then try again.';
    /** Starts a battle of another encounter with the same units. */
    async function startAnother(started: SettlementLaunch): Promise<string[]> {
      const told: string[] = [];
      const encounterId = 'another-encounter';
      await launchPreBattle(
        'auto',
        {
          ...started,
          linkage: { ...started.linkage!, encounterId },
          reviewedRules: { ...started.reviewedRules!, encounterId },
          showToast: ({ message }) => void told.push(message),
        },
        { current: null },
        new AbortController().signal,
      );
      return told;
    }
    /** The first battle destroyed the unit: it cannot fight in another one. */
    async function expectNoSecondFight(
      started: SettlementLaunch,
    ): Promise<void> {
      expect(await startAnother(started)).toEqual([
        expect.stringMatching(/is destroyed and cannot deploy/),
      ]);
      expect(fought()).toHaveLength(1);
      expect(store().processedBattleIds).toEqual(fought());
      expect(damaged()).toEqual([UNIT]);
      expect(await receipts()).toEqual([]);
    }

    it('starts with the damage of the kept one', async () => {
      const { started, request } = await leaveDuringCompletion('settled');
      request.letGo();
      await pause();
      expect(await receipts()).toEqual(fought());
      // From a page of the other campaign: this opens the battle's own one.
      expect(store().campaign!.id).toBe(OTHER);
      await expectNoSecondFight(started);
    }, 120_000);

    it('starts when the kept one left its units fit to go', async () => {
      const { matchId, started } = await leavePlayedLink();
      await playToTheEnd(matchId);
      expect(store().campaign!.id).toBe(OTHER);
      expect(await opening(started)).toHaveLength(1);
      expect(store().processedBattleIds).toEqual([matchId]);
      expect(damaged()).toEqual([UNIT]);
      expect(await receipts()).toEqual([]);
    }, 120_000);

    it('waits for one that is still being stored', async () => {
      const { contract, launch, campaignId, started } = await begin('settled');
      const request = held('linked');
      await launch(campaignId, contract);
      await request.asked;
      const ready = jest.fn();
      const second = expectNoSecondFight(started).then(ready);
      await pause();
      expect(ready).not.toHaveBeenCalled();
      expect(damaged()).toEqual([]);
      request.letGo();
      await second;
    }, 120_000);

    it('does not start while the result cannot be brought, which stays kept', async () => {
      const { campaignId, contract, started, request } =
        await leaveDuringCompletion('settled');
      request.letGo();
      await pause();
      let down = true;
      encounterReads(() => (down ? noAnswer() : null));
      expect(await open(campaignId)).toBe(true);
      expect(await startAnother(started)).toEqual([UNCHECKED]);
      expect(fought()).toHaveLength(1);
      expect(await receipts()).toEqual(fought());
      expect(results()).toEqual([]);
      expect(damaged()).toEqual([]);
      expect(store().processedBattleIds).toEqual([]);

      down = false;
      expect(await open(OTHER)).toBe(true);
      expect(await open(campaignId)).toBe(true);
      await expectCountedOnce(campaignId, contract);
    }, 120_000);

    it('does not start while the campaign does not take the result', async () => {
      const { campaignId, started, request } =
        await leaveDuringCompletion('settled');
      request.letGo();
      await pause();
      const queue = store().enqueueOutcome;
      useCampaignStore().setState({
        enqueueOutcome: () => {
          throw new Error('not now');
        },
      });
      expect(await open(campaignId)).toBe(true);
      expect(await startAnother(started)).toEqual([
        expect.stringMatching(/could not be put on the campaign/),
      ]);
      expect(fought()).toHaveLength(1);
      expect(await receipts()).toEqual(fought());
      expect(store().processedBattleIds).toEqual([]);
      useCampaignStore().setState({ enqueueOutcome: queue });
      await expectNoSecondFight(started);
    }, 120_000);

    it('finds the units of a played one that is opened before its result came', async () => {
      const { campaignId, contract, matchId } = await leavePlayedLink();
      await playToTheEnd(matchId);
      let down = true;
      encounterReads(() => (down ? noAnswer() : null));
      expect(await open(campaignId)).toBe(true);
      await waitFor(() => expect(unitsOf(matchId)).toEqual(LINKED_UNITS));
      await pause();
      expect(results()).toEqual([]);
      expect(await receipts()).toEqual([matchId]);

      // To look at it publishes it, with the server still away.
      useGameplayStore.getState().reset();
      await useGameplayStore.getState().loadSession(matchId);
      await waitFor(() => expect(results()).toEqual([matchId]));
      down = false;
      await expectUnitsCounted(campaignId, contract, matchId);
    }, 120_000);

    it('finds those units however long ago it was begun', async () => {
      const { campaignId, matchId } = await leavePlayedLink();
      await playToTheEnd(matchId);
      const read = matchLogStorage.getMatchMetadata;
      jest
        .spyOn(matchLogStorage, 'getMatchMetadata')
        .mockImplementation(async (id) =>
          JSON.parse(
            JSON.stringify(await read(id)).replace(
              /"recordedOn":"[^"]*"/,
              '"recordedOn":"3000-01-01T00:00:00.000Z"',
            ),
          ),
        );
      encounterReads(noAnswer);
      expect(await open(campaignId)).toBe(true);
      await waitFor(() => expect(unitsOf(matchId)).toEqual(LINKED_UNITS));
    }, 120_000);

    it('has the units of a played one back when another replaced that', async () => {
      const { campaignId, matchId } = await leavePlayedLink();
      await playToTheEnd(matchId);
      const [link] = jest
        .mocked(globalThis.fetch)
        .mock.calls.map(([url]) => String(url))
        .filter((url) => url.endsWith('/session'));
      const response = await fetch(link.replace(/\/session$/, ''));
      const { encounter: linked } = await response.json();
      let answer: () => Response | null = noAnswer;
      encounterReads(() => answer());
      expect(await open(campaignId)).toBe(true);
      await waitFor(() => expect(unitsOf(matchId)).toEqual(LINKED_UNITS));
      const encounter = { ...linked, gameSessionId: 'another-battle' };
      answer = () =>
        ({
          ok: true,
          status: 200,
          headers: new Headers(),
          json: async () => ({ encounter }),
        }) as Response;
      expect(await open(OTHER)).toBe(true);
      expect(await open(campaignId)).toBe(true);
      await waitFor(async () => expect(await receipts()).toEqual([]));
      expect(results()).toEqual([]);
      expect(unitsOf(matchId)).toEqual([]);
    }, 120_000);

    /** Launches a prepared battle, and gives what the player was told. */
    async function startAgain(
      page: SettlementLaunch,
      mode: 'auto' | 'interactive' = 'auto',
      pending: Parameters<typeof launchPreBattle>[2] = { current: null },
    ): Promise<string[]> {
      const told: string[] = [];
      await launchPreBattle(
        mode,
        { ...page, showToast: ({ message }) => void told.push(message) },
        pending,
        new AbortController().signal,
      );
      return told;
    }
    const encounterStatusOf = async (page: SettlementLaunch) => {
      const answer = await fetch(
        `/api/encounters/${page.linkage!.encounterId!}`,
      );
      return ((await answer.json()) as { encounter: IEncounter }).encounter
        .status;
    };
    /**
     * No link is answered, and no question about it, until the server is
     * `found` again. The links reach the server, or they do not.
     */
    function loseLinks(arrive: boolean): { found: () => void } {
      let lost = true;
      const server = jest.mocked(globalThis.fetch);
      const send = server.getMockImplementation()!;
      server.mockImplementation(async (input, init) => {
        const link =
          init?.method === 'POST' && String(input).endsWith('/session');
        if (!link || !lost) return send(input, init);
        if (arrive) await send(input, init);
        return noAnswer();
      });
      // Before the launch it can still be read.
      encounterReads(() => (lost && fought().length > 0 ? noAnswer() : null));
      return { found: () => void (lost = false) };
    }

    /** A battle that is prepared with one unit, and could be with another. */
    async function preparedWithOne() {
      const { campaignId, contract } = seedCampaign(2);
      expect(await open(campaignId)).toBe(true);
      const battle = () =>
        (store().campaign!.missions.get(contract.id) as IContract).battles![0];
      const prepare = (unitId: string) =>
        prepareContractBattleSettlement({
          campaign: store().campaign!,
          missionId: contract.id,
          battle: battle(),
          selectedRosterUnitIds: [unitId],
          router: { push: mockPush } as never,
          onSilent: jest.fn(),
          isHere: () => true,
          left: new AbortController().signal,
        });
      return { battle, prepare, old: await prepare(UNIT) };
    }

    it('is not prepared with other units while its result is kept', async () => {
      const { battle, prepare, old } = await preparedWithOne();
      let down = true;
      failNextCompletion = true;
      await launchPreBattle(
        'auto',
        { ...old, showToast: jest.fn() },
        { current: null },
        new AbortController().signal,
      );
      expect(await receipts()).toEqual(fought());
      encounterReads(() => (down ? noAnswer() : null));
      await expect(prepare(OTHER_UNIT)).rejects.toThrow(UNCHECKED);
      expect(await receipts()).toEqual(fought());
      expect(results()).toEqual([]);
      down = false;
      await expect(prepare(OTHER_UNIT)).rejects.toThrow(
        'Its result is waiting',
      );
      expect(battle().encounterId).toBe(old.linkage!.encounterId);
      expect(results()).toEqual(fought());
      expect(fought()).toHaveLength(1);
    }, 120_000);

    let endLate: (() => Promise<unknown>) | undefined;
    afterEach(async () => {
      // A failed test leaves no launch behind for the next ones to wait on.
      await endLate?.();
      endLate = undefined;
    });

    /**
     * One is launched, and its link answer waits, whether the server has the
     * link or not. Then: the same with others.
     */
    async function launchedLate(arrives = true) {
      const { battle, prepare, old } = await preparedWithOne();
      const linked = Promise.withResolvers<void>();
      const answer = Promise.withResolvers<Response | null>();
      const server = jest.mocked(globalThis.fetch);
      const send = server.getMockImplementation()!;
      let first = true;
      server.mockImplementation(async (input, init) => {
        const link =
          init?.method === 'POST' && String(input).endsWith('/session');
        if (!link || !first) return send(input, init);
        first = false;
        const stored = arrives ? await send(input, init) : null;
        linked.resolve();
        return (await answer.promise) ?? stored ?? noAnswer();
      });
      const told: string[] = [];
      const launched = launchPreBattle(
        'auto',
        { ...old, showToast: ({ message }) => void told.push(message) },
        { current: null },
        new AbortController().signal,
      );
      endLate = () => {
        answer.resolve(null);
        return launched;
      };
      await linked.promise;
      const again = prepare(OTHER_UNIT).then(
        ({ linkage }) => linkage!.encounterId!,
        (error: Error) => error,
      );
      await pause();
      const page = old;
      return {
        again,
        answer,
        battle,
        launched,
        old: page.linkage!,
        page,
        told,
      };
    }

    it('is not prepared with other units while the link answer is late', async () => {
      const { again, answer, battle, launched, old, told } =
        await launchedLate();
      expect(battle().encounterId).toBe(old.encounterId);
      answer.resolve(null);
      await launched;
      expect(told).toEqual([expect.stringMatching(/^Battle resolved/)]);
      expect(await again).toEqual(
        expect.objectContaining({
          message: expect.stringMatching(/Its result is waiting/),
        }),
      );
      expect(battle().encounterId).toBe(old.encounterId);
      expect(results()).toEqual(fought());
      expect(fought()).toHaveLength(1);
      await settleQueuedBattles();
      expect(damaged()).toEqual([UNIT]);
      expect(battle().matchId).toBe(fought()[0]);
    }, 120_000);

    it('is not prepared with other units when nobody knows of the link', async () => {
      const { again, answer, battle, launched, old, page, told } =
        await launchedLate();
      let down = true;
      encounterReads(() => (down ? noAnswer() : null));
      answer.reject(new TypeError('network down'));
      await launched;
      expect(told).toEqual(['network down']);
      expect(await again).toBeInstanceOf(Error);
      expect(battle().encounterId).toBe(old.encounterId);
      expect(results()).toEqual([]);
      expect(damaged()).toEqual([]);

      // It is kept, and no other battle starts before the server is back.
      expect(await receipts()).toEqual(fought());
      expect(await startAnother(page)).toEqual([UNCHECKED]);
      expect(fought()).toHaveLength(1);
      expect(await receipts()).toEqual(fought());
      down = false;
      expect(await startAnother(page)).toEqual([
        expect.stringMatching(/cannot deploy/),
      ]);
      expect(fought()).toHaveLength(1);
      expect(store().processedBattleIds).toEqual(fought());
      expect(damaged()).toEqual([UNIT]);
      expect(await receipts()).toEqual([]);
      expect(await encounterStatus()).toBe(EncounterStatus.Completed);
      expect(battle().matchId).toBe(fought()[0]);
    }, 120_000);

    it('counts one whose page was closed before the answer came', async () => {
      const { again, answer, launched } = await launchedLate();
      void again.catch(() => undefined);
      const campaignId = store().campaign!.id;
      expect(results()).toEqual([]);
      serveOther(campaignId);
      expect(await open(OTHER)).toBe(true);
      expect(await open(campaignId)).toBe(true);
      await waitFor(() => expect(results()).toEqual(fought()));
      await waitFor(async () => expect(await receipts()).toEqual([]));
      expect(await encounterStatus()).toBe(EncounterStatus.Completed);
      await settleQueuedBattles();
      const paid = money();
      // The page was still there after all: nothing counts twice.
      answer.resolve(null);
      await launched;
      await settleQueuedBattles();
      expect(results()).toEqual([]);
      expect(store().processedBattleIds).toEqual(fought());
      expect(money()).toEqual(paid);
    }, 120_000);

    it('counts when the server has the link and only its answer was lost', async () => {
      const { again, answer, battle, launched, old, told } =
        await launchedLate();
      answer.reject(new TypeError('network down'));
      await launched;
      expect(told).toEqual([expect.stringMatching(/^Battle resolved/)]);
      expect(await again).toEqual(
        expect.objectContaining({
          message: expect.stringMatching(/Its result is waiting/),
        }),
      );
      expect(battle().encounterId).toBe(old.encounterId);
      expect(fought()).toHaveLength(1);
      expect(results()).toEqual(fought());
      expect(await receipts()).toEqual([]);
      expect(await encounterStatus()).toBe(EncounterStatus.Completed);
    }, 120_000);

    it('was not fought when its link never reached the server', async () => {
      const { old } = await preparedWithOne();
      const server = jest.mocked(globalThis.fetch);
      const send = server.getMockImplementation()!;
      server.mockImplementation(async (input, init) =>
        init?.method === 'POST' && String(input).endsWith('/session')
          ? noAnswer()
          : send(input, init),
      );
      const told: string[] = [];
      await launchPreBattle(
        'auto',
        { ...old, showToast: ({ message }) => void told.push(message) },
        { current: null },
        new AbortController().signal,
      );
      expect(told).toEqual(['network down']);
      expect(results()).toEqual([]);
      expect(await encounterStatus()).toBe(EncounterStatus.Ready);

      // Nor after a new start of the browser, and it stops no other battle.
      const campaignId = store().campaign!.id;
      server.mockImplementation(send);
      serveOther(campaignId);
      expect(await open(OTHER)).toBe(true);
      expect(await open(campaignId)).toBe(true);
      await pause();
      expect(await deliverKeptBattles(campaignId)).toEqual([]);
      expect(results()).toEqual([]);
      expect(await startAgain(old)).toEqual([
        expect.stringMatching(/^Battle resolved/),
      ]);
      const [lost, next] = fought();
      expect(next).not.toBe(lost);
      expect(results()).toEqual([next]);
      // The encounter is over with the other one: the first can never have it.
      await deliverKeptBattles(campaignId);
      expect(await receipts()).toEqual([]);
      expect(results()).toEqual([next]);
    }, 120_000);

    it.each(['auto', 'interactive'] as const)(
      'goes on with the same battle (%s) when it is tried again',
      async (mode) => {
        const { old } = await preparedWithOne();
        const pending = { current: null };
        const lost = loseLinks(true);
        expect(await startAgain(old, mode, pending)).toEqual(['network down']);
        lost.found();
        expect(await startAgain(old, mode, pending)).toEqual([]);
        expect(mockPush).toHaveBeenCalledTimes(1);
        expect(mockPush.mock.calls[0][0]).toContain(fought()[0]);
        expect(new Set(fought()).size).toBe(1);
        expect(results()).toEqual(mode === 'auto' ? [fought()[0]] : []);
      },
      120_000,
    );

    it.each(['auto', 'interactive'] as const)(
      'leaves the encounter to a battle begun since then when one (%s) is tried again',
      async (mode) => {
        const { battle, old } = await preparedWithOne();
        const pending = { current: null };
        const lost = loseLinks(false);
        expect(await startAgain(old, mode, pending)).toEqual(['network down']);
        lost.found();
        expect(await startAgain(old, 'interactive')).toEqual([
          'Launching interactive battle...',
        ]);
        const [first, since] = fought();
        expect(since).not.toBe(first);

        expect(await startAgain(old, mode, pending)).toEqual([
          'This encounter has another battle or other rules by now, so this battle does not count. Check the encounter, then launch again.',
        ]);
        expect(pending.current).toBeNull();
        expect(await receipts()).toEqual([]);
        expect(results()).toEqual([]);
        // The other one is still the battle of the encounter, and counts.
        expect((await findUnfinishedBattles()).battles).toEqual([
          expect.objectContaining({ id: since }),
        ]);
        await playToTheEnd(since);
        await waitFor(() => expect(results()).toEqual([since]));
        await settleQueuedBattles();
        expect(battle().matchId).toBe(since);
      },
      120_000,
    );

    it('is not given up while it takes the place of one in progress', async () => {
      const { old } = await preparedWithOne();
      expect(await startAgain(old, 'interactive')).toHaveLength(1);
      const [before] = fought();
      const link = held('linked');
      const told = startAgain(old);
      await link.asked;
      // Another page of the campaign looks now: the server still has the first.
      const campaignId = store().campaign!.id;
      expect(await deliverKeptBattles(campaignId)).toEqual([]);
      expect(await receipts()).toHaveLength(1);
      expect(await receipts()).not.toContain(before);
      link.letGo();
      expect(await told).toEqual([expect.stringMatching(/^Battle resolved/)]);
      expect(results()).toEqual([fought()[1]]);
      expect(await receipts()).toEqual([]);
    }, 120_000);

    it.each([
      ['counts', 'had confirmed', true],
      ['does not count', 'never confirmed', false],
    ])(
      '%s when the encounter is gone and the server %s the link',
      async (_counts, _how, confirmed) => {
        const { old } = await preparedWithOne();
        if (confirmed) failNextCompletion = true;
        else loseLinks(true);
        expect(await startAgain(old)).toHaveLength(1);
        expect(await receipts()).toEqual([fought()[0]]);
        encounterReads(
          () =>
            ({
              ok: false,
              status: 404,
              headers: new Headers(),
              json: async () => ({ error: 'Encounter not found' }),
            }) as Response,
        );
        await deliverKeptBattles(store().campaign!.id);
        expect(results()).toEqual(confirmed ? [fought()[0]] : []);
      },
      120_000,
    );

    it('asks the server for nothing when it cannot be stored', async () => {
      const { old } = await preparedWithOne();
      jest
        .spyOn(matchLogStorage, 'appendEvent')
        .mockRejectedValue(new Error('no room'));
      expect(await startAgain(old)).toEqual([
        expect.stringMatching(/Check browser storage/),
      ]);
      expect(fought()).toEqual([]);
      expect(results()).toEqual([]);
      expect(await encounterStatusOf(old)).toBe(EncounterStatus.Ready);
    }, 120_000);

    /** The server refuses to complete an encounter while `refuses()`. */
    function completions(refuses: () => boolean, status = 500): void {
      const server = jest.mocked(globalThis.fetch);
      const send = server.getMockImplementation()!;
      server.mockImplementation(async (input, init) =>
        init?.method === 'PATCH' &&
        String(input).endsWith('/session') &&
        refuses()
          ? ({
              ok: false,
              status,
              headers: new Headers(),
              json: async () => ({ success: false, error: 'Not now.' }),
            } as Response)
          : send(input, init),
      );
    }
    const money = () => store().campaign!.finances;

    it('counts a played one at once and completes it after a single failure', async () => {
      const { campaignId, contract, matchId } = await leavePlayedLink();
      await playToTheEnd(matchId);
      failNextCompletion = true;
      expect(await open(campaignId)).toBe(true);
      await waitFor(() => expect(failNextCompletion).toBe(false));
      await pause();
      expect(results()).toEqual([matchId]);
      expect(unitsOf(matchId)).toEqual(LINKED_UNITS);
      expect(await receipts()).toEqual([matchId]);
      expect(await encounterStatus()).toBe(EncounterStatus.Launched);
      await settleQueuedBattles();
      const paid = money();
      const { lifecycle } = store().campaign!.missions.get(
        contract.id,
      ) as IContract;

      // Opened again, the receipt asks for the completion, and for no more.
      expect(await open(OTHER)).toBe(true);
      expect(await open(campaignId)).toBe(true);
      await waitFor(async () => expect(await receipts()).toEqual([]));
      expect(await encounterStatus()).toBe(EncounterStatus.Completed);
      expect(results()).toEqual([]);
      expect(store().processedBattleIds).toEqual([matchId]);
      expect(money()).toEqual(paid);
      expect(
        (store().campaign!.missions.get(contract.id) as IContract).lifecycle,
      ).toEqual(lifecycle);
      expect(unitsOf(matchId)).toEqual([]);
    }, 120_000);

    it('keeps the receipt of a played one through its end and every look at it', async () => {
      const { campaignId, matchId } = await leavePlayedLink();
      expect(await open(campaignId)).toBe(true);
      await waitFor(() => expect(unitsOf(matchId)).toEqual(LINKED_UNITS));
      let refuses = true;
      completions(() => refuses);
      const asked = () => sent('PATCH').length;
      await playToTheEnd(matchId);
      await waitFor(() => expect(asked()).toBe(1));
      await pause();
      expect(results()).toEqual([matchId]);
      expect(await receipts()).toEqual([matchId]);

      const look = async () => {
        useGameplayStore.getState().reset();
        await useGameplayStore.getState().loadSession(matchId);
      };
      await look();
      await waitFor(() => expect(asked()).toBe(2));
      await pause();
      expect(await receipts()).toEqual([matchId]);
      expect(await encounterStatus()).toBe(EncounterStatus.Launched);

      refuses = false;
      await look();
      await waitFor(async () => expect(await receipts()).toEqual([]));
      expect(await encounterStatus()).toBe(EncounterStatus.Completed);
      expect(results()).toEqual([matchId]);
    }, 120_000);

    it('counts one fought in one go that the server never completes', async () => {
      const { campaignId, started, request } =
        await leaveDuringCompletion('settled');
      completions(() => true, 409);
      failNextCompletion = true;
      request.letGo();
      await pause();
      expect(await receipts()).toEqual(fought());
      expect(await open(campaignId)).toBe(true);
      await waitFor(() => expect(results()).toEqual(fought()));
      expect(await startAnother(started)).toEqual([
        expect.stringMatching(/is destroyed and cannot deploy/),
      ]);
      expect(store().processedBattleIds).toEqual(fought());
      expect(damaged()).toEqual([UNIT]);
      expect(await receipts()).toEqual(fought());
      expect(await encounterStatus()).toBe(EncounterStatus.Launched);
    }, 120_000);

    it('stays off a campaign that went back to before it', async () => {
      const { campaignId, matchId } = await leavePlayedLink();
      expect(await open(campaignId)).toBe(true);
      await waitFor(() => expect(unitsOf(matchId)).toEqual(LINKED_UNITS));
      let refuses = true;
      completions(() => refuses);
      await playToTheEnd(matchId);
      await waitFor(() => expect(sent('PATCH')).toHaveLength(1));
      await pause();
      expect(await receipts()).toEqual([matchId]);
      // What the server answers after such a correction, for this battle.
      const lost = { battleIds: [matchId], recountedBattleIds: [] };
      useCampaignStore().setState((state) => ({
        pendingBattleOutcomes: [],
        campaign: {
          ...state.campaign!,
          pendingBattleOutcomes: [],
          battleUnitManifests: {},
          battleCorrections: [{ matchId: 'corrected', lost } as never],
        },
      }));
      useGameplayStore.getState().reset();
      await useGameplayStore.getState().loadSession(matchId);
      await waitFor(() => expect(sent('PATCH')).toHaveLength(2));
      await deliverKeptBattles(campaignId);
      expect(results()).toEqual([]);
      expect(unitsOf(matchId)).toEqual([]);
      refuses = false;
      await deliverKeptBattles(campaignId);
      expect(await receipts()).toEqual([]);
      expect(results()).toEqual([]);
      expect(damaged()).toEqual([]);
    }, 120_000);

    it('holds back only the units and pilots of one that cannot be read', async () => {
      const { prepare } = await preparedWithOne();
      const other = await prepare(OTHER_UNIT);
      const old = await prepare(UNIT);
      failNextCompletion = true;
      await launchPreBattle(
        'auto',
        { ...old, showToast: jest.fn() },
        { current: null },
        new AbortController().signal,
      );
      const [matchId] = fought();
      expect(await receipts()).toEqual([matchId]);
      const read = matchLogStorage.getEventsForMatch;
      jest
        .spyOn(matchLogStorage, 'getEventsForMatch')
        .mockImplementation(async (id) => {
          const events = await read(id);
          return id === matchId ? events.filter((_, at) => at !== 1) : events;
        });
      const unreadable = [expect.stringMatching(/cannot be read/)];
      expect(await startAnother(old)).toEqual(unreadable);
      // Its pilot stays with it, also in another unit.
      const [seat] = other.playerForce!.assignments;
      const [lostSeat] = old.playerForce!.assignments;
      expect(
        await startAnother({
          ...other,
          playerForce: {
            ...other.playerForce!,
            assignments: [{ ...seat, pilotId: lostSeat.pilotId }],
          },
        }),
      ).toEqual(unreadable);
      // Anyone else gets as far as the server, which has no such encounter.
      expect(await startAnother(other)).toEqual(['Encounter not found']);
      // The battle itself is not fought again, and stays owed.
      await expect(prepare(OTHER_UNIT)).rejects.toThrow('cannot be read');
      expect(await receipts()).toEqual([matchId]);
      expect(results()).toEqual([]);
    }, 120_000);

    it('is prepared with other units when the server refused the link', async () => {
      const { again, answer, battle, launched, old, told } =
        await launchedLate(false);
      answer.resolve({
        ok: false,
        status: 409,
        headers: new Headers(),
        json: async () => ({ success: false, error: 'Rules changed.' }),
      } as Response);
      await launched;
      expect(told).toEqual(['Rules changed.']);
      const next = await again;
      expect(next).toEqual(expect.any(String));
      expect(next).not.toBe(old.encounterId);
      expect(battle().encounterId).toBe(next);
      // Refused is refused, also for a browser that starts again.
      expect(await receipts()).toEqual([]);
      expect(results()).toEqual([]);
    }, 120_000);
  });

  it('keeps no receipt of a battle outside a campaign', async () => {
    const { started } = await prepareSeededBattle();
    const { result } = renderHook(() =>
      usePreBattleLaunch({
        ...started,
        linkage: { encounterId: started.linkage!.encounterId },
        showToast: jest.fn(),
      }),
    );
    act(() => void result.current('auto'));
    await waitFor(() => expect(mockPush).toHaveBeenCalled(), {
      timeout: 12_000,
    });
    expect(await matchLogStorage.getPendingOutcomes()).toEqual([]);
    expect(results()).toEqual([]);
  }, 120_000);

  /** A battle to play whose link the server answers with another campaign open. */
  async function leavePlayedLink() {
    const { campaignId, contract, started, launch } = await begin('played');
    const request = held('linked');
    await launch(campaignId, contract);
    await request.asked;
    cleanup();
    expect(await open(OTHER)).toBe(true);
    request.letGo();
    const [matchId] = fought();
    await waitFor(async () =>
      expect(await matchLogStorage.getActiveMatches()).toEqual([
        expect.objectContaining({ matchId }),
      ]),
    );
    await pause();
    expect(mockPush).not.toHaveBeenCalled();
    expect(store().campaign?.battleUnitManifests ?? {}).toEqual({});
    return { campaignId, contract, started, matchId };
  }
  const unitsOf = (matchId: string) =>
    Object.values(
      store().campaign?.battleUnitManifests?.[matchId]?.units ?? {},
    );
  const LINKED_UNITS = [
    expect.objectContaining({ rosterUnitId: 'ff-roster-unit-1' }),
  ];
  /** The player goes back to the battle and ends it. */
  async function playToTheEnd(matchId: string): Promise<void> {
    await useGameplayStore.getState().loadSession(matchId);
    const battle = useGameplayStore.getState().interactiveSession!;
    battle.concede(GameSide.Opponent);
    // From then on it is no battle in progress.
    await waitFor(async () =>
      expect(await matchLogStorage.getMatchMetadata(matchId)).toMatchObject({
        status: 'completed',
      }),
    );
  }
  async function expectUnitsCounted(
    campaignId: string,
    contract: IContract,
    matchId: string,
  ): Promise<void> {
    await waitFor(() => expect(results()).toEqual([matchId]));
    expect(unitsOf(matchId)).toEqual(LINKED_UNITS);
    await settleQueuedBattles();
    const war = store().campaign!.missions.get(contract.id) as IContract;
    expect(war.battles![0].matchId).toBe(matchId);
    expect(Object.keys(store().campaign!.unitCombatStates ?? {})).toEqual([
      'ff-roster-unit-1',
    ]);
    // Counted, its units are in no battle, and stay so.
    expect(await open(OTHER)).toBe(true);
    expect(await open(campaignId)).toBe(true);
    await pause();
    expect(unitsOf(matchId)).toEqual([]);
    expect(store().processedBattleIds).toEqual([matchId]);
  }

  it('gives a battle to play its units when its campaign opens again', async () => {
    const { campaignId, contract, matchId } = await leavePlayedLink();
    // Another campaign that opens now gets nothing of it.
    expect(await open(OTHER)).toBe(true);
    await pause();
    expect(unitsOf(matchId)).toEqual([]);
    expect(await open(campaignId)).toBe(true);
    await waitFor(() => expect(unitsOf(matchId)).toEqual(LINKED_UNITS));
    expect(results()).toEqual([]);
    await playToTheEnd(matchId);
    await expectUnitsCounted(campaignId, contract, matchId);
  }, 120_000);

  it('counts the units of a battle played to its end before its campaign opens again', async () => {
    const { campaignId, contract, matchId } = await leavePlayedLink();
    await playToTheEnd(matchId);
    expect(results()).toEqual([]);
    expect(await open(campaignId)).toBe(true);
    await expectUnitsCounted(campaignId, contract, matchId);
  }, 120_000);

  it('adds the units to a waiting result when they could not be read before', async () => {
    const { campaignId, contract, matchId } = await leavePlayedLink();
    const unread = jest
      .spyOn(matchLogStorage, 'getActiveMatches')
      .mockRejectedValue(new Error('storage gone'));
    expect(await open(campaignId)).toBe(true);
    await pause();
    await playToTheEnd(matchId);
    await waitFor(() => expect(results()).toEqual([matchId]));
    await waitFor(async () =>
      expect(await matchLogStorage.getPendingOutcomes()).toEqual([]),
    );
    expect(unitsOf(matchId)).toEqual([]);
    unread.mockRestore();
    expect(await open(OTHER)).toBe(true);
    expect(await open(campaignId)).toBe(true);
    await waitFor(() => expect(unitsOf(matchId)).toEqual(LINKED_UNITS));
    await expectUnitsCounted(campaignId, contract, matchId);
  }, 120_000);

  it('brings back no units of a battle begun too long ago', async () => {
    const { campaignId, matchId } = await leavePlayedLink();
    const read = matchLogStorage.getMatchMetadata;
    const asked = jest
      .spyOn(matchLogStorage, 'getMatchMetadata')
      .mockImplementation(async (id) =>
        JSON.parse(
          JSON.stringify(await read(id)).replace(
            /"recordedOn":"[^"]*"/,
            '"recordedOn":"3000-01-01T00:00:00.000Z"',
          ),
        ),
      );
    expect(await open(campaignId)).toBe(true);
    await waitFor(() => expect(asked).toHaveBeenCalledWith(matchId));
    await pause();
    expect(unitsOf(matchId)).toEqual([]);
  }, 120_000);
});

describe('a played battle whose tab closes once its ending is saved', () => {
  const store = () => useCampaignStore().getState();
  const results = () =>
    store().pendingBattleOutcomes.map(({ report }) => report.winner);
  const pause = (ms = 500) => new Promise((resolve) => setTimeout(resolve, ms));
  const receipts = async () =>
    (await matchLogStorage.getPendingOutcomes()).map(({ matchId }) => matchId);

  /** A contract battle on the board, its campaign saved on the server. */
  async function play() {
    const { campaignId, contract, started } = await prepareSeededBattle();
    await launchPreBattle(
      'interactive',
      { ...started, showToast: jest.fn() },
      { current: null },
      new AbortController().signal,
    );
    await matchLogStorage.flushPendingWrites();
    expect(
      (await useCampaignPersistenceStore.getState().saveCampaign()).status,
    ).toBe('saved');
    const battle = useGameplayStore.getState().interactiveSession!;
    return { campaignId, contract, battle, id: battle.getSession().id };
  }

  /** The ending is stored, and the page is gone before it hears of it. */
  async function endAndClose(end: () => void): Promise<void> {
    const append = matchLogStorage.appendEvent;
    const stored: Promise<unknown>[] = [];
    const answers = jest
      .spyOn(matchLogStorage, 'appendEvent')
      .mockImplementation((...args) => {
        stored.push(append(...args));
        return new Promise(() => undefined);
      });
    end();
    await Promise.all(stored);
    await pause(50);
    answers.mockRestore();
    closePage();
  }

  function closePage(): void {
    cleanup();
    useGameplayStore.getState().reset();
    uninstallCampaignPersistenceWiring();
    useCampaignPersistenceStore.getState().reset();
    resetCampaignStore();
  }

  /** Any page of the campaign, opened by its address. */
  async function reopen(campaignId: string): Promise<void> {
    const router = {
      query: { id: campaignId },
      asPath: `/gameplay/campaigns/${campaignId}`,
    };
    const { result } = renderHook(() => {
      const state = useStore(useCampaignStore());
      return useCampaignRouteLoader({
        campaign: state.campaign,
        isClient: true,
        router,
        rehydratedCampaignId: state.rehydratedCampaignId,
      });
    });
    await waitFor(() => {
      expect(result.current.campaign?.id).toBe(campaignId);
      expect(
        useCampaignPersistenceStore.getState().baseVersion,
      ).toBeGreaterThan(0);
    });
  }

  async function expectCountedOnce(
    { campaignId, contract, id }: Awaited<ReturnType<typeof play>>,
    winner: GameSide,
  ): Promise<void> {
    await waitFor(() => expect(results()).toEqual([winner]), {
      timeout: 12_000,
    });
    const [outcome] = store().pendingBattleOutcomes;
    expect(outcome.matchId).toBe(id);
    expect(outcome.contractId).toBe(contract.id);
    expect(outcome.report.log.map((event) => event.id)).toEqual(
      (await matchLogStorage.getEventsForMatch(id)).map((event) => event.id),
    );
    await waitFor(async () => expect(await receipts()).toEqual([]));
    await settleQueuedBattles();
    const war = store().campaign!.missions.get(contract.id) as IContract;
    expect(war.battles![0].matchId).toBe(id);
    expect(store().processedBattleIds).toEqual([id]);
    expect(
      (await useCampaignPersistenceStore.getState().saveCampaign()).status,
    ).toBe('saved');
    closePage();
    await reopen(campaignId);
    await pause();
    expect(results()).toEqual([]);
    expect(store().processedBattleIds).toEqual([id]);
  }

  /** What the page of a tab does once its battle is over. */
  const showEnd = (tab: InteractiveSession) =>
    renderHook(() =>
      useGameSessionLifecycle({
        router: { replace: jest.fn(async () => true) } as never,
        routeId: tab.getSession().id,
        matchId: null,
        session: tab.getSession(),
        interactiveSession: tab,
        isSpectatorMode: false,
        isCompletedForRedirect: true,
        isCampaignBound: true,
        loadSession: jest.fn(async () => {}),
      }),
    );
  const posts = () =>
    jest
      .mocked(globalThis.fetch)
      .mock.calls.filter(
        ([url, init]) =>
          init?.method === 'POST' &&
          /\/api\/(matches|replay-library\/encounter)$/.test(String(url)),
      )
      .map(([, init]) => JSON.parse(String(init!.body)));

  it('gives its campaign the result when that is opened again', async () => {
    const played = await play();
    await endAndClose(() => played.battle.concede(GameSide.Opponent));
    expect(await receipts()).toEqual([played.id]);
    expect(results()).toEqual([]);
    const tape = await matchLogStorage.getEventsForMatch(played.id);

    await reopen(played.campaignId);
    await expectCountedOnce(played, GameSide.Player);
    expect(await matchLogStorage.getEventsForMatch(played.id)).toEqual(tape);
  }, 120_000);

  it('gives it the saved result, not that of a tab left at an earlier turn', async () => {
    const played = await play();
    const left = await recoverInteractiveSession(played.id);
    played.battle.advancePhase();
    await matchLogStorage.flushPendingWrites();
    left.concede(GameSide.Player);
    left.getOutcome();
    await pause();
    expect(left.isGameOver()).toBe(true);
    expect(results()).toEqual([]);
    // Both share this page's log; reading it stands for a page of its own.
    await matchLogStorage.getEventsForMatch(played.id);

    await endAndClose(() => played.battle.concede(GameSide.Opponent));
    left.getOutcome();
    await reopen(played.campaignId);
    left.getOutcome();
    await expectCountedOnce(played, GameSide.Player);
  }, 120_000);

  it('gives it the result that fitted neither the browser nor the server', async () => {
    const played = await play();
    const full = fillStorage();
    campaignSaveDown = () => true;
    played.battle.concede(GameSide.Opponent);
    await waitFor(() => expect(results()).toEqual([GameSide.Player]));
    await pause();
    expect(await receipts()).toEqual([played.id]);
    closePage();
    full.mockRestore();
    campaignSaveDown = () => false;
    expect(results()).toEqual([]);

    await reopen(played.campaignId);
    await expectCountedOnce(played, GameSide.Player);
  }, 120_000);

  it('counts a result once that only the server had room for', async () => {
    const played = await play();
    const full = fillStorage();
    played.battle.concede(GameSide.Opponent);
    await waitFor(() => expect(results()).toEqual([GameSide.Player]));
    await pause(1_500);
    closePage();
    full.mockRestore();
    await reopen(played.campaignId);
    await expectCountedOnce(played, GameSide.Player);
  }, 120_000);

  it('posts nothing of a tab that another one went past, and then the real end', async () => {
    const { battle, id } = await play();
    const left = (await recoverInteractiveSession(id))!;
    battle.advancePhase();
    await pause();

    left.concede(GameSide.Player);
    showEnd(left);
    await pause();
    expect(left.isGameOver()).toBe(true);
    expect(posts()).toEqual([]);
    expect(results()).toEqual([]);

    // Both share this page's log; reading it stands for a page of its own.
    await matchLogStorage.getEventsForMatch(id);
    battle.concede(GameSide.Opponent);
    showEnd(battle);
    await waitFor(() => expect(posts()).toHaveLength(2));
    const encounter = posts().find(({ encounterId }) => encounterId);
    expect(encounter.winner).toBe(GameSide.Player);
    expect(results()).toEqual([GameSide.Player]);
  }, 120_000);

  it.each(['before', 'at'])(
    'counts one end everywhere after one failed save %s the end of a tab',
    async (when) => {
      const { battle, id } = await play();
      const left = (await recoverInteractiveSession(id))!;
      jest.spyOn(IDBObjectStore.prototype, 'add').mockImplementationOnce(() => {
        throw new Error('This save failed');
      });
      if (when === 'before') left.advancePhase();
      await pause(100);
      left.concede(GameSide.Player);
      showEnd(left);
      await waitFor(() => expect(posts()).toHaveLength(2));

      battle.advancePhase();
      await pause(100);
      battle.concede(GameSide.Opponent);
      showEnd(battle);
      await pause();
      expect(posts()).toHaveLength(2);
      const encounter = posts().find(({ encounterId }) => encounterId);
      expect(encounter.winner).toBe(GameSide.Opponent);
      expect(results()).toEqual([GameSide.Opponent]);
      expect((await matchLogStorage.getEventsForMatch(id)).at(-1)).toEqual(
        expect.objectContaining({
          type: GameEventType.GameEnded,
          payload: expect.objectContaining({ winner: GameSide.Opponent }),
        }),
      );
    },
    120_000,
  );

  it('reads the whole log of no other battle', async () => {
    const played = await play();
    // Battles outside a campaign, whose results nobody took.
    const others = Array.from({ length: 20 }, (_, index) => `other-${index}`);
    const events = await matchLogStorage.getEventsForMatch(played.id);
    for (const other of others) {
      const first = events[0];
      const payload = first.payload as { config: object };
      await matchLogStorage.appendEvent(other, {
        ...first,
        gameId: other,
        payload: {
          ...payload,
          config: { ...payload.config, campaignId: null },
        },
      } as IGameEvent);
      const last = {
        ...first,
        id: `${other}-end`,
        gameId: other,
        sequence: 1,
        type: GameEventType.GameEnded,
        payload: { winner: GameSide.Player, reason: 'concede' },
      } as IGameEvent;
      await matchLogStorage.appendEvent(
        other,
        last,
        createPendingOutcomePublication(other, last),
      );
    }
    await endAndClose(() => played.battle.concede(GameSide.Opponent));
    const whole = jest.spyOn(matchLogStorage, 'getEventsForMatch');
    const ends = jest.spyOn(matchLogStorage, 'getFirstAndLastEvent');
    await reopen(played.campaignId);
    await waitFor(() => expect(results()).toEqual([GameSide.Player]));
    await waitFor(async () => expect(await receipts()).toHaveLength(20));
    await waitFor(() =>
      expect(new Set(ends.mock.calls.map(([id]) => id)).size).toBe(21),
    );
    expect(new Set(whole.mock.calls.map(([id]) => id))).toEqual(
      new Set([played.id]),
    );
  }, 120_000);
});
