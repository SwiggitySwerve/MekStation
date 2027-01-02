import {
  act,
  fireEvent,
  render,
  within,
  screen,
  waitFor,
} from '@testing-library/react';
import React from 'react';

import type { ICampaignSyncWebSocket } from '@/lib/campaign/coop/campaignSyncTransport';
import type { IMissionBoard } from '@/lib/campaign/encounter/missionBoard';
import type { ReadinessAuthority } from '@/lib/campaign/readiness/selectUnitReadiness';
import type { IContractBattle } from '@/types/campaign/ContractBattle';
import type { IForce } from '@/types/campaign/Force';
import type { IContract } from '@/types/campaign/Mission';
import type { IRosterUnitProjection } from '@/types/campaign/RosterUnitProjection';
import type { IMapConfiguration } from '@/types/encounter';
import type { MissionHostChoices } from '@/types/multiplayer/Protocol';

import { DeploymentZonePreview } from '@/components/gameplay/DeploymentZonePreview';
import {
  _resetCampaignSyncTransportsForTest,
  connectCampaignSyncTransport,
  getActiveCampaignSyncTransport,
} from '@/lib/campaign/coop/campaignSyncTransport';
import {
  rememberHostedCoopMatch,
  storeCoopCampaignToken,
} from '@/lib/campaign/coop/coopCampaignAuthTokenStore';
import {
  _resetCoopRuntimeSessions,
  publishCoopParticipation,
} from '@/lib/campaign/coop/coopRuntimeSession';
import { setCoopAccessEnded } from '@/lib/campaign/coop/coopSessionEnded';
import { galateaSite } from '@/lib/campaign/encounter/__tests__/contractSite.test-helpers';
import { missionBoard } from '@/lib/campaign/encounter/missionBoard';
import { profileOn } from '@/lib/campaign/scenario/battleSite';
import {
  type IStarMap,
  isStarMapLoaded,
  loadStarMap,
} from '@/lib/starmap/starMap';
import { getCanonicalUnitService } from '@/services/units/CanonicalUnitService';
import { getNodeCanonicalUnitService } from '@/services/units/NodeCanonicalUnitService';
import { createCampaign } from '@/types/campaign/Campaign';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { createEmptyCampaignState } from '@/types/campaign/CampaignSync';
import {
  createGuestCoopSession,
  createHostCoopSession,
} from '@/types/campaign/CoopSession';
import { ForceRole, FormationLevel } from '@/types/campaign/enums';
import { MissionStatus } from '@/types/campaign/enums/MissionStatus';
import { createContract, createMission } from '@/types/campaign/Mission';
import { CombatRole } from '@/types/campaign/scenario/scenarioTypes';
import { generateBattlefield } from '@/utils/gameplay/battlefield/generate';

const mockRouterPush = jest.fn();
const mockLaunchCoopMission = jest.fn();
const mockRequestCoopSettlement = jest.fn();
const mockMaterializeCampaignMissionEncounter = jest.fn();
const mockUpdateCampaign = jest.fn();
const mockSaveCampaign = jest.fn();
const mockPersistCampaign = jest.fn();
const mockLoadPersistedCampaign = jest.fn();
const mockMarkCampaignDirty = jest.fn();
const mockAddMission = jest.fn();
let mockRosterUnits: IRosterUnitProjection[] = [
  {
    unitId: 'atlas-as7-d',
    unitRef: 'atlas-as7-d',
    unitName: 'Atlas',
    chassisVariant: 'AS7-D',
    readiness: 'Ready' as const,
  },
];

let mockReadinessAuthority: ReadinessAuthority = { kind: 'snapshot' };
let mockDayAdvanceInFlight = false;
/** The battle the link to this page names, if any. */
let mockBattleKey: string | undefined;
// Stored copies have their own suite (*.assignedDesign.test.ts); these
// units are unbound, so launch keeps the catalog rules this suite pins.
jest.mock('@/lib/campaign/fetchAssignedDesign', () => ({
  fetchAssignedDesign: jest.fn(async () => ({ kind: 'unbound' })),
}));

jest.mock('@/lib/campaign/hooks/useDayAdvanceInFlight', () => ({
  useDayAdvanceInFlight: () => mockDayAdvanceInFlight,
}));
jest.mock('@/lib/campaign/readiness/useReadinessAuthority', () => ({
  useReadinessAuthority: () => mockReadinessAuthority,
}));

jest.mock('next/router', () => ({
  useRouter: () => ({
    push: mockRouterPush,
    query: { missionId: 'mission-alpha', battle: mockBattleKey },
    asPath: '/gameplay/campaigns/campaign-coop-1/missions/mission-alpha/launch',
  }),
}));

// The catalog the launch page fetches. Tests override the refs so a
// custom-source roster row can be present, absent, or foreign.
let mockCanonicalUnitRefs: string[] = ['atlas-as7-d'];
let mockCustomCombatRefs: string[] | undefined;

jest.mock('@/lib/campaign/readiness/canonicalCatalogAdmission', () => {
  const actual = jest.requireActual<
    typeof import('@/lib/campaign/readiness/canonicalCatalogAdmission')
  >('@/lib/campaign/readiness/canonicalCatalogAdmission');
  return {
    ...actual,
    fetchCanonicalCatalogSnapshot: jest.fn(async () =>
      actual.readyCanonicalCatalog(mockCanonicalUnitRefs, mockCustomCombatRefs),
    ),
  };
});

// The picture as it is, with what it was given to draw.
jest.mock('@/components/gameplay/DeploymentZonePreview', () => {
  const actual = jest.requireActual<
    typeof import('@/components/gameplay/DeploymentZonePreview')
  >('@/components/gameplay/DeploymentZonePreview');
  return { DeploymentZonePreview: jest.fn(actual.DeploymentZonePreview) };
});
// Both as they are, unless a test holds their answer back.
jest.mock('@/lib/campaign/encounter/missionBoard', () => {
  const actual = jest.requireActual<
    typeof import('@/lib/campaign/encounter/missionBoard')
  >('@/lib/campaign/encounter/missionBoard');
  return { ...actual, missionBoard: jest.fn(actual.missionBoard) };
});
jest.mock('@/lib/starmap/starMap', () => {
  const actual = jest.requireActual<typeof import('@/lib/starmap/starMap')>(
    '@/lib/starmap/starMap',
  );
  return {
    ...actual,
    isStarMapLoaded: jest.fn(actual.isStarMapLoaded),
    loadStarMap: jest.fn(actual.loadStarMap),
  };
});
jest.mock('@/utils/gameplay/battlefield/generate', () => {
  const actual = jest.requireActual<
    typeof import('@/utils/gameplay/battlefield/generate')
  >('@/utils/gameplay/battlefield/generate');
  return {
    ...actual,
    generateBattlefield: jest.fn(actual.generateBattlefield),
  };
});

jest.mock('@/components/campaign/CampaignNavigation', () => ({
  CampaignNavigation: () => <nav data-testid="campaign-navigation" />,
}));

jest.mock('@/lib/campaign/coop/launchCoopMission', () => ({
  ...jest.requireActual<typeof import('@/lib/campaign/coop/launchCoopMission')>(
    '@/lib/campaign/coop/launchCoopMission',
  ),
  launchCoopMission: (...args: unknown[]) => mockLaunchCoopMission(...args),
}));
jest.mock('@/lib/campaign/coop/requestCoopSettlement', () => ({
  requestCoopSettlement: (...args: unknown[]) =>
    mockRequestCoopSettlement(...args),
}));

jest.mock(
  '@/lib/campaign/encounter/materializeCampaignMissionEncounter',
  () => ({
    materializeCampaignMissionEncounter: (...args: unknown[]) =>
      mockMaterializeCampaignMissionEncounter(...args),
  }),
);

jest.mock('@/stores/campaign/useCampaignPersistenceStore', () => {
  const persistenceState = {
    errorMessage: null,
    loadCampaign: (...args: unknown[]) => mockLoadPersistedCampaign(...args),
    markDirty: (...args: unknown[]) => mockMarkCampaignDirty(...args),
    refreshAfterCommittedCommand: async () => true,
    saveCampaign: (...args: unknown[]) => mockPersistCampaign(...args),
    saveState: 'idle' as const,
    // The launch path clears any prior launch conflict before it reads
    // the server head and reports a fresh one on a stale refusal.
    launchConflict: null,
    clearLaunchConflict: () => {},
    reportLaunchConflict: () => {},
  };
  return {
    stopOpeningAnother: jest.fn(),
    hasUnsettledCampaignPersistence: () => false,
    useCampaignPersistenceStore: Object.assign(
      (selector: (state: typeof persistenceState) => unknown) =>
        selector(persistenceState),
      {
        getState: () => persistenceState,
        subscribe: () => () => undefined,
      },
    ),
  };
});

const mockRosterState = {
  get units() {
    return mockRosterUnits;
  },
  get pilots() {
    return mockRosterUnits
      .filter((unit) => unit.pilotId)
      .map((unit) => ({
        pilotId: unit.pilotId,
        pilotName: unit.unitName,
        status: CampaignPilotStatus.Active,
      }));
  },
};
jest.mock('@/stores/campaign/useCampaignRosterStore', () => ({
  useCampaignRosterStore: Object.assign(
    (selector: (state: typeof mockRosterState) => unknown) =>
      selector(mockRosterState),
    { getState: () => mockRosterState },
  ),
}));

const mockGetCampaign = jest.fn();
let mockCampaignStoreApi = {
  getState: () => ({
    campaign: mockGetCampaign(),
    pendingBattleOutcomes: [],
    getCampaign: mockGetCampaign,
    updateCampaign: mockUpdateCampaign,
    switchCampaign: mockUpdateCampaign,
    saveCampaign: mockSaveCampaign,
    getMissionsStore: () => ({
      getState: () => ({
        addMission: mockAddMission,
      }),
    }),
  }),
  setState: () => {},
  subscribe: () => () => {},
};

jest.mock('@/stores/campaign/useCampaignStore', () => ({
  useCampaignStore: () => mockCampaignStoreApi,
}));

import CoopMissionLaunchPage from '@/pages/gameplay/campaigns/[id]/missions/[missionId]/launch';

function makeForce(id: string, unitIds: string[]): IForce {
  for (const unitId of unitIds) {
    if (!mockRosterUnits.some((unit) => unit.unitId === unitId))
      mockRosterUnits.push({
        unitId,
        unitRef: 'atlas-as7-d',
        unitName: unitId,
        chassisVariant: 'AS7-D',
        readiness: 'Ready',
        pilotId: `pilot-${unitId}`,
      });
  }
  return {
    id,
    name: `Force ${id}`,
    subForceIds: [],
    unitIds,
    forceType: ForceRole.STANDARD,
    formationLevel: FormationLevel.LANCE,
    createdAt: '2026-06-21T00:00:00.000Z',
    updatedAt: '2026-06-21T00:00:00.000Z',
  };
}

function makeSoloLaunchCampaign(name: string) {
  const mission = createMission({
    id: 'mission-alpha',
    name: 'Selected mission',
  });
  return {
    ...createCampaign(name, 'mercenary'),
    id: 'campaign-coop-1',
    missions: new Map([[mission.id, mission]]),
  };
}

/** A battle of the host's force, to which the guest's force has to travel. */
function makeTravelCampaign(
  battle: Partial<IContractBattle> = {},
  reinforcementsArriveLater = true,
) {
  const campaign = createCampaign('Travel', 'mercenary');
  const own = makeForce('force-host', ['u-host-1']);
  const theirs = makeForce('force-guest', ['u-guest-1']);
  const contract: IContract = {
    ...createContract({
      id: 'mission-alpha',
      name: 'Selected mission',
      employerId: 'davion',
      targetId: 'kurita',
    }),
    battles: [
      {
        id: 'scn-1',
        forceId: own.id,
        role: CombatRole.FRONTLINE,
        enemy: 'Kurita',
        scenarioType: 'standup',
        conditions: {},
        strengthPercent: 100,
        offeredOn: '3025-06-12',
        dueOn: '3025-06-19',
        ...battle,
      },
    ],
  };
  return {
    ...campaign,
    id: 'campaign-coop-1',
    options: { ...campaign.options, reinforcementsArriveLater },
    missions: new Map([[contract.id, contract]]),
    forces: new Map([
      [own.id, own],
      [theirs.id, theirs],
    ]),
    coopSession: createHostCoopSession('ABC234', 'match-launch-1'),
  };
}

/** Only a campaign with a shared log can start a shared battle. */
async function inSharedCampaign(work: () => Promise<void>): Promise<void> {
  const head = { branchId: 'main', revision: 3, effectiveGeneration: 1 };
  const reply = (body: object) =>
    ({ ok: true, status: 200, json: async () => body }) as Response;
  const answer = global.fetch;
  global.fetch = async (url, init) => {
    if (String(url).endsWith('/head')) return reply({ kind: 'head', ...head });
    if (String(url).endsWith('/launch-authority'))
      return reply({ kind: 'current', head });
    return answer(url, init);
  };
  try {
    await act(work);
  } finally {
    global.fetch = answer;
  }
}

const TURNED_BACK = {
  reinforcements: {
    'force-guest': { result: 'turnedBack' as const, unitIds: ['u-guest-1'] },
  },
};

/** A shared campaign whose guest has already picked to deploy their force. */
function shareMissionWithGuest(name: string) {
  const campaign = makeSoloLaunchCampaign(name);
  const own = makeForce(campaign.rootForceId, ['u-host-1']);
  const theirs = makeForce('force-guest', ['u-guest-1']);
  mockGetCampaign.mockReturnValue({
    ...campaign,
    forces: new Map([
      [own.id, own],
      [theirs.id, theirs],
    ]),
    coopSession: createHostCoopSession('ABC234', 'match-launch-1'),
  });
  publishCoopParticipation({
    matchId: 'match-launch-1',
    missionId: 'mission-alpha',
    playerId: 'guest',
    role: 'guest',
    choice: 'deploy',
    forceId: theirs.id,
  });
  return campaign;
}

describe('CoopMissionLaunchPage - staged participation sync', () => {
  beforeEach(() => {
    mockCampaignStoreApi = { ...mockCampaignStoreApi };
    mockDayAdvanceInFlight = false;
    mockReadinessAuthority = { kind: 'snapshot' };
    mockRouterPush.mockReset();
    mockGetCampaign.mockReset();
    mockMaterializeCampaignMissionEncounter.mockReset().mockResolvedValue({
      encounterId: 'encounter-solo-1',
      reused: false,
      missionScenarioIds: ['encounter-solo-1'],
    });
    mockUpdateCampaign.mockReset();
    mockSaveCampaign.mockReset().mockReturnValue({ committed: true });
    mockPersistCampaign.mockReset().mockResolvedValue({
      status: 'saved',
      retriedConflict: false,
    });
    mockLoadPersistedCampaign.mockReset().mockResolvedValue(true);
    mockMarkCampaignDirty.mockReset();
    mockAddMission.mockReset();
    mockLaunchCoopMission.mockReset().mockReturnValue({
      ok: true,
      gameSessionId: 'game-session-coop-1',
      missionMatchId: 'mission-match-1',
      encounterId: 'encounter-coop-1',
      composition: {
        encounter: {},
        coopSeats: [],
      },
    });
    mockRosterUnits = [
      {
        unitId: 'atlas-as7-d',
        unitRef: 'atlas-as7-d',
        unitName: 'Atlas',
        chassisVariant: 'AS7-D',
        readiness: 'Ready',
        pilotId: 'pilot-atlas',
      },
    ];
    mockCanonicalUnitRefs = ['atlas-as7-d'];
    mockCustomCombatRefs = undefined;
    _resetCoopRuntimeSessions();
    // The ground chosen in one test must not reach the next.
    window.sessionStorage.clear();
  });

  describe('a battle in toxic air', () => {
    const TANK: IRosterUnitProjection = {
      unitId: 'tank',
      unitRef: 'vehicles:manticore-heavy-tank',
      unitName: 'Manticore',
      chassisVariant: 'Manticore',
      readiness: 'Ready',
      pilotId: 'pilot-tank',
    };
    const REASON = /Cannot fight in toxic air: it has no environmental sealing/;

    /** The campaign of the page with one battle offered on a toxic world. */
    const openPage = async (
      forces: readonly IForce[],
      coopSession?: ReturnType<typeof createHostCoopSession>,
    ) => {
      const disk = getNodeCanonicalUnitService();
      jest
        .spyOn(getCanonicalUnitService(), 'getById')
        .mockImplementation((id, options) => disk.getById(id, options));
      mockCanonicalUnitRefs = ['atlas-as7-d', TANK.unitRef!];
      mockGetCampaign.mockReturnValue({
        ...makeSoloLaunchCampaign('Toxic world'),
        missions: new Map([
          [
            'mission-alpha',
            {
              ...createContract({
                id: 'mission-alpha',
                name: 'Border Raid',
                employerId: 'Davion',
                targetId: 'Kurita',
                status: MissionStatus.ACTIVE,
              }),
              battles: [
                {
                  id: 'scn-1',
                  forceId: 'force-host',
                  role: CombatRole.FRONTLINE,
                  enemy: 'Kurita',
                  scenarioType: 'probe',
                  conditions: { taint: 'toxic' },
                  strengthPercent: 100,
                  offeredOn: '3025-01-03',
                  dueOn: '3025-01-09',
                },
              ],
            },
          ],
        ]),
        forces: new Map(forces.map((force) => [force.id, force])),
        ...(coopSession && { coopSession }),
      });
      await act(async () => {
        render(<CoopMissionLaunchPage />);
      });
    };
    afterEach(() => jest.restoreAllMocks());

    it('shows alone why the tank stays and sends the rest', async () => {
      mockRosterUnits.push(TANK);
      await openPage([]);
      expect(await screen.findByText(REASON)).toBeInTheDocument();
      expect(screen.getByTestId('launch-mission-direct')).toBeEnabled();
      expect(screen.queryByTestId('launch-nobody-can-fight')).toBeNull();
    });

    it('says where to decline when only tanks are left', async () => {
      mockRosterUnits = [TANK];
      await openPage([]);
      expect(
        await screen.findByTestId('launch-nobody-can-fight'),
      ).toHaveTextContent(
        /None of your units can fight in the air of this battle/,
      );
      expect(screen.getByText('Missions Page')).toHaveAttribute(
        'href',
        '/gameplay/campaigns/campaign-coop-1/missions',
      );
      expect(screen.getByTestId('launch-mission-direct')).toBeDisabled();
    });

    it('shows the host of a shared campaign why the force cannot go', async () => {
      mockRosterUnits = [TANK];
      await openPage(
        [makeForce('force-host', ['tank'])],
        createHostCoopSession('match-launch-1', 'ABC234'),
      );
      expect(await screen.findByText(REASON)).toBeInTheDocument();
      expect(screen.getByTestId('launch-nobody-can-fight')).toBeInTheDocument();
      expect(screen.getByTestId('coop-launch-mission')).toBeDisabled();
    });
  });

  it('explains guest launch authority and keeps the participation picker', async () => {
    mockGetCampaign.mockReturnValue({
      ...makeSoloLaunchCampaign('Guest launch'),
      coopSession: createGuestCoopSession('match-launch-1', 'ABC234'),
    });
    await act(async () => {
      render(<CoopMissionLaunchPage />);
    });
    expect(
      screen.getByText('The host starts this mission.'),
    ).toBeInTheDocument();
    expect(screen.queryByTestId('coop-launch-mission')).not.toBeInTheDocument();
    expect(screen.queryByTestId('coop-mission-ground')).toBeNull();
    expect(screen.queryByTestId('coop-mission-hidden')).toBeNull();
    expect(
      screen.getByTestId('participation-command-hq'),
    ).not.toHaveTextContent(/game master|decide the result/i);
    expect(
      screen.getByRole('button', { name: 'Join Mission' }),
    ).toBeInTheDocument();
    expect(screen.getByTestId('coop-participation-picker')).toBeInTheDocument();
    expect(mockLaunchCoopMission).not.toHaveBeenCalled();
  });

  it('tells a guest that the host ended their access', async () => {
    mockGetCampaign.mockReturnValue({
      ...makeSoloLaunchCampaign('Ended access'),
      coopSession: createGuestCoopSession('match-launch-1', 'ABC234'),
    });
    await act(async () => {
      render(<CoopMissionLaunchPage />);
    });
    const said = () => screen.queryAllByText(/host ended your access/i);
    expect(said()).toHaveLength(0);
    act(() => setCoopAccessEnded('match-launch-1', true));
    expect(said()).toHaveLength(1);
    act(() => setCoopAccessEnded('match-launch-1', false));
    expect(said()).toHaveLength(0);
  });

  it.each(['deploy', 'command-hq'] as const)(
    'guest %s joins without creating or launching an encounter',
    async (choice) => {
      const campaign = makeSoloLaunchCampaign('Recorded guest mission');
      const mission = campaign.missions.get('mission-alpha');
      if (!mission) throw new Error('Missing mission fixture');
      mockGetCampaign.mockReturnValue({
        ...campaign,
        forces: new Map([
          ['force-guest', makeForce('force-guest', ['u-guest-1'])],
        ]),
        missions: new Map([
          [mission.id, { ...mission, scenarioIds: ['recorded-encounter'] }],
        ]),
        coopSession: createGuestCoopSession('match-launch-1', 'ABC234'),
      });
      const fetchMock = jest.spyOn(global, 'fetch').mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          encounter: {
            id: 'recorded-encounter',
            gameSessionId: `coop-${'a'.repeat(64)}`,
          },
        }),
      } as Response);
      try {
        await act(async () => {
          render(<CoopMissionLaunchPage />);
        });
        await act(async () => {
          screen.getByTestId(`participation-${choice}`).click();
        });
        expect(
          screen.getByTestId('coop-join-mission'),
        ).toHaveAccessibleDescription(
          choice === 'deploy'
            ? /join opens the battle if it’s ready/i
            : /join returns you to the campaign/i,
        );
        await act(async () => {
          screen.getByTestId('coop-join-mission').click();
        });
        expect(mockLoadPersistedCampaign).toHaveBeenCalledWith(campaign.id);
        expect(mockRouterPush).toHaveBeenCalledWith(
          choice === 'deploy'
            ? '/gameplay/encounters/recorded-encounter?campaignId=campaign-coop-1&missionId=mission-alpha'
            : '/gameplay/campaigns/campaign-coop-1',
        );
        if (choice === 'deploy')
          expect(fetchMock).toHaveBeenCalledWith(
            '/api/encounters/recorded-encounter',
            expect.objectContaining({ signal: expect.anything() }),
          );
        else expect(fetchMock).not.toHaveBeenCalled();
        expect(mockLaunchCoopMission).not.toHaveBeenCalled();
        expect(mockMaterializeCampaignMissionEncounter).not.toHaveBeenCalled();
      } finally {
        fetchMock.mockRestore();
      }
    },
  );

  it('disables co-op launch while the campaign clock advances', async () => {
    const campaign = makeSoloLaunchCampaign('Advancing');
    const force = makeForce(campaign.rootForceId, ['u-host-1']);
    mockGetCampaign.mockReturnValue({
      ...campaign,
      forces: new Map([[force.id, force]]),
      coopSession: createHostCoopSession('ABC234', 'match-launch-1'),
    });
    publishCoopParticipation({
      matchId: 'match-launch-1',
      missionId: 'mission-alpha',
      playerId: 'guest',
      role: 'guest',
      choice: 'deploy',
      forceId: 'guest-force',
    });
    mockDayAdvanceInFlight = true;
    await act(async () => {
      render(<CoopMissionLaunchPage />);
    });
    expect(
      screen.getByRole('button', { name: 'Launch Mission' }),
    ).toBeDisabled();
    expect(mockLaunchCoopMission).not.toHaveBeenCalled();
  });

  describe('a force holding a unit that stays home', () => {
    const SENTENCE =
      "The cockpit is broken. Repair it before this 'Mech goes out.";
    const brokenCockpit = {
      currentStructurePerLocation: { center_torso: 20, head: 3 },
      destroyedLocations: [],
      destroyedComponents: [
        {
          location: 'head',
          slot: 2,
          componentType: 'cockpit',
          name: 'Cockpit',
        },
      ],
    };
    const forcesOf = (...forces: IForce[]) =>
      new Map(forces.map((force) => [force.id, force]));

    async function open(
      role: 'host' | 'guest',
      forceIds: readonly string[],
      broken: boolean,
    ) {
      if (role === 'host') rememberHostedCoopMatch('match-launch-1', 'host');
      const campaign = makeSoloLaunchCampaign('Damaged company');
      mockGetCampaign.mockReturnValue({
        ...campaign,
        rootForceId: 'force-a',
        forces: forcesOf(
          ...forceIds.map((id) => makeForce(id, [`unit-${id}`])),
        ),
        unitCombatStates: broken ? { 'unit-force-a': brokenCockpit } : {},
        coopSession:
          role === 'host'
            ? createHostCoopSession('ABC234', 'match-launch-1')
            : createGuestCoopSession('match-launch-1', 'ABC234'),
      });
      await act(async () => {
        render(<CoopMissionLaunchPage />);
      });
    }
    const ownOptions = () =>
      Array.from(
        screen.getByTestId('mission-force-own').querySelectorAll('option'),
      ).map((option) => [option.value, option.disabled]);

    it('is not the host opening pick and cannot be picked', async () => {
      await open('host', ['force-a', 'force-b'], true);

      expect(screen.getByTestId('mission-force-own')).toHaveValue('force-b');
      expect(ownOptions()).toEqual([
        ['force-a', true],
        ['force-b', false],
      ]);
      expect(screen.getByTestId('mission-force-stays-home')).toHaveTextContent(
        `unit-force-a: ${SENTENCE}`,
      );
      expect(
        screen.getByRole('link', { name: 'Move Units Between Forces' }),
      ).toHaveAttribute('href', '/gameplay/campaigns/campaign-coop-1/forces');
    });

    it.each(['host', 'guest'] as const)(
      'disables Deploy for the %s when it is the only force, and says why',
      async (role) => {
        await open(role, ['force-a'], true);

        const deploy = screen.getByTestId('participation-deploy');
        expect(deploy).toBeDisabled();
        expect(deploy).toHaveAccessibleDescription(
          expect.stringContaining(`unit-force-a: ${SENTENCE}`),
        );
        expect(screen.getByTestId('participation-command-hq')).toHaveAttribute(
          'aria-pressed',
          'true',
        );
        expect(
          screen.queryByText('You have no force to deploy with.'),
        ).not.toBeInTheDocument();
      },
    );

    it('is offered to the guest only as a choice that cannot be picked', async () => {
      await open('guest', ['force-a', 'force-b'], true);
      await act(async () => {
        screen.getByTestId('participation-deploy').click();
      });

      expect(screen.getByTestId('mission-force-own')).toHaveValue('force-b');
      expect(ownOptions()).toEqual([
        ['force-a', true],
        ['force-b', false],
      ]);
    });

    it('picks as before once the unit is repaired', async () => {
      await open('host', ['force-a'], false);

      expect(screen.getByTestId('participation-deploy')).toBeEnabled();
      expect(screen.getByTestId('mission-force-own')).toHaveValue('force-a');
      expect(
        screen.queryByTestId('mission-force-stays-home'),
      ).not.toBeInTheDocument();
    });
  });

  it('waits for authority before presenting fresh mirrored units for selection', async () => {
    mockGetCampaign.mockReturnValue(makeSoloLaunchCampaign('Fresh company'));
    mockRosterUnits = [1, 2].map((index) => ({
      unitId: `unit-${index}`,
      unitRef: 'atlas-as7-d',
      unitName: 'Atlas',
      chassisVariant: 'AS7-D',
      readiness: 'Ready',
      pilotId: `vault-pilot-${index}`,
      sourceVersion: 1,
    }));
    mockReadinessAuthority = { kind: 'loading' };
    const view = render(<CoopMissionLaunchPage />);
    await waitFor(() =>
      expect(screen.getByTestId('launch-mission-direct')).toBeDisabled(),
    );
    expect(
      screen.queryByTestId('mission-readiness-panel'),
    ).not.toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent(
      'Loading readiness...',
    );
    mockReadinessAuthority = { kind: 'snapshot' };
    view.rerender(<CoopMissionLaunchPage />);
    await waitFor(() =>
      expect(screen.getAllByRole('checkbox')).toHaveLength(2),
    );
    for (const checkbox of screen.getAllByRole('checkbox')) {
      expect(checkbox).toBeEnabled();
      expect(checkbox).toBeChecked();
    }
    expect(screen.getByTestId('launch-mission-direct')).toBeEnabled();
  });

  it('shows an unassigned pilot blocker with the unchanged assignment action', async () => {
    mockGetCampaign.mockReturnValue(
      makeSoloLaunchCampaign('Unassigned company'),
    );
    mockRosterUnits = mockRosterUnits.map(
      ({ pilotId: _pilotId, ...unit }) => unit,
    );
    render(<CoopMissionLaunchPage />);
    const link = await screen.findByRole('link', { name: 'Assign Pilot' });
    expect(link).toHaveAttribute(
      'href',
      '/gameplay/campaigns/campaign-coop-1/personnel?intent=assign-pilot&unit=atlas-as7-d',
    );
    expect(
      screen.getAllByText('No pilot assigned. Assign one before launch.'),
    ).toHaveLength(1);
    expect(link.closest('[role="alert"]')).toBeInTheDocument();
  });

  it('keeps co-op launch gated while the other player choice is not synchronized', async () => {
    const campaign = {
      ...createCampaign('Co-op Launch Probe', 'mercenary'),
      id: 'campaign-coop-1',
      coopSession: createHostCoopSession('ABC234'),
    };
    mockGetCampaign.mockReturnValue(campaign);

    await act(async () => {
      render(<CoopMissionLaunchPage />);
    });

    await waitFor(() => {
      expect(screen.getByTestId('coop-launch-mission')).toBeInTheDocument();
    });

    expect(
      screen.getByText('Co-op Launch Probe - Selected mission'),
    ).toBeInTheDocument();
    expect(screen.getByTestId('campaign-navigation')).toBeInTheDocument();
    expect(screen.getByTestId('coop-launch-waiting')).toHaveTextContent(
      "Waiting for the other player's pick",
    );
    expect(screen.getByTestId('coop-launch-mission')).toBeDisabled();

    screen.getByTestId('coop-launch-mission').click();
    expect(mockRouterPush).not.toHaveBeenCalled();
  });

  // A host in Command HQ is the game master: the battle page lets them watch.
  it.each(['deploy', 'command-hq'] as const)(
    'launches co-op through launchCoopMission once the other player choice is synchronized (host %s)',
    async (hostChoice) => {
      const baseCampaign = createCampaign('Co-op Launch Ready', 'mercenary');
      const rootForce = makeForce(baseCampaign.rootForceId, ['u-host-1']);
      const campaign = {
        ...baseCampaign,
        missions: new Map([
          [
            'mission-alpha',
            createMission({ id: 'mission-alpha', name: 'Selected mission' }),
          ],
        ]),
        id: 'campaign-coop-1',
        forces: new Map([
          [rootForce.id, rootForce],
          ['force-guest', makeForce('force-guest', ['u-guest-1'])],
        ]),
        coopSession: createHostCoopSession('ABC234', 'match-launch-1'),
      };
      mockGetCampaign.mockReturnValue(campaign);
      publishCoopParticipation({
        matchId: 'match-launch-1',
        missionId: 'mission-alpha',
        playerId: 'guest',
        role: 'guest',
        choice: 'deploy',
        forceId: 'force-guest',
      });

      const page = await act(async () => render(<CoopMissionLaunchPage />));
      fireEvent.change(screen.getByLabelText('Terrain'), {
        target: { value: 'heavy_woods' },
      });

      await act(async () => {
        screen.getByTestId(`participation-${hostChoice}`).click();
      });
      const launchButton = await screen.findByTestId('coop-launch-mission');
      await waitFor(() => {
        expect(launchButton).not.toBeDisabled();
      });

      await act(async () => {
        launchButton.click();
      });

      expect(mockLaunchCoopMission).toHaveBeenCalledTimes(1);
      const [baseEncounter, contributions] = mockLaunchCoopMission.mock
        .calls[0] as unknown[];
      expect(baseEncounter).toMatchObject({
        campaignMeta: {
          campaignId: 'campaign-coop-1',
          contractId: 'mission-alpha',
          scenarioId: 'mission-alpha',
        },
      });
      // From Command HQ the host brings no force.
      expect(contributions).toEqual([
        ...(hostChoice === 'deploy'
          ? [
              expect.objectContaining({
                playerId: 'host',
                role: 'host',
                participation: 'deploy',
              }),
            ]
          : []),
        expect.objectContaining({
          playerId: 'guest',
          role: 'guest',
          participation: 'deploy',
        }),
      ]);
      expect(mockRouterPush).toHaveBeenCalledWith(
        '/gameplay/encounters/encounter-coop-1?campaignId=campaign-coop-1&missionId=mission-alpha',
      );

      // The contract's next battle, by the same link, has its own ground.
      page.unmount();
      await act(async () => {
        render(<CoopMissionLaunchPage />);
      });
      expect(screen.getByLabelText('Terrain')).toHaveValue('');
    },
  );

  it.each([
    ['its own ground', '', 'clear'],
    ['the ground the host picks', 'heavy_woods', 'heavy_woods'],
  ])('launches a co-op mission on %s', async (_name, pick, terrain) => {
    shareMissionWithGuest('Ground');
    await act(async () => {
      render(<CoopMissionLaunchPage />);
    });
    fireEvent.change(screen.getByLabelText('Terrain'), {
      target: { value: pick },
    });
    const launchButton = await screen.findByTestId('coop-launch-mission');
    await waitFor(() => expect(launchButton).not.toBeDisabled());
    await act(async () => {
      launchButton.click();
    });
    expect(mockLaunchCoopMission.mock.calls[0][0].mapConfig.terrain).toBe(
      terrain,
    );
  });

  it('draws the road of a convoy battle on its ground', async () => {
    rememberHostedCoopMatch('match-launch-1', 'host');
    mockGetCampaign.mockReturnValue(
      makeTravelCampaign({ scenarioType: 'convoy_interdiction' }),
    );
    await act(async () => {
      render(<CoopMissionLaunchPage />);
    });
    expect(
      within(screen.getByTestId('coop-mission-ground')).getByTestId(
        'legend-terrain-road',
      ),
    ).toBeInTheDocument();
  });

  describe('a battle that names its site', () => {
    const shown = () =>
      jest.mocked(DeploymentZonePreview).mock.lastCall?.[0].board;
    const drawn = () =>
      waitFor(
        () =>
          expect(screen.queryByText('Drawing the map')).not.toBeInTheDocument(),
        // The largest map, with a town, takes over a second on a busy machine.
        { timeout: 10_000 },
      );
    const open = async () => {
      let page!: ReturnType<typeof render>;
      await act(async () => {
        page = render(<CoopMissionLaunchPage />);
      });
      return page;
    };
    /** Keeps the first map from being made until the answer is called. */
    const holdMap = () => {
      let letGo = () => {};
      const held = new Promise<void>((resolve) => (letGo = resolve));
      const { missionBoard: real } = jest.requireActual<
        typeof import('@/lib/campaign/encounter/missionBoard')
      >('@/lib/campaign/encounter/missionBoard');
      jest.mocked(missionBoard).mockImplementationOnce(async (...asked) => {
        await held;
        return real(...asked);
      });
      return () => act(async () => letGo());
    };
    /** The page of the host, whose guest deploys too. */
    const host = async (
      battle: Partial<IContractBattle> = {},
      systemId = 'Galatea',
    ) => {
      rememberHostedCoopMatch('match-launch-1', 'host');
      const campaign = makeTravelCampaign(
        { site: await galateaSite(), ...battle },
        false,
      );
      const contract = campaign.missions.get('mission-alpha')!;
      campaign.missions.set(contract.id, { ...contract, systemId });
      mockGetCampaign.mockReturnValue(campaign);
      publishCoopParticipation({
        matchId: 'match-launch-1',
        missionId: 'mission-alpha',
        playerId: 'guest',
        role: 'guest',
        choice: 'deploy',
        forceId: 'force-guest',
      });
      return campaign;
    };
    const solo = async (battle: Partial<IContractBattle> = {}) => {
      const campaign = await host(battle);
      mockGetCampaign.mockReturnValue({ ...campaign, coopSession: undefined });
    };
    const guest = async (
      battle: Partial<IContractBattle> = {},
      systemId?: string,
    ) => {
      const campaign = await host(battle, systemId);
      mockGetCampaign.mockReturnValue({
        ...campaign,
        coopSession: createGuestCoopSession('match-launch-1', 'ABC234'),
      });
    };
    /** What the page of the host tells the guest's. */
    const hostPicks = (ground?: string, more: MissionHostChoices = {}) =>
      act(async () =>
        publishCoopParticipation({
          matchId: 'match-launch-1',
          missionId: 'mission-alpha',
          playerId: 'host',
          role: 'host',
          choice: 'deploy',
          forceId: 'force-host',
          ground,
          ...more,
        }),
      );
    /** The value of each locked row, which has no control. */
    const locked = (panel: HTMLElement) =>
      Object.fromEntries(
        within(panel)
          .getAllByRole('img', { name: 'Locked' })
          .map((lock) => {
            const row = lock.closest('dl > div')!;
            expect(
              row.querySelector('button, input, select, a, [tabindex]'),
            ).toBeNull();
            return [
              row.querySelector('dt')!.textContent,
              row.querySelector('dd')!.textContent,
            ];
          }),
      );
    const GALATEA = {
      Planet: 'Galatea',
      Climate: 'Tropical, 35 °C',
      Landform: 'Plain',
      Water: 'River',
      Settlement: expect.any(String),
      'Map Number': '4711',
    };
    beforeEach(() => jest.mocked(DeploymentZonePreview).mockClear());

    it('shows a solo player the map the launch then gets', async () => {
      await solo();
      const letGo = holdMap();
      await open();
      const panel = screen.getByTestId('mission-site');
      const launch = screen.getByTestId('launch-mission-direct');
      expect(launch).toBeDisabled();
      // Nothing on the page calls it ready, and the place of the map is held.
      expect(screen.getAllByText('Waiting for the map')).toHaveLength(3);
      expect(screen.queryByText(/ready to launch|launch ready/i)).toBeNull();
      expect(within(panel).getByTestId('map-place')).toBeInTheDocument();
      await letGo();
      await drawn();
      expect(screen.queryByText('Waiting for the map')).toBeNull();
      expect(screen.queryByTestId('map-place')).toBeNull();
      expect(screen.getByText('Launch ready')).toBeInTheDocument();
      expect(panel).toHaveTextContent('Set by the contract.');
      expect(locked(panel)).toEqual(GALATEA);
      expect(screen.queryByLabelText('Terrain')).toBeNull();
      expect(panel).not.toHaveTextContent('Your Choice');
      expect(screen.getByRole('link', { name: 'See the Map' })).toHaveAttribute(
        'href',
        `#${within(panel).getByRole('heading', { name: 'Ground' }).id}`,
      );
      const board = shown();
      expect(board?.hexes.length).toBeGreaterThan(0);
      await waitFor(() => expect(launch).toBeEnabled());
      await act(async () => launch.click());
      await waitFor(() =>
        expect(mockMaterializeCampaignMissionEncounter).toHaveBeenCalled(),
      );
      const [input] = mockMaterializeCampaignMissionEncounter.mock.calls[0];
      expect(input.map.answer.board).toBe(board);
    });

    it('launches the host on the map shown', async () => {
      await host();
      const letGo = holdMap();
      await open();
      const launch = screen.getByTestId('coop-launch-mission');
      expect(launch).toBeDisabled();
      expect(screen.getByTestId('coop-settle')).toBeDisabled();
      await letGo();
      await drawn();
      const panel = screen.getByTestId('coop-mission-ground');
      const { Climate: _, ...fixed } = GALATEA;
      // One grid of what the contract fixed; the climate is a choice.
      expect(locked(panel)).toEqual(fixed);
      expect(
        panel.querySelectorAll('dl:has([aria-label="Locked"])'),
      ).toHaveLength(1);
      const choices = within(panel).getByRole('region', {
        name: 'Your Choice',
      });
      expect(
        within(choices).getByRole('combobox', { name: /^Climate/ }),
      ).toBeEnabled();
      expect(choices).toHaveTextContent('Other Ground');
      for (const button of ['Back to Tropical', 'Use Contract Ground'])
        expect(screen.queryByRole('button', { name: button })).toBeNull();
      const board = shown();
      await waitFor(() => expect(launch).toBeEnabled());
      await act(async () => launch.click());
      expect(mockLaunchCoopMission.mock.calls[0][0].mapConfig.board).toBe(
        board,
      );
    });

    it('draws today’s picture for a terrain, and the site again after it', async () => {
      await host();
      await open();
      await drawn();
      const site = shown();
      const terrain = screen.getByLabelText('Terrain');
      expect(
        within(terrain).getByText(
          'From the Mission (Tropical Plain, River, Town)',
        ),
      ).toBeInTheDocument();
      fireEvent.change(terrain, { target: { value: 'heavy_woods' } });
      const panel = screen.getByTestId('coop-mission-ground');
      expect(panel).toHaveTextContent('Other Ground · Heavy Woods');
      expect(shown()).toBeUndefined();
      expect(locked(panel)).toEqual({ Planet: 'Galatea' });
      expect(screen.queryByText('Waiting for the map')).toBeNull();
      fireEvent.click(
        screen.getByRole('button', { name: 'Use Contract Ground' }),
      );
      await drawn();
      expect(shown()).toEqual(site);
      expect(terrain).toHaveValue('');
      expect(
        screen.queryByRole('button', { name: 'Use Contract Ground' }),
      ).toBeNull();
    });

    it('bars the units another climate kills, until the first is back', async () => {
      const disk = getNodeCanonicalUnitService();
      const read = jest
        .spyOn(getCanonicalUnitService(), 'getById')
        .mockImplementation((id, options) => disk.getById(id, options));
      const profile = profileOn(
        { systemId: 'arluna' },
        new Date('3025-01-03T00:00:00.000Z'),
        1,
        {
          climate: 'temperate',
          landform: 'hills',
          water: 'none',
          settlement: 'none',
        },
      )!;
      const campaign = await host(
        {
          offeredOn: '3025-01-03',
          site: { ...(await galateaSite()), profile },
          conditions: { temperature: profile.celsius },
        },
        'arluna',
      );
      const before = JSON.stringify(
        campaign.missions.get('mission-alpha')!.battles,
      );
      const platoon = mockRosterUnits.find(
        ({ unitId }) => unitId === 'u-guest-1',
      )!;
      Object.assign(platoon, {
        unitRef: 'infantry:foot-platoon-rifle',
        unitName: 'Foot Platoon',
      });
      mockRosterUnits.push({ ...platoon, unitId: 'u-guest-2' });
      campaign.forces.set(
        'force-guest',
        makeForce('force-guest', ['u-guest-1', 'u-guest-2']),
      );
      mockCanonicalUnitRefs = ['atlas-as7-d', 'infantry:foot-platoon-rifle'];
      const pickClimate = async (name: RegExp) => {
        fireEvent.click(screen.getByRole('combobox', { name: /^Climate/ }));
        await act(async () =>
          fireEvent.click(screen.getByRole('option', { name })),
        );
        await drawn();
      };
      try {
        const page = await open();
        await drawn();
        const launch = () => screen.getByTestId('coop-launch-mission');
        await waitFor(() => expect(launch()).toBeEnabled());

        await pickClimate(/^Frozen/);
        expect(
          await screen.findByTestId('coop-launch-air-bars-force'),
        ).toHaveTextContent(/^Foot Platoon \(2\) cannot fight/);
        expect(launch()).toBeDisabled();
        for (const button of [launch(), screen.getByTestId('coop-settle')])
          expect(button).toHaveAccessibleDescription(
            /^Foot Platoon \(2\) cannot fight/,
          );
        expect(screen.getByTestId('mission-forces')).toHaveTextContent(
          /Foot Platoon \(2\): Cannot fight in extreme cold.*Choose Another Climate/,
        );
        expect(
          screen.getByTestId('coop-launch-air-bars-force'),
        ).toHaveTextContent(/choose another climate, or move the unit out/);
        // What the climate does stands at its field, with the way back.
        const climate = within(screen.getByTestId('mission-climate'));
        expect(
          climate.getByText('Foot Platoon (2) cannot fight in this climate.'),
        ).toBeVisible();
        fireEvent.click(
          climate.getByRole('button', { name: 'Back to Temperate' }),
        );
        await drawn();
        await waitFor(() => expect(launch()).toBeEnabled());
        expect(
          screen.queryByRole('button', { name: 'Back to Temperate' }),
        ).toBeNull();
        await pickClimate(/^Frozen/);
        expect(screen.getByText('The climate is Frozen now.')).toBeVisible();
        const ice = shown();

        // With nobody left to fight, another climate is a way out as well.
        page.unmount();
        const roster = mockRosterUnits;
        mockRosterUnits = roster.map((unit) => ({
          ...unit,
          unitRef: platoon.unitRef,
          unitName: platoon.unitName,
        }));
        const barred = await open();
        expect(
          await screen.findByTestId('launch-nobody-can-fight'),
        ).toHaveTextContent(/Choose another climate, or bring a unit that can/);
        barred.unmount();
        mockRosterUnits = roster;

        // The choice outlives a reload, and the map is the same one.
        await open();
        await drawn();
        expect(
          screen.getByRole('combobox', { name: /^Climate/ }),
        ).toHaveTextContent(/Frozen, -32 °C/);
        await waitFor(() => expect(shown()).toEqual(ice));
        expect(
          await screen.findByTestId('coop-launch-air-bars-force'),
        ).toBeInTheDocument();

        await pickClimate(/^Temperate/);
        await waitFor(() => expect(launch()).toBeEnabled());
        expect(screen.queryByTestId('coop-launch-air-bars-force')).toBeNull();
        await act(async () => launch().click());
        const [{ mapConfig }] = mockLaunchCoopMission.mock.calls[0];
        expect(mapConfig.board).toBe(shown());
        expect(mapConfig.origin.recipe.site).toEqual(profile);
        expect(
          JSON.stringify(campaign.missions.get('mission-alpha')!.battles),
        ).toBe(before);
      } finally {
        read.mockRestore();
      }
    });

    it('shows a guest the map of the offer until the host names another ground', async () => {
      await guest();
      await open();
      await drawn();
      const panel = screen.getByTestId('mission-site');
      expect(panel).toHaveTextContent(
        'Tropical Plain, River, Town, Unless the Host Changes It or Hides Forces',
      );
      // The host can change the climate, so it has no padlock.
      const { Climate, ...fixed } = GALATEA;
      expect(locked(panel)).toEqual(fixed);
      expect(panel).toHaveTextContent(`Climate${Climate}`);
      expect(screen.queryByLabelText('Terrain')).toBeNull();
      expect(within(panel).getByTestId('map-size')).toBeInTheDocument();
      expect(screen.getByRole('link', { name: 'See the Map' })).toBeVisible();

      await hostPicks('Frozen Plain, River, -32 °C');
      expect(panel).toHaveTextContent('Frozen Plain, River, -32 °C');
      expect(panel).toHaveTextContent(
        'The host chose another ground: its map comes with the battle, and the conditions can differ from the briefing.',
      );
      expect(screen.queryByRole('link', { name: 'See the Map' })).toBeNull();
      expect(panel).not.toHaveTextContent('Tropical');
      expect(within(panel).queryByTestId('map-size')).toBeNull();

      await hostPicks();
      await drawn();
      expect(within(panel).getByTestId('map-size')).toBeInTheDocument();
    });

    it('gives a guest the map, air and start rows the host chose', async () => {
      const disk = getNodeCanonicalUnitService();
      const read = jest
        .spyOn(getCanonicalUnitService(), 'getById')
        .mockImplementation((id, options) => disk.getById(id, options));
      const profile = profileOn(
        { systemId: 'arluna' },
        new Date('3025-01-03T00:00:00.000Z'),
        1,
        {
          climate: 'temperate',
          landform: 'hills',
          water: 'none',
          settlement: 'none',
        },
      )!;
      const battle = {
        offeredOn: '3025-01-03',
        site: { ...(await galateaSite()), profile },
        conditions: { temperature: profile.celsius },
      };
      mockCanonicalUnitRefs = ['atlas-as7-d', 'infantry:foot-platoon-rifle'];
      try {
        // The host's own page, for the board a guest has to see.
        await host(battle, 'arluna');
        const page = await open();
        await drawn();
        fireEvent.click(screen.getByRole('combobox', { name: /^Climate/ }));
        await act(async () =>
          fireEvent.click(screen.getByRole('option', { name: /^Frozen/ })),
        );
        fireEvent.change(screen.getByLabelText('Hidden Information'), {
          target: { value: 'contact' },
        });
        await drawn();
        const hosts = shown();
        page.unmount();
        window.sessionStorage.clear();

        await guest(battle, 'arluna');
        Object.assign(
          mockRosterUnits.find(({ unitId }) => unitId === 'u-guest-1')!,
          { unitRef: 'infantry:foot-platoon-rifle', unitName: 'Foot Platoon' },
        );
        await open();
        await drawn();
        const panel = screen.getByTestId('mission-site');
        const offered = shown();
        expect(offered).not.toEqual(hosts);
        expect(screen.getByTestId('coop-launch-battle')).not.toHaveTextContent(
          'Extreme Cold',
        );
        expect(screen.queryByTestId('coop-guest-hidden')).toBeNull();
        expect(screen.getByTestId('mission-forces')).not.toHaveTextContent(
          'Cannot fight',
        );

        const { id: battleId } =
          mockGetCampaign().missions.get('mission-alpha')!.battles![0]!;
        const chosen = { climate: 'frozen', hidden: 'contact' } as const;
        // A contract can have several battles: this is about the one shown.
        mockBattleKey = battleId;
        await hostPicks('Frozen Hills, -32 °C', { ...chosen, battleId: 'x' });
        await drawn();
        expect(shown()).toEqual(offered);
        expect(panel).toHaveTextContent('Temperate Hills, Unless');
        expect(screen.queryByTestId('coop-guest-hidden')).toBeNull();

        await hostPicks('Frozen Hills, -32 °C', { ...chosen, battleId });
        await drawn();
        expect(shown()).toEqual(hosts);
        expect(panel).toHaveTextContent(
          /Frozen Hills, Unless the Host Changes It(?! or)/,
        );
        expect(panel).toHaveTextContent('ClimateFrozen, -32 °C');
        expect(panel).toHaveTextContent('The climate is Frozen now.');
        expect(panel).not.toHaveTextContent('another ground');
        expect(screen.getByTestId('coop-launch-battle')).toHaveTextContent(
          'Extreme Cold',
        );
        expect(screen.getByTestId('mission-forces')).toHaveTextContent(
          /Foot Platoon: Cannot fight in extreme cold/,
        );
        expect(screen.getByTestId('coop-guest-hidden')).toHaveTextContent(
          'Hidden Information · Each side sees the positions of enemies it spots.',
        );
        expect(panel).toHaveTextContent(
          'Hidden Information starts both sides near the edge.',
        );
        expect(panel).toHaveTextContent('Enemy Start Row');

        // Another ground has no climate to tell, and an older app tells none.
        await hostPicks('Heavy Woods', { hidden: 'contact' });
        expect(panel).toHaveTextContent('The host chose another ground');
        await hostPicks();
        await drawn();
        expect(shown()).toEqual(offered);
      } finally {
        mockBattleKey = undefined;
        read.mockRestore();
      }
    });

    it('shows a guest who picked no battle the one the host sets up', async () => {
      await guest();
      const campaign = mockGetCampaign();
      const contract = campaign.missions.get('mission-alpha')!;
      const first = { ...contract.battles[0], strengthPercent: 51 };
      const later = {
        ...first,
        id: 'scn-later',
        strengthPercent: 77,
        dueOn: '3999-01-01',
      };
      campaign.missions.set(contract.id, {
        ...contract,
        battles: [first, later],
      });
      await open();
      const briefing = screen.getByTestId('coop-launch-battle');
      expect(briefing).toHaveTextContent('51%');
      await hostPicks('Heavy Woods', { battleId: 'scn-later' });
      expect(briefing).toHaveTextContent('77%');
      // Back on the offer the host still sets up the same battle.
      await hostPicks(undefined, { battleId: 'scn-later' });
      expect(briefing).toHaveTextContent('77%');
    });

    it('draws the map for the start rows of Hidden Information', async () => {
      await host();
      await open();
      await drawn();
      const before = shown();
      fireEvent.change(screen.getByLabelText('Hidden Information'), {
        target: { value: 'contact' },
      });
      expect(screen.getByTestId('coop-launch-mission')).toBeDisabled();
      await drawn();
      const board = shown();
      expect(board).not.toEqual(before);
      const launch = screen.getByTestId('coop-launch-mission');
      await waitFor(() => expect(launch).toBeEnabled());
      await inSharedCampaign(async () => launch.click());
      expect(mockLaunchCoopMission.mock.calls[0][0].mapConfig.board).toBe(
        board,
      );
    });

    it('goes on from a reinforcement roll only with the map of who is left', async () => {
      const campaign = await host();
      const crowd = Array.from({ length: 14 }, (_, at) => `u-guest-${at + 1}`);
      const withOption = (battle: Partial<IContractBattle> = {}) => {
        const contract = campaign.missions.get('mission-alpha')!;
        return {
          ...campaign,
          options: { ...campaign.options, reinforcementsArriveLater: true },
          forces: new Map(campaign.forces).set(
            'force-guest',
            makeForce('force-guest', crowd),
          ),
          missions: new Map([
            [
              contract.id,
              {
                ...contract,
                battles: contract.battles!.map((each) => ({
                  ...each,
                  ...battle,
                })),
              },
            ],
          ]),
        };
      };
      mockGetCampaign.mockReturnValue(withOption());
      await open();
      await drawn();
      fireEvent.change(screen.getByLabelText('Arrival'), {
        target: { value: 'later' },
      });
      const launch = screen.getByTestId('coop-launch-mission');
      await waitFor(() => expect(launch).toBeEnabled());
      mockLaunchCoopMission.mockResolvedValueOnce({
        ok: false,
        retryable: false,
        rolled: ['force-guest'],
        error: 'The reinforcements have rolled.',
      });
      mockLoadPersistedCampaign.mockImplementation(async () => {
        mockGetCampaign.mockReturnValue(
          withOption({
            reinforcements: {
              'force-guest': { result: 'turnedBack', unitIds: crowd },
            },
          }),
        );
        mockCampaignStoreApi = { ...mockCampaignStoreApi };
        return true;
      });
      let answer!: () => void;
      const { missionBoard: real } = jest.requireActual<
        typeof import('@/lib/campaign/encounter/missionBoard')
      >('@/lib/campaign/encounter/missionBoard');
      jest.mocked(missionBoard).mockImplementationOnce(async (...asked) => {
        await new Promise<void>((resolve) => (answer = resolve));
        return real(...asked);
      });
      await inSharedCampaign(async () => launch.click());
      const go = await screen.findByRole('button', { name: 'Go to Battle' });
      expect(go).toBeDisabled();
      await waitFor(() => expect(answer).toBeDefined());
      await act(async () => answer());
      await waitFor(() => expect(go).toBeEnabled());
    });

    it('launches a climate chosen before only once the star map is here', async () => {
      const campaign = await host({
        site: {
          ...(await galateaSite()),
          // Scorched country has neither a river nor a town.
          profile: {
            ...(await galateaSite()).profile,
            water: 'none',
            settlement: 'none',
          },
        },
      });
      window.sessionStorage.setItem(
        'mekstation.campaign.missionGround',
        JSON.stringify({
          battle: JSON.stringify(['campaign-coop-1', 'mission-alpha', null]),
          ground: { climate: 'scorched' },
        }),
      );
      expect(campaign.id).toBe('campaign-coop-1');
      const map = await loadStarMap();
      let arrive!: (map: IStarMap) => void;
      jest.mocked(isStarMapLoaded).mockReturnValue(false);
      jest
        .mocked(loadStarMap)
        .mockReturnValue(new Promise((resolve) => (arrive = resolve)));
      try {
        await open();
        await drawn();
        const launch = screen.getByTestId('coop-launch-mission');
        expect(shown()).toBeDefined();
        expect(launch).toBeDisabled();
        expect(screen.getByText('Waiting for the map')).toBeInTheDocument();
        await act(async () => arrive(map));
        await drawn();
        await waitFor(() => expect(launch).toBeEnabled());
        expect(
          screen.getByRole('combobox', { name: /^Climate/ }),
        ).toHaveTextContent(/^Scorched/);
      } finally {
        const actual = jest.requireActual<
          typeof import('@/lib/starmap/starMap')
        >('@/lib/starmap/starMap');
        jest.mocked(isStarMapLoaded).mockImplementation(actual.isStarMapLoaded);
        jest.mocked(loadStarMap).mockImplementation(actual.loadStarMap);
      }
    });

    it('bars none of a guest’s units by the air of a ground the host replaced', async () => {
      const disk = getNodeCanonicalUnitService();
      const read = jest
        .spyOn(getCanonicalUnitService(), 'getById')
        .mockImplementation((id, options) => disk.getById(id, options));
      try {
        await guest({ conditions: { taint: 'toxic' } });
        Object.assign(
          mockRosterUnits.find(({ unitId }) => unitId === 'u-guest-1')!,
          {
            unitRef: 'infantry:foot-platoon-rifle',
            unitName: 'Foot Platoon',
          },
        );
        await open();
        expect(
          await screen.findByText(/Foot Platoon: Cannot fight/),
        ).toBeInTheDocument();
        await hostPicks('Frozen Plain, River, -32 °C');
        expect(screen.queryByText(/Cannot fight/)).toBeNull();
        await hostPicks();
        expect(
          await screen.findByText(/Foot Platoon: Cannot fight/),
        ).toBeInTheDocument();
      } finally {
        read.mockRestore();
      }
    });

    describe('opened before, with its encounter stored', () => {
      /** The stored map, and the page of a battle that holds it. */
      const stored = async (change: (map: IMapConfiguration) => object) => {
        await solo({ encounterId: 'enc-1' });
        const made = (await missionBoard(
          {
            scenarioType: 'standup',
            conditions: {},
            site: await galateaSite(),
          },
          3,
        )) as IMissionBoard;
        const mapConfig = {
          radius: made.board.radius,
          terrain: 'clear',
          playerDeploymentZone: 'south',
          opponentDeploymentZone: 'north',
          board: made.board,
          origin: made.origin,
        } as IMapConfiguration;
        const kept = { ...mapConfig, ...change(mapConfig) };
        const answers: Record<string, object> = {
          '/api/encounters/enc-1': {
            encounter: {
              id: 'enc-1',
              playerForce: { forceId: 'f-1' },
              mapConfig: kept,
            },
          },
          '/api/encounters/enc-1/validate': {
            validation: { valid: true, errors: [], warnings: [] },
          },
          '/api/forces/f-1': {
            force: {
              assignments: mockRosterUnits.map((unit) => ({
                id: `slot-${unit.unitId}`,
                rosterUnitId: unit.unitId,
                unitId: unit.unitRef,
                pilotId: unit.pilotId ?? null,
              })),
            },
          },
        };
        const answer = global.fetch;
        const spy = jest.fn(async (url: RequestInfo | URL, init) => {
          const body = answers[String(url)];
          return body
            ? ({ ok: true, status: 200, json: async () => body } as Response)
            : answer(url, init);
        });
        global.fetch = spy as typeof fetch;
        jest.mocked(missionBoard).mockClear();
        return {
          kept,
          asked: spy,
          restore: () => {
            global.fetch = answer;
          },
        };
      };
      const launchable = () =>
        waitFor(() =>
          expect(screen.getByTestId('launch-mission-direct')).toBeEnabled(),
        );

      it('shows the map the player edited, and a new one only for other units', async () => {
        const { kept, asked, restore } = await stored(({ board }) => ({
          board: { ...board!, name: 'My Hill', hexes: board!.hexes.slice(1) },
        }));
        try {
          await open();
          await launchable();
          const panel = screen.getByTestId('mission-site');
          expect(shown()).toEqual(kept.board);
          expect(missionBoard).not.toHaveBeenCalled();
          expect(panel).toHaveTextContent('My Hill');
          expect(panel).toHaveTextContent(
            'You opened this battle before, so its map is kept.',
          );
          // The contract did not set this ground.
          expect(locked(panel)).toEqual({ Planet: 'Galatea' });

          const atlas = screen.getByRole('checkbox', { name: 'Deploy Atlas' });
          fireEvent.click(atlas);
          await waitFor(() => expect(missionBoard).toHaveBeenCalled());
          await launchable();
          expect(shown()).not.toEqual(kept.board);
          expect(locked(panel)).toEqual(GALATEA);
          expect(panel).not.toHaveTextContent('so its map is kept');

          fireEvent.click(atlas);
          await waitFor(() => expect(shown()).toEqual(kept.board));
          expect(asked.mock.calls.every(([, init]) => !init?.method)).toBe(
            true,
          );
        } finally {
          restore();
        }
      });

      it('names the contract’s ground while the stored map is still its own', async () => {
        const { kept, restore } = await stored(() => ({}));
        try {
          await open();
          await launchable();
          expect(shown()).toEqual(kept.board);
          expect(missionBoard).not.toHaveBeenCalled();
          expect(locked(screen.getByTestId('mission-site'))).toEqual(GALATEA);
        } finally {
          restore();
        }
      });
    });

    it.each([
      ['a solo player', solo, 'mission-site', 'launch-mission-direct'],
      ['the host', host, 'coop-mission-ground', 'coop-launch-mission'],
      ['a guest', guest, 'mission-site', 'coop-join-mission'],
    ])(
      'tells %s before the launch that no map is possible',
      async (_who, as, panelId, button) => {
        await as({
          allies: Array(80).fill({ unitRef: 'griffin-grf-1n', name: 'Ally' }),
        });
        await open();
        await drawn();
        const panel = screen.getByTestId(panelId);
        expect(panel).toHaveTextContent(
          /A map for \d+ units is too large to generate from this site\. The battle is on Clear ground instead\./,
        );
        expect(panel).not.toHaveTextContent('Tropical Plain');
        expect(shown()).toBeUndefined();
        await waitFor(() => expect(screen.getByTestId(button)).toBeEnabled());
      },
    );

    it('can try a map again that broke off', async () => {
      await host();
      jest.mocked(generateBattlefield).mockImplementationOnce(() => {
        throw new Error('broken');
      });
      await open();
      await drawn();
      const panel = screen.getByTestId('coop-mission-ground');
      expect(panel).toHaveTextContent(/could not be drawn/);
      await waitFor(() =>
        expect(screen.getByTestId('coop-launch-mission')).toBeEnabled(),
      );
      fireEvent.click(screen.getByRole('button', { name: 'Try Again' }));
      await drawn();
      expect(panel).not.toHaveTextContent(/could not be drawn/);
      expect(shown()).toBeDefined();
    });
  });

  it('counts the allies when it says a board is small', async () => {
    rememberHostedCoopMatch('match-launch-1', 'host');
    mockGetCampaign.mockReturnValue(
      makeTravelCampaign({
        allies: Array(4).fill({ unitRef: 'griffin-grf-1n', name: 'Griffin' }),
      }),
    );
    await act(async () => {
      render(<CoopMissionLaunchPage />);
    });
    const content = [
      'size 11 11',
      ...Array.from({ length: 121 }, () => 'hex 0101 0 "" ""'),
      'end',
    ].join('\n');
    const file = new File([content], 'Small.board');
    Object.defineProperty(file, 'text', { value: async () => content });
    fireEvent.change(screen.getByTestId('map-board-input'), {
      target: { files: [file] },
    });
    expect(
      await screen.findByText(/^This board is small for/),
    ).toHaveTextContent(/the 4 units on your side\./);
  });

  it('explains hidden objectives at the host’s choice before the map', async () => {
    rememberHostedCoopMatch('match-launch-1', 'host');
    mockGetCampaign.mockReturnValue(makeTravelCampaign());
    await act(async () => {
      render(<CoopMissionLaunchPage />);
    });

    const setting = screen.getByLabelText('Hidden Information');
    const picker = screen.getByTestId('coop-participation-picker');
    const deploy = screen.getByTestId('participation-deploy');
    const hq = screen.getByTestId('participation-command-hq');
    expect(picker.compareDocumentPosition(setting)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
    expect(picker).not.toHaveTextContent(/turn off hidden information/i);
    expect(picker).not.toHaveTextContent(/custom objective/i);
    expect(picker).toHaveTextContent(/the rules decide the result/i);
    expect(deploy.querySelector('[data-icon-name="check"]')).toBeVisible();
    const startRows = () =>
      new Set(
        within(screen.getByTestId('coop-mission-ground'))
          .getAllByTestId('start-mark-player')
          .map((mark) => mark.dataset.row),
      );
    const openRows = startRows();
    fireEvent.change(setting, { target: { value: 'identified' } });
    // Hidden information moves the sides apart, and the map shows it.
    expect(startRows()).not.toEqual(openRows);
    expect(picker).not.toHaveTextContent(/custom objective/i);
    expect(picker).toHaveTextContent(/the rules decide the result/i);
    expect(deploy).toHaveTextContent(/the app referees/i);
    expect(deploy).not.toHaveTextContent(/decide the result/i);
    expect(hq).toHaveTextContent(/game master.*see both sides/i);
    expect(setting).toHaveAccessibleDescription(/design.*approximate armor/i);
    expect(setting).toHaveAccessibleDescription(
      /only the host in Command HQ can reveal units, correct mistakes and rewind the battle/i,
    );
    expect(
      setting.compareDocumentPosition(
        screen.getByTestId('coop-launch-mission'),
      ),
    ).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(
      screen
        .getByTestId('coop-launch-mission')
        .compareDocumentPosition(screen.getByTestId('coop-mission-ground')),
    ).toBe(Node.DOCUMENT_POSITION_FOLLOWING);

    fireEvent.click(hq);
    expect(hq).toHaveAttribute('aria-pressed', 'true');
    expect(hq.querySelector('[data-icon-name="check"]')).toBeVisible();
    expect(deploy.querySelector('[data-icon-name="check"]')).toBeNull();
    fireEvent.change(setting, { target: { value: 'contact' } });
    expect(setting).not.toHaveAccessibleDescription(/approximate armor/i);
    expect(picker).not.toHaveTextContent(/turn off hidden information/i);
    fireEvent.change(setting, { target: { value: 'exact' } });
    expect(setting).toHaveAccessibleDescription(/full record sheet/i);
    expect(picker).not.toHaveTextContent(/turn off hidden information/i);
    fireEvent.change(setting, { target: { value: '' } });
    expect(picker).not.toHaveTextContent(
      /turn off hidden information|the app referees/i,
    );
    expect(hq).toHaveAttribute('aria-pressed', 'true');
  });

  it.each([
    ['open, as before,', '', undefined],
    [
      'with hidden information',
      'identified',
      { fogOfWar: true, fogDetail: 'identified' },
    ],
  ])('launches a co-op mission %s', async (_name, pick, hidden) => {
    shareMissionWithGuest('Hidden');
    let page!: ReturnType<typeof render>;
    const open = async () => {
      await act(async () => {
        page = render(<CoopMissionLaunchPage />);
      });
    };
    const setting = () => screen.getByLabelText('Hidden Information');
    await open();
    expect(setting()).toHaveValue('');
    // The fold's title already says it, so the list has a name for screen readers only.
    expect(screen.getAllByText(/Hidden Information/)).toHaveLength(1);
    fireEvent.change(setting(), { target: { value: pick } });
    // A reload keeps the choice.
    page.unmount();
    await open();
    expect(setting()).toHaveValue(pick);

    const launchButton = await screen.findByTestId('coop-launch-mission');
    await waitFor(() => expect(launchButton).not.toBeDisabled());
    await inSharedCampaign(async () => launchButton.click());
    expect(mockLaunchCoopMission.mock.calls[0][3].mission.hidden).toEqual(
      hidden,
    );
    // The contract's next battle, by the same link, is open again.
    page.unmount();
    await open();
    expect(setting()).toHaveValue('');
  });

  it('lets the host have other forces arrive later, and shows what they roll', async () => {
    mockGetCampaign.mockReturnValue(makeTravelCampaign());
    publishCoopParticipation({
      matchId: 'match-launch-1',
      missionId: 'mission-alpha',
      playerId: 'guest',
      role: 'guest',
      choice: 'deploy',
      forceId: 'force-guest',
    });
    await act(async () => {
      render(<CoopMissionLaunchPage />);
    });
    fireEvent.click(screen.getByTestId('participation-deploy'));
    fireEvent.change(screen.getByLabelText('Your Force'), {
      target: { value: 'force-host' },
    });
    // As before until the host chooses otherwise.
    const arrival = () => screen.getByTestId('coop-mission-arrival');
    expect(arrival()).toHaveTextContent(
      'Arrival · All Forces Start on the Map',
    );
    expect(screen.queryByTestId('coop-reinforcements')).toBeNull();
    fireEvent.change(screen.getByLabelText('Arrival'), {
      target: { value: 'later' },
    });
    expect(arrival()).toHaveTextContent('Arrival · Other Forces Arrive Later');
    expect(screen.getByTestId('coop-reinforcements')).toHaveTextContent(
      /Force force-guest \(The Other Player\).*The Other Player may have to sit this battle out: \d+% that their only force is turned back or caught\./,
    );

    const launchButton = screen.getByTestId('coop-launch-mission');
    await waitFor(() => expect(launchButton).not.toBeDisabled());
    mockLaunchCoopMission.mockResolvedValueOnce({
      ok: false,
      retryable: false,
      rolled: ['force-guest'],
      error: 'The reinforcements have rolled. Launch the mission again.',
    });
    mockLoadPersistedCampaign.mockImplementation(async () => {
      mockGetCampaign.mockReturnValue(makeTravelCampaign(TURNED_BACK));
      mockCampaignStoreApi = { ...mockCampaignStoreApi };
      return true;
    });
    await inSharedCampaign(async () => launchButton.click());
    expect(
      mockLaunchCoopMission.mock.calls[0][3].mission.forcesArriveLater,
    ).toBe(true);
    expect(mockRouterPush).not.toHaveBeenCalled();
    expect(screen.queryByTestId('coop-launch-error')).toBeNull();
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent(/Force force-guest/);
    expect(dialog).toHaveTextContent(/turned back/i);

    await inSharedCampaign(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Go to Battle' }));
    });
    // The other player's force stays out, so that player watches from HQ.
    expect(mockLaunchCoopMission.mock.calls[1][1]).toEqual([
      expect.objectContaining({ role: 'host', participation: 'deploy' }),
      expect.objectContaining({ role: 'guest', participation: 'command-hq' }),
    ]);
    expect(mockRouterPush).toHaveBeenCalled();
  });

  it.each([
    [
      'the campaign does not use the option',
      {},
      false,
      'All Forces Start on the Map',
    ],
    [
      'the option went off after forces had rolled',
      TURNED_BACK,
      false,
      'The campaign option Reinforcements Arrive Later is off.',
    ],
    [
      'forces have rolled already',
      TURNED_BACK,
      true,
      'Other Forces Arrive Later',
    ],
  ])('holds the arrival when %s', async (_name, battle, option, words) => {
    mockGetCampaign.mockReturnValue(makeTravelCampaign(battle, option));
    await act(async () => {
      render(<CoopMissionLaunchPage />);
    });
    expect(screen.getByLabelText('Arrival')).toBeDisabled();
    expect(screen.getByTestId('coop-mission-arrival')).toHaveTextContent(words);
  });

  it('launches a co-op mission and has the server settle it', async () => {
    const campaign = shareMissionWithGuest('Settle');
    mockRequestCoopSettlement.mockRejectedValueOnce(
      new Error('The server could not settle this battle.'),
    );
    await act(async () => {
      render(<CoopMissionLaunchPage />);
    });
    const settle = screen.getByRole('button', {
      name: 'Settle Without Playing',
    });
    await waitFor(() => expect(settle).not.toBeDisabled());
    const confirm = async () => {
      fireEvent.click(settle);
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Settle Battle' }));
      });
    };
    await confirm();
    expect(screen.getByTestId('coop-launch-error')).toHaveTextContent(
      'The server could not settle this battle.',
    );
    expect(mockRouterPush).not.toHaveBeenCalled();
    // The mission is on the server already: only the settling is asked again.
    await confirm();
    expect(mockLaunchCoopMission).toHaveBeenCalledTimes(1);
    expect(mockRequestCoopSettlement).toHaveBeenLastCalledWith(
      'match-launch-1',
      'mission-match-1',
    );
    expect(mockRouterPush).toHaveBeenCalledWith(
      `/gameplay/campaigns/${campaign.id}/missions`,
    );
  });

  it('launches a co-op mission without quirks when the campaign plays without them', async () => {
    const baseCampaign = createCampaign('Co-op Without Quirks', 'mercenary');
    const rootForce = makeForce(baseCampaign.rootForceId, ['u-host-1']);
    const guestForce = makeForce('force-guest', ['u-guest-1']);
    const mission = createMission({
      id: 'mission-alpha',
      name: 'Selected mission',
    });
    mockGetCampaign.mockReturnValue({
      ...baseCampaign,
      id: 'campaign-coop-1',
      options: { ...baseCampaign.options, playWithoutQuirks: true },
      missions: new Map([[mission.id, mission]]),
      forces: new Map([
        [rootForce.id, rootForce],
        [guestForce.id, guestForce],
      ]),
      coopSession: createHostCoopSession('ABC234', 'match-launch-1'),
    });
    publishCoopParticipation({
      matchId: 'match-launch-1',
      missionId: 'mission-alpha',
      playerId: 'guest',
      role: 'guest',
      choice: 'deploy',
      forceId: guestForce.id,
    });
    await act(async () => {
      render(<CoopMissionLaunchPage />);
    });
    const launchButton = await screen.findByTestId('coop-launch-mission');
    await waitFor(() => expect(launchButton).not.toBeDisabled());
    await act(async () => {
      launchButton.click();
    });
    expect(mockLaunchCoopMission.mock.calls[0][0]).toMatchObject({
      optionalRules: ['quirks_off'],
    });
  });

  it('materializes non-co-op mission launch before routing to the encounter', async () => {
    const campaign = makeSoloLaunchCampaign('Solo Launch Probe');
    mockGetCampaign.mockReturnValue(campaign);

    await act(async () => {
      render(<CoopMissionLaunchPage />);
    });

    expect(
      screen.getByText('Solo Launch Probe - Selected mission'),
    ).toBeInTheDocument();
    expect(
      screen.getByTestId('mission-readiness-customize-atlas-as7-d'),
    ).toHaveAttribute(
      'href',
      expect.stringMatching(
        /\/customizer\/[^/?#]+\/structure\?[\s\S]*mode=campaign-refit[\s\S]*campaignId=campaign-coop-1[\s\S]*unitId=atlas-as7-d/,
      ),
    );

    await act(async () => {
      screen.getByTestId('launch-mission-direct').click();
    });

    expect(mockLaunchCoopMission).not.toHaveBeenCalled();
    await waitFor(() => {
      expect(mockMaterializeCampaignMissionEncounter).toHaveBeenCalledWith(
        expect.objectContaining({
          campaign,
          missionId: 'mission-alpha',
          rosterUnits: [
            expect.objectContaining({
              unitId: 'atlas-as7-d',
              unitRef: 'atlas-as7-d',
            }),
          ],
        }),
      );
      expect(mockRouterPush).toHaveBeenCalledWith(
        '/gameplay/encounters/encounter-solo-1/pre-battle?campaignId=campaign-coop-1&missionId=mission-alpha',
      );
    });
    expect(mockSaveCampaign).toHaveBeenCalledTimes(1);
    expect(mockPersistCampaign).toHaveBeenCalledTimes(1);
    expect(mockPersistCampaign.mock.invocationCallOrder[0]).toBeLessThan(
      mockRouterPush.mock.invocationCallOrder[0],
    );
  });

  it.each([
    ['opens the battle once the server answers', false],
    ['opens nothing for a player who has left', true],
  ])('says that the server is silent, and %s', async (_what, leaves) => {
    mockGetCampaign.mockReturnValue(makeSoloLaunchCampaign('Solo Launch'));
    let answer: (result: object) => void = () => undefined;
    mockMaterializeCampaignMissionEncounter.mockReturnValue(
      new Promise((resolve) => (answer = resolve)),
    );
    const page = render(<CoopMissionLaunchPage />);
    await act(async () => undefined);
    await act(async () => {
      screen.getByTestId('launch-mission-direct').click();
    });
    await waitFor(() =>
      expect(mockMaterializeCampaignMissionEncounter).toHaveBeenCalled(),
    );
    const { onSilent, left } =
      mockMaterializeCampaignMissionEncounter.mock.calls[0][0];
    act(() => onSilent('Trying again…'));
    expect(screen.getByTestId('mission-launch-error')).toHaveTextContent(
      'Trying again…',
    );
    act(() => onSilent(null));
    expect(screen.queryByText('Trying again…')).toBeNull();

    expect(left.aborted).toBe(false);
    if (leaves) page.unmount();
    expect(left.aborted).toBe(leaves);
    await act(async () => answer({ encounterId: 'encounter-solo-1' }));
    await waitFor(() => expect(mockPersistCampaign).toHaveBeenCalled());
    await act(async () => undefined);
    expect(mockRouterPush).toHaveBeenCalledTimes(leaves ? 0 : 1);
  });

  it('keeps the launch page in place when the campaign checkpoint fails', async () => {
    const campaign = makeSoloLaunchCampaign('Solo Launch Persistence Failure');
    mockGetCampaign.mockReturnValue(campaign);
    mockPersistCampaign.mockResolvedValue({
      status: 'error',
      errorMessage: 'disk unavailable',
      retriedConflict: false,
    });

    await act(async () => {
      render(<CoopMissionLaunchPage />);
    });

    await act(async () => {
      screen.getByTestId('launch-mission-direct').click();
    });

    expect(await screen.findByTestId('mission-launch-error')).toHaveTextContent(
      'disk unavailable',
    );
    expect(mockRouterPush).not.toHaveBeenCalled();
  });

  it('does not attempt authoritative persistence when the local checkpoint fails', async () => {
    const campaign = makeSoloLaunchCampaign(
      'Solo Launch Local Persistence Failure',
    );
    mockGetCampaign.mockReturnValue(campaign);
    mockSaveCampaign.mockReturnValue({
      committed: false,
      reason: 'local checkpoint unavailable',
    });

    await act(async () => {
      render(<CoopMissionLaunchPage />);
    });

    await act(async () => {
      screen.getByTestId('launch-mission-direct').click();
    });

    expect(await screen.findByTestId('mission-launch-error')).toHaveTextContent(
      'local checkpoint unavailable',
    );
    expect(mockPersistCampaign).not.toHaveBeenCalled();
    expect(mockRouterPush).not.toHaveBeenCalled();
  });

  it.each([
    {
      persistenceResult: {
        status: 'conflict',
        conflictServerRecord: {},
        retriedConflict: false,
      },
      expectedMessage: 'Resolve the save conflict before launching.',
      status: 'conflict',
    },
    {
      persistenceResult: { status: 'skipped', retriedConflict: false },
      expectedMessage: 'Campaign checkpoint was skipped.',
      status: 'skipped',
    },
  ])(
    'keeps the launch page in place for a $status authoritative checkpoint',
    async ({ persistenceResult, expectedMessage }) => {
      const campaign = makeSoloLaunchCampaign(
        'Solo Launch Incomplete Persistence',
      );
      mockGetCampaign.mockReturnValue(campaign);
      mockPersistCampaign.mockResolvedValue(persistenceResult);

      await act(async () => {
        render(<CoopMissionLaunchPage />);
      });

      await act(async () => {
        screen.getByTestId('launch-mission-direct').click();
      });

      expect(
        await screen.findByTestId('mission-launch-error'),
      ).toHaveTextContent(expectedMessage);
      expect(mockRouterPush).not.toHaveBeenCalled();
    },
  );

  it('blocks non-co-op mission launch when readiness projection has blockers', async () => {
    mockRosterUnits = [
      {
        unitId: 'unit-destroyed',
        unitName: 'Destroyed Locust',
        chassisVariant: 'LCT-1V',
        readiness: 'Destroyed',
      },
    ];
    const campaign = {
      ...createCampaign('Solo Blocked Probe', 'mercenary'),
      id: 'campaign-coop-1',
    };
    mockGetCampaign.mockReturnValue(campaign);

    await act(async () => {
      render(<CoopMissionLaunchPage />);
    });

    expect(screen.getByTestId('mission-readiness-panel')).toBeInTheDocument();
    expect(screen.getByTestId('mission-readiness-status')).toHaveTextContent(
      'Launch blocked',
    );
    expect(screen.getByTestId('launch-mission-direct')).toBeDisabled();

    await act(async () => {
      screen.getByTestId('launch-mission-direct').click();
    });

    expect(mockMaterializeCampaignMissionEncounter).not.toHaveBeenCalled();
    expect(mockRouterPush).not.toHaveBeenCalled();
  });
});

// =============================================================================
// Co-op launch revalidates custom-source authority
//
// mission-contracts "Campaign launch requires an authoritative canonical
// source" / Scenario "Co-op launch revalidates authority": a missing,
// foreign or mislabelled custom-source reference SHALL reject before
// composition or encounter launch, and the client SHALL NOT synthesize
// source identity, force membership, construction authority, or a stock
// fallback.
// =============================================================================

/**
 * An encounter launcher that records whether composition ever reached
 * the repository. A denied launch must leave every counter at zero.
 */
function spyLauncherService() {
  const created: string[] = [];
  const launched: string[] = [];
  const service = {
    createEncounter: (input: { readonly name: string }) => {
      created.push(input.name);
      return { success: true, id: 'repo-enc-coop-1' };
    },
    updateEncounter: () => ({ success: true, id: 'repo-enc-coop-1' }),
    setPlayerForce: () => ({ success: true, id: 'repo-enc-coop-1' }),
    launchEncounter: async (id: string) => {
      launched.push(id);
      return { success: true, id };
    },
    getEncounter: () => ({ gameSessionId: 'game-session-coop-1' }),
  };
  return { service, created, launched };
}

/**
 * Route the page's launch through the REAL `launchCoopMission` so the
 * shared admission guard actually runs, with the repository replaced by
 * a spy. Loaded lazily so the other suites keep the light mock.
 */
function useRealCoopLaunch(service: unknown): void {
  mockLaunchCoopMission.mockImplementation(async (...args: unknown[]) => {
    const { launchCoopMission } = jest.requireActual<
      typeof import('@/lib/campaign/coop/launchCoopMission')
    >('@/lib/campaign/coop/launchCoopMission');
    return launchCoopMission(
      args[0] as Parameters<typeof launchCoopMission>[0],
      args[1] as Parameters<typeof launchCoopMission>[1],
      service as Parameters<typeof launchCoopMission>[2],
      args[3] as Parameters<typeof launchCoopMission>[3],
    );
  });
}

describe('CoopMissionLaunchPage - custom-source authority revalidation', () => {
  const HOST_UNIT = 'u-host-1';
  const GUEST_UNIT = 'u-guest-1';
  const CUSTOM_REF = 'custom-coop-atlas';

  function customRoster(
    unitRef: string,
    unitSource: 'custom' | 'canonical' = 'custom',
  ): void {
    const common = { chassisVariant: 'AS7-D', readiness: 'Ready' as const };
    mockRosterUnits = [
      {
        ...common,
        unitId: HOST_UNIT,
        unitName: 'Saved Atlas',
        unitRef,
        unitSource,
        pilotId: 'pilot-host',
      },
      {
        ...common,
        unitId: GUEST_UNIT,
        unitName: 'Atlas',
        unitRef: 'atlas-as7-d',
        unitSource: 'canonical',
        pilotId: 'pilot-guest',
      },
    ];
  }

  async function renderAndLaunchCoop(): Promise<void> {
    const baseCampaign = createCampaign('Co-op Custom Authority', 'mercenary');
    const rootForce = makeForce(baseCampaign.rootForceId, [HOST_UNIT]);
    mockGetCampaign.mockReturnValue({
      ...baseCampaign,
      missions: new Map([
        [
          'mission-alpha',
          createMission({ id: 'mission-alpha', name: 'Selected mission' }),
        ],
      ]),
      id: 'campaign-coop-1',
      forces: new Map([
        [rootForce.id, rootForce],
        ['force-guest', makeForce('force-guest', [GUEST_UNIT])],
      ]),
      coopSession: createHostCoopSession('ABC234', 'match-launch-1'),
    });
    publishCoopParticipation({
      matchId: 'match-launch-1',
      missionId: 'mission-alpha',
      playerId: 'guest',
      role: 'guest',
      choice: 'deploy',
      forceId: 'force-guest',
    });

    await act(async () => {
      render(<CoopMissionLaunchPage />);
    });
    const launchButton = await screen.findByTestId('coop-launch-mission');
    await waitFor(() => {
      expect(launchButton).not.toBeDisabled();
    });
    await act(async () => {
      launchButton.click();
    });
  }

  beforeEach(() => {
    mockCampaignStoreApi = { ...mockCampaignStoreApi };
    mockRouterPush.mockReset();
    mockGetCampaign.mockReset();
    mockLaunchCoopMission.mockReset();
    mockCanonicalUnitRefs = ['atlas-as7-d'];
    mockCustomCombatRefs = [];
    _resetCoopRuntimeSessions();
  });

  // Same membership branch as the row above (roster_source_custom); the
  // discriminator is a POPULATED catalog that simply does not list this
  // ref. Deliberately not called "foreign": in the spec, foreign names a
  // mismatched campaign SNAPSHOT (snapshot_foreign), which is pinned in
  // packages/server/src/lib/campaign/coop/__tests__/launchCoopMission.test.ts, not here.
  it('rejects a co-op launch whose custom-source reference is not a member of a populated custom combat catalog', async () => {
    const spy = spyLauncherService();
    useRealCoopLaunch(spy.service);
    mockCustomCombatRefs = ['custom-other-owner'];
    customRoster(CUSTOM_REF);

    await renderAndLaunchCoop();

    expect(await screen.findByTestId('coop-launch-error')).toHaveTextContent(
      'cannot launch yet',
    );
    expect(spy.created).toEqual([]);
    expect(spy.launched).toEqual([]);
    expect(mockRouterPush).not.toHaveBeenCalled();
  });

  it('rejects a co-op launch whose custom catalog reference is labelled a canonical source', async () => {
    const spy = spyLauncherService();
    useRealCoopLaunch(spy.service);
    mockCustomCombatRefs = [CUSTOM_REF];
    customRoster(CUSTOM_REF, 'canonical');

    await renderAndLaunchCoop();

    expect(await screen.findByTestId('coop-launch-error')).toHaveTextContent(
      'custom catalog reference under a canonical source',
    );
    expect(spy.created).toEqual([]);
    expect(spy.launched).toEqual([]);
    expect(mockRouterPush).not.toHaveBeenCalled();
  });

  it('admits a co-op launch whose custom-source reference has exact custom catalog membership', async () => {
    const spy = spyLauncherService();
    useRealCoopLaunch(spy.service);
    mockCustomCombatRefs = [CUSTOM_REF];
    customRoster(CUSTOM_REF);

    await renderAndLaunchCoop();

    expect(screen.queryByTestId('coop-launch-error')).toBeNull();
    expect(spy.launched).toEqual(['repo-enc-coop-1']);
    // The selected saved identity reached the launch guard unchanged —
    // no stock stand-in, no synthesized source.
    const admission = mockLaunchCoopMission.mock.calls[0]?.[3] as {
      readonly selectedUnits: readonly {
        readonly unitId: string;
        readonly unitRef?: string;
        readonly unitSource?: unknown;
      }[];
    };
    expect(admission.selectedUnits).toContainEqual(
      expect.objectContaining({
        unitId: HOST_UNIT,
        unitRef: CUSTOM_REF,
        unitSource: 'custom',
      }),
    );
    expect(mockRouterPush).toHaveBeenCalledWith(
      '/gameplay/encounters/repo-enc-coop-1?campaignId=campaign-coop-1&missionId=mission-alpha',
    );
  });
});

describe('CoopMissionLaunchPage - creator binding and reseat (P2CG1G2)', () => {
  const MATCH = 'match-launch-1';
  const CAMPAIGN = 'campaign-coop-1';
  const TS = '2026-10-18T00:00:00.000Z';

  /** Stores the guest's credential for `MATCH`, over any host one. */
  function storeGuestToken(): void {
    storeCoopCampaignToken({
      matchId: MATCH,
      playerId: 'pid-guest-1',
      wireToken: 'wire',
      displayName: 'Guest',
    });
  }

  interface ILaunchSocket extends ICampaignSyncWebSocket {
    readonly sent: string[];
    open(): void;
    inject(message: unknown): void;
  }
  const sockets: ILaunchSocket[] = [];
  function launchSocket(): ILaunchSocket {
    const socket: ILaunchSocket = {
      readyState: 0,
      onopen: null,
      onmessage: null,
      onerror: null,
      onclose: null,
      sent: [],
      send(data: string) {
        socket.sent.push(data);
      },
      close() {
        socket.readyState = 3;
        socket.onclose?.({});
      },
      open() {
        socket.readyState = 1;
        socket.onopen?.({});
      },
      inject(message: unknown) {
        socket.onmessage?.({ data: JSON.stringify(message) });
      },
    };
    sockets.push(socket);
    return socket;
  }
  const originalWebSocket = (globalThis as { WebSocket?: unknown }).WebSocket;

  function participations(socket: ILaunchSocket) {
    return socket.sent
      .map(
        (raw) => JSON.parse(raw) as { kind: string; participation?: unknown },
      )
      .filter((frame) => frame.kind === 'CampaignParticipation');
  }

  function guestPick(choice: 'deploy' | 'command-hq' = 'deploy') {
    return {
      kind: 'CampaignParticipation',
      matchId: MATCH,
      ts: TS,
      // The server names players by their real ids.
      playerId: 'pid-guest-1',
      role: 'guest',
      participation: {
        missionId: 'mission-alpha',
        ...(choice === 'deploy' ? { forceId: 'force-guest' } : {}),
        choice,
      },
    };
  }

  /** A second transport bound to the same GM seat (a rejoin's replacement). */
  function connectReplacement(campaignId = CAMPAIGN) {
    const socket = launchSocket();
    const transport = connectCampaignSyncTransport({
      expectedCampaignId: campaignId,
      matchId: MATCH,
      role: 'host',
      playerId: 'pid-gm-1',
      wireToken: 'wire',
      socketFactory: () => socket,
    });
    socket.open();
    return { socket, transport };
  }

  async function mountHost() {
    const base = createCampaign('Co-op Reseat', 'mercenary');
    const rootForce = makeForce(base.rootForceId, ['u-host-1']);
    const guestForce = makeForce('force-guest', ['u-guest-1']);
    mockGetCampaign.mockReturnValue({
      ...base,
      id: CAMPAIGN,
      forces: new Map([
        [rootForce.id, rootForce],
        [guestForce.id, guestForce],
      ]),
      coopSession: createHostCoopSession('ABC234', MATCH),
    });
    const view = await act(async () => render(<CoopMissionLaunchPage />));
    await screen.findByTestId('coop-launch-mission');
    return { view, rootForce };
  }

  async function settle() {
    await act(async () => {
      for (let tick = 0; tick < 10; tick += 1) await Promise.resolve();
    });
  }

  beforeEach(() => {
    mockCampaignStoreApi = { ...mockCampaignStoreApi };
    sockets.length = 0;
    mockGetCampaign.mockReset();
    _resetCoopRuntimeSessions();
    window.sessionStorage.clear();
    rememberHostedCoopMatch(MATCH, 'pid-gm-1');
    // The seat's playerId comes from this stored token, never the page's
    // 'host'/'guest' labels.
    storeCoopCampaignToken({
      matchId: MATCH,
      playerId: 'pid-gm-1',
      wireToken: 'wire',
      displayName: 'GM',
    });
    (globalThis as { WebSocket?: unknown }).WebSocket =
      function FakeWebSocket() {
        return launchSocket();
      };
  });

  afterEach(() => {
    _resetCampaignSyncTransportsForTest();
    window.sessionStorage.clear();
    (globalThis as { WebSocket?: unknown }).WebSocket = originalWebSocket;
  });

  it('reviews saved rules for the campaign and seat that will launch', async () => {
    const fetchRules = jest.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: false,
      status: 409,
      json: async () => ({ error: 'Refresh battle rules for this campaign.' }),
    } as Response);
    try {
      await mountHost();
      expect(
        await screen.findByText('Refresh battle rules for this campaign.'),
      ).toBeInTheDocument();
      expect(fetchRules).toHaveBeenCalledWith(
        `/api/campaigns/${CAMPAIGN}/battle-rules?sessionId=${MATCH}`,
        expect.objectContaining({
          method: 'POST',
          headers: expect.objectContaining({ Authorization: 'Bearer wire' }),
          body: JSON.stringify({ kind: 'ReviewHouseRules' }),
        }),
      );
    } finally {
      fetchRules.mockRestore();
    }
  });

  it('binds both launch creators to the campaign, not the match', async () => {
    await mountHost();
    expect(CAMPAIGN).not.toBe(MATCH);
    expect(sockets).toHaveLength(1);
    expect(getActiveCampaignSyncTransport(MATCH)?.campaignId).toBe(CAMPAIGN);
  });

  it('hears the first participation frame on a replacement B with no rerender', async () => {
    await mountHost();
    expect(screen.getByTestId('coop-launch-mission')).toBeDisabled();

    const replacement = connectReplacement();
    await act(async () => replacement.socket.inject(guestPick()));
    await waitFor(() =>
      expect(screen.getByTestId('coop-launch-mission')).not.toBeDisabled(),
    );
  });

  it('tells a replacement B the current choice exactly once', async () => {
    const { rootForce } = await mountHost();
    sockets[0].open();
    const replacement = connectReplacement();
    await settle();

    expect(participations(replacement.socket)).toEqual([
      expect.objectContaining({
        playerId: 'pid-gm-1',
        participation: {
          missionId: 'mission-alpha',
          forceId: rootForce.id,
          choice: 'deploy',
        },
      }),
    ]);
  });

  it('publishes nothing from the replaced A, even while its socket is open', async () => {
    await mountHost();
    const replaced = sockets[0];
    replaced.open();
    connectReplacement();

    await act(async () => replaced.inject(guestPick()));
    await settle();
    expect(replaced.readyState).toBe(1);
    expect(screen.getByTestId('coop-launch-mission')).toBeDisabled();
  });

  it('sends nothing to, and never closes, a transport bound to another campaign', async () => {
    const foreign = connectReplacement('campaign-other');
    await mountHost();
    await settle();

    expect(participations(foreign.socket)).toEqual([]);
    expect(foreign.socket.readyState).toBe(1);
    expect(getActiveCampaignSyncTransport(MATCH)).toBe(foreign.transport);
  });

  function ownPick(forceId: string, choice: 'deploy' | 'command-hq') {
    return {
      ...guestPick(choice),
      playerId: 'pid-gm-1',
      role: 'host',
      participation: { missionId: 'mission-alpha', forceId, choice },
    };
  }

  function refusal(reason: string, code = 'INVALID_INTENT') {
    return { kind: 'Error', matchId: MATCH, ts: TS, code, reason };
  }

  it('reverts a refused change to the confirmed pick and says it was not saved', async () => {
    const { rootForce } = await mountHost();
    const socket = sockets[0];
    socket.open();
    await act(async () => socket.inject(ownPick(rootForce.id, 'deploy')));
    await act(async () => socket.inject(guestPick('command-hq')));
    await waitFor(() =>
      expect(screen.getByTestId('coop-launch-mission')).not.toBeDisabled(),
    );

    await act(async () =>
      screen.getByTestId('participation-command-hq').click(),
    );
    await act(async () => socket.inject(refusal('foreign-force')));

    const alert = await screen.findByTestId('coop-participation-refusal');
    expect(alert).toHaveTextContent(/refused/i);
    expect(alert).toHaveTextContent(/Deploy, still stands/);
    expect(alert).toHaveTextContent(/was not saved/);
    expect(screen.getByTestId('participation-deploy')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });

  /** The host page connected, both picks confirmed and Launch open. */
  async function confirmedDualDeploy() {
    const { rootForce } = await mountHost();
    const [socket] = sockets;
    socket.open();
    await act(async () => socket.inject(ownPick(rootForce.id, 'deploy')));
    await act(async () => socket.inject(guestPick('deploy')));
    const launch = screen.getByTestId('coop-launch-mission');
    await waitFor(() => expect(launch).toBeEnabled());
    return { rootForce, socket, launch };
  }

  it('launches only once the server has confirmed the host picked something else', async () => {
    const { rootForce, socket, launch } = await confirmedDualDeploy();

    fireEvent.click(screen.getByTestId('participation-command-hq'));
    expect(launch).toBeDisabled();
    await act(async () =>
      socket.inject({
        ...ownPick(rootForce.id, 'deploy'),
        participation: { missionId: 'mission-alpha', choice: 'command-hq' },
      }),
    );
    expect(launch).toBeEnabled();
  });

  it("does not take what stood before for the answer to the host's own pick", async () => {
    const { rootForce, socket, launch } = await confirmedDualDeploy();

    const hq = screen.getByTestId('participation-command-hq');
    fireEvent.click(hq);
    // Another player's pick sends every record again, this one's old one too.
    await act(async () => socket.inject(ownPick(rootForce.id, 'deploy')));
    expect(hq).toHaveAttribute('aria-pressed', 'true');
    expect(launch).toBeDisabled();

    await act(async () => socket.inject(refusal('lost-race')));
    expect(hq).toHaveAttribute('aria-pressed', 'false');
    expect(launch).toBeEnabled();
  });

  /** Launch is open: both play, and the host now sends the guest to Command HQ. */
  async function hostMovesGuestToCommandHq() {
    const { socket, launch } = await confirmedDualDeploy();

    fireEvent.change(screen.getByTestId('mission-force-pid-guest-1'), {
      target: { value: 'command-hq' },
    });
    expect(launch).toBeDisabled();
    return { socket, launch };
  }

  it('launches only once the server has answered a pick made for another player', async () => {
    const { socket, launch } = await hostMovesGuestToCommandHq();

    // What stood before says nothing about the pick on its way.
    await act(async () => socket.inject(guestPick('deploy')));
    expect(launch).toBeDisabled();
    await act(async () => socket.inject(guestPick('command-hq')));
    expect(launch).toBeEnabled();
  });

  it('opens launch again when the server refuses a pick made for another player', async () => {
    const { socket, launch } = await hostMovesGuestToCommandHq();

    await act(async () => socket.inject(refusal('lost-race')));
    expect(launch).toBeEnabled();
  });

  it('sends an unanswered pick for another player again after the connection drops', async () => {
    const { socket, launch } = await hostMovesGuestToCommandHq();

    await act(async () => socket.close());
    await waitFor(() => expect(sockets).toHaveLength(2), { timeout: 5_000 });
    const rejoined = sockets[1];
    await act(async () => rejoined.open());
    expect(participations(rejoined)).toEqual([
      expect.objectContaining({
        forPlayerId: 'pid-guest-1',
        participation: { missionId: 'mission-alpha', choice: 'command-hq' },
      }),
    ]);
    expect(launch).toBeDisabled();
    await act(async () => rejoined.inject(guestPick('command-hq')));
    expect(launch).toBeEnabled();
  });

  it('sends an unanswered pick again after the connection drops, so launch comes back', async () => {
    const { rootForce, socket, launch } = await confirmedDualDeploy();

    fireEvent.change(screen.getByLabelText('Terrain'), {
      target: { value: 'heavy_woods' },
    });
    fireEvent.click(screen.getByTestId('participation-command-hq'));
    await act(async () => socket.close());
    await waitFor(() => expect(sockets).toHaveLength(2), { timeout: 5_000 });
    const rejoined = sockets[1];
    await act(async () => rejoined.open());

    // Behind the join: the server refuses a pick from a socket without one.
    expect(
      rejoined.sent.map((raw) => (JSON.parse(raw) as { kind: string }).kind),
    ).toEqual(['CampaignJoin', 'CampaignParticipation']);
    const participation = { missionId: 'mission-alpha', choice: 'command-hq' };
    // With the ground: a host's pick without it takes the ground back.
    expect(participations(rejoined)).toEqual([
      expect.objectContaining({ participation, ground: 'Heavy Woods' }),
    ]);
    expect(launch).toBeDisabled();
    await act(async () =>
      rejoined.inject({ ...ownPick(rootForce.id, 'deploy'), participation }),
    );
    expect(launch).toBeEnabled();
  });

  it('says the chosen ground again after a drop, for a server that restarted', async () => {
    const { rootForce } = await mountHost();
    const [socket] = sockets;
    socket.open();
    fireEvent.change(screen.getByLabelText('Terrain'), {
      target: { value: 'heavy_woods' },
    });
    fireEvent.change(screen.getByLabelText('Hidden Information'), {
      target: { value: 'identified' },
    });
    await act(async () => socket.inject(ownPick(rootForce.id, 'deploy')));
    await act(async () => socket.close());
    await waitFor(() => expect(sockets).toHaveLength(2), { timeout: 5_000 });
    await act(async () => sockets[1].open());
    // As a default, so a pick the server still holds stays.
    expect(participations(sockets[1])).toEqual([
      expect.objectContaining({
        asDefault: true,
        ground: 'Heavy Woods',
        hidden: 'identified',
      }),
    ]);
  });

  it('names the battle the host sets up, though nothing is chosen for it', async () => {
    mockGetCampaign.mockReturnValue({
      ...makeTravelCampaign({}, false),
      id: CAMPAIGN,
      coopSession: createHostCoopSession('ABC234', MATCH),
    });
    await act(async () => render(<CoopMissionLaunchPage />));
    await act(async () => sockets[0].open());
    await settle();
    expect(participations(sockets[0]).at(-1)).toMatchObject({
      battleId: 'scn-1',
    });
  });

  it('sends nothing again after a drop when the server has answered', async () => {
    const { rootForce } = await mountHost();
    const [socket] = sockets;
    socket.open();
    await act(async () => socket.inject(ownPick(rootForce.id, 'deploy')));
    await act(async () => socket.close());
    await waitFor(() => expect(sockets).toHaveLength(2), { timeout: 5_000 });
    await act(async () => sockets[1].open());
    expect(participations(sockets[1])).toEqual([]);
  });

  it('keeps launch unavailable when the first pick is refused', async () => {
    await mountHost();
    const socket = sockets[0];
    socket.open();
    await act(async () => socket.inject(guestPick('deploy')));
    await waitFor(() =>
      expect(screen.getByTestId('coop-launch-mission')).not.toBeDisabled(),
    );

    await act(async () => socket.inject(refusal('foreign-force')));

    const alert = await screen.findByTestId('coop-participation-refusal');
    expect(alert).toHaveTextContent(/another player/i);
    expect(alert).toHaveTextContent(/not confirmed/i);
    expect(screen.getByTestId('coop-launch-mission')).toBeDisabled();
    // No confirmed pick is known, so the local pick is not rewritten.
    expect(screen.getByTestId('participation-deploy')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });

  it('sends each force pick, and the game master picks for another player', async () => {
    const { rootForce } = await mountHost();
    const socket = sockets[0];
    socket.open();
    await act(async () => socket.inject(ownPick(rootForce.id, 'deploy')));
    await act(async () => socket.inject(guestPick('command-hq')));

    fireEvent.change(await screen.findByTestId('mission-force-pid-guest-1'), {
      target: { value: 'force-guest' },
    });
    fireEvent.change(screen.getByTestId('mission-force-own'), {
      target: { value: 'force-guest' },
    });

    const frames = participations(socket);
    expect(frames[0]).toMatchObject({
      asDefault: true,
      participation: { choice: 'deploy', forceId: rootForce.id },
    });
    expect(frames.slice(1)).toEqual([
      expect.objectContaining({
        forPlayerId: 'pid-guest-1',
        participation: {
          missionId: 'mission-alpha',
          choice: 'deploy',
          forceId: 'force-guest',
        },
      }),
      expect.objectContaining({
        participation: {
          missionId: 'mission-alpha',
          choice: 'deploy',
          forceId: 'force-guest',
        },
      }),
    ]);
    expect(frames[2]).not.toHaveProperty('asDefault');
  });

  it('shows the pick the game master made for this player', async () => {
    const { rootForce } = await mountHost();
    const socket = sockets[0];
    socket.open();
    await act(async () => socket.inject(ownPick(rootForce.id, 'deploy')));
    await act(async () => socket.inject(ownPick('force-guest', 'deploy')));
    expect(screen.getByTestId('mission-force-own')).toHaveValue('force-guest');
  });

  it('names each player and updates battle permissions when the host changes picks', async () => {
    const others = ['Ann', 'Bo'].map((name, index) => ({
      participantId: `pid-guest-${index + 2}`,
      isGameMaster: false,
      displayName: name,
      connected: true,
    }));
    const member = { isGameMaster: false, displayName: 'Me', connected: true };
    const fetchMock = jest.spyOn(global, 'fetch').mockImplementation(
      async (url) =>
        ({
          ok: String(url).endsWith(`/matches/${MATCH}/participants`),
          status: 200,
          json: async () => ({
            campaignId: CAMPAIGN,
            participants: [
              {
                ...member,
                participantId: 'pid-gm-1',
                isGameMaster: true,
                displayName: 'Hana',
              },
              { ...member, participantId: 'pid-guest-1' },
              ...others,
            ],
          }),
        }) as Response,
    );
    storeCoopCampaignToken({
      matchId: MATCH,
      playerId: 'pid-guest-1',
      wireToken: 'wire',
      displayName: 'Me',
    });
    mockGetCampaign.mockReturnValue({
      ...makeTravelCampaign({}, false),
      coopSession: createGuestCoopSession(MATCH, 'ABC234'),
    });
    try {
      await act(async () => {
        render(<CoopMissionLaunchPage />);
      });
      act(() =>
        publishCoopParticipation({
          matchId: MATCH,
          playerId: 'pid-guest-3',
          role: 'guest',
          missionId: 'mission-alpha',
          choice: 'deploy',
          forceId: 'force-guest',
        }),
      );
      const forces = await screen.findByTestId('mission-forces');
      await waitFor(() =>
        expect(forces).toHaveTextContent('Bo: Force force-guest'),
      );
      expect(forces).toHaveTextContent('Ann: Not Picked Yet');
      expect(forces).not.toHaveTextContent(/The Other Player|Me:/);
      expect(forces).toHaveTextContent('Hana (Host): Not Picked Yet');
      expect(forces).not.toHaveTextContent(/game master|can rewind/i);

      const socket = sockets[0];
      socket.open();
      await act(async () => socket.inject(ownPick('force-host', 'deploy')));
      expect(forces).toHaveTextContent(
        'Hana (Host): Deploying with Force force-host',
      );
      expect(forces).toHaveTextContent(
        /the host chooses visibility before launch/i,
      );
      const goal = screen.getByText('Destroy All');
      expect(goal).toBeVisible();
      expect(
        goal.compareDocumentPosition(screen.getByTestId('coop-join-mission')),
      ).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
      expect(screen.getByTestId('coop-launch-battle')).not.toHaveTextContent(
        'Goal',
      );
      expect(screen.getByTestId('coop-launch-battle')).toHaveTextContent(
        'If Refused',
      );
      expect(forces).toHaveTextContent(
        'The host cannot rewind while deployed, even in open play.',
      );
      expect(forces).not.toHaveTextContent(
        /game master|custom objective|host can rewind/i,
      );
      expect(
        screen.getByText('With hidden information,').closest('p'),
      ).toHaveTextContent(/the app referees.*only the rules reveal units/i);
      expect(forces).toHaveTextContent(/the rules decide the result/i);

      await act(async () =>
        socket.inject({
          ...ownPick('force-host', 'deploy'),
          participation: { missionId: 'mission-alpha', choice: 'command-hq' },
        }),
      );
      expect(forces).toHaveTextContent('Hana (Host): Command HQ');
      expect(forces).toHaveTextContent(
        /the host chooses visibility before launch/i,
      );
      expect(goal).toBeVisible();
      expect(forces).toHaveTextContent(
        /the host is the game master.*can rewind/i,
      );
      expect(forces).toHaveTextContent(
        /with hidden information.*host can reveal units/i,
      );
      expect(forces).toHaveTextContent(/the rules decide the result/i);
      expect(forces).not.toHaveTextContent(/app referees|cannot rewind/i);
      expect(screen.queryByTestId('mission-force-pid-gm-1')).toBeNull();
      expect(screen.queryByTestId('coop-mission-hidden')).toBeNull();
    } finally {
      fetchMock.mockRestore();
    }
  });

  it('says the ground the host chooses, and keeps it over a reload', async () => {
    const grounds = (socket: ILaunchSocket) =>
      participations(socket).map((frame) => [
        (frame as { ground?: string }).ground,
        (frame as { asDefault?: boolean }).asDefault,
      ]);
    const { view } = await mountHost();
    sockets[0].open();
    await settle();
    expect(grounds(sockets[0])).toEqual([[undefined, true]]);
    fireEvent.change(screen.getByLabelText('Terrain'), {
      target: { value: 'heavy_woods' },
    });
    expect(grounds(sockets[0])).toEqual([
      [undefined, true],
      ['Heavy Woods', true],
    ]);

    view.unmount();
    _resetCampaignSyncTransportsForTest();
    const reloaded = await mountHost();
    expect(screen.getByLabelText('Terrain')).toHaveValue('heavy_woods');
    const socket = sockets[sockets.length - 1];
    expect(socket).not.toBe(sockets[0]);
    socket.open();
    await settle();
    expect(grounds(socket).at(-1)).toEqual(['Heavy Woods', true]);

    fireEvent.change(screen.getByLabelText('Terrain'), {
      target: { value: '' },
    });
    expect(grounds(socket).at(-1)).toEqual([undefined, true]);
    reloaded.view.unmount();
    await mountHost();
    expect(screen.getByLabelText('Terrain')).toHaveValue('');
  });

  it('shows a guest the ground the host chose', async () => {
    storeGuestToken();
    mockGetCampaign.mockReturnValue({
      ...makeSoloLaunchCampaign('Guest ground'),
      coopSession: createGuestCoopSession(MATCH, 'ABC234'),
    });
    await act(async () => render(<CoopMissionLaunchPage />));
    const facts = () => screen.getByTestId('coop-guest-ground');
    expect(facts()).toHaveTextContent('Clear, Unless the Host Changes It');
    sockets[0].open();
    const hostPick = {
      kind: 'CampaignParticipation',
      matchId: MATCH,
      ts: TS,
      playerId: 'pid-gm-1',
      role: 'host',
      participation: { missionId: 'mission-alpha', choice: 'command-hq' },
    };
    await act(async () =>
      sockets[0].inject({ ...hostPick, ground: 'MegaMek Board Twin Lakes' }),
    );
    expect(facts()).toHaveTextContent('MegaMek Board Twin Lakes');
    // A newer app can send words this one does not know; the rest still counts.
    await act(async () =>
      sockets[0].inject({
        ...hostPick,
        ground: 'Glass Plain',
        climate: 'glass',
        hidden: 'contact',
      }),
    );
    expect(facts()).toHaveTextContent('Glass Plain');
    expect(screen.getByTestId('coop-guest-hidden')).toBeInTheDocument();
    expect(screen.getByTestId('mission-forces')).toHaveTextContent(
      'Host: Command HQ',
    );
    expect(facts()).not.toHaveTextContent('Unless');
    await act(async () => sockets[0].inject(hostPick));
    expect(facts()).toHaveTextContent('Clear, Unless the Host Changes It');

    // The host can choose while the guest is away, so the guest asks again.
    await act(async () => sockets[0].close());
    await waitFor(() => expect(sockets).toHaveLength(2), { timeout: 5_000 });
    await act(async () => sockets[1].open());
    expect(participations(sockets[1])).toEqual([
      expect.objectContaining({ asDefault: true }),
    ]);
  });

  it('tells a guest that forces arrive later, and reads the results once', async () => {
    storeGuestToken();
    const guestCampaign = {
      ...makeTravelCampaign(),
      coopSession: createGuestCoopSession(MATCH, 'ABC234'),
    };
    mockGetCampaign.mockReturnValue(guestCampaign);
    const view = await act(async () => render(<CoopMissionLaunchPage />));
    const arrival = () => screen.getByTestId('coop-guest-arrival');
    expect(arrival()).toHaveTextContent('All Forces Start on the Map');
    sockets[0].open();
    await settle();
    fireEvent.click(screen.getByTestId('participation-deploy'));
    fireEvent.change(screen.getByLabelText('Your Force'), {
      target: { value: 'force-guest' },
    });
    const hostPick = (rolled: number) => ({
      kind: 'CampaignParticipation',
      matchId: MATCH,
      ts: TS,
      playerId: 'pid-gm-1',
      role: 'host',
      participation: {
        missionId: 'mission-alpha',
        choice: 'deploy',
        forceId: 'force-host',
      },
      later: {
        battleId: 'scn-1',
        rolled,
        sooner: 0,
        // The host knows who commands; this page would work out another number.
        chances: {
          'force-guest': { onTime: 40, late: 29, caught: 8, turnedBack: 23 },
        },
      },
    });
    mockLoadPersistedCampaign.mockClear();
    await act(async () => sockets[0].inject(hostPick(0)));
    expect(arrival()).toHaveTextContent('Other Forces Arrive Later');
    expect(screen.getByTestId('coop-reinforcements')).toHaveTextContent(
      /40% On Time, 29% Late, 8% Caught, 23% Turned Back.*You may have to sit this battle out: 31% that your only force/,
    );
    expect(mockLoadPersistedCampaign).not.toHaveBeenCalled();

    mockLoadPersistedCampaign.mockImplementation(async () => {
      mockGetCampaign.mockReturnValue({
        ...guestCampaign,
        missions: makeTravelCampaign(TURNED_BACK).missions,
      });
      return true;
    });
    await act(async () => sockets[0].inject(hostPick(1)));
    expect(mockLoadPersistedCampaign).toHaveBeenCalledTimes(1);
    view.rerender(<CoopMissionLaunchPage />);
    expect(screen.getByTestId('coop-join-mission')).toHaveAccessibleDescription(
      /join returns you to the campaign/i,
    );
    expect(screen.getByTestId('coop-reinforcements')).toHaveTextContent(
      /turned back/i,
    );
  });

  it('shows a guest the host in Command HQ when the chosen force was turned back', async () => {
    storeGuestToken();
    mockGetCampaign.mockReturnValue({
      ...makeTravelCampaign(TURNED_BACK),
      coopSession: createGuestCoopSession(MATCH, 'ABC234'),
    });
    await act(async () => render(<CoopMissionLaunchPage />));
    sockets[0].open();
    await act(async () => sockets[0].inject(ownPick('force-guest', 'deploy')));
    const forces = screen.getByTestId('mission-forces');
    expect(forces).toHaveTextContent('Host: Command HQ');
    expect(forces).toHaveTextContent(/the host is the game master/i);
    expect(forces).not.toHaveTextContent(/the app referees/i);
  });

  it('shows a guest results but no chances before the host has said any', async () => {
    mockLoadPersistedCampaign.mockReset().mockResolvedValue(true);
    mockGetCampaign.mockReturnValue({
      ...makeTravelCampaign({
        reinforcements: {
          'force-other': { result: 'late', delay: 2, unitIds: ['u-other-1'] },
        },
      }),
      coopSession: createGuestCoopSession(MATCH, 'ABC234'),
    });
    await act(async () => render(<CoopMissionLaunchPage />));
    fireEvent.click(screen.getByTestId('participation-deploy'));
    fireEvent.change(screen.getByLabelText('Your Force'), {
      target: { value: 'force-guest' },
    });
    const panel = screen.getByTestId('coop-reinforcements');
    expect(panel).toHaveTextContent('LateIt arrives later.');
    expect(panel).not.toHaveTextContent('%');
  });

  it('opens the battle for a guest who waits here when the host launches', async () => {
    let battles: readonly object[] = [];
    const battle = {
      matchId: 'battle-1',
      missionId: 'mission-alpha',
      encounterId: 'enc-1',
      state: 'fighting',
    };
    const fetchMock = jest.spyOn(global, 'fetch').mockImplementation(
      async (url) =>
        ({
          ok: String(url).endsWith(`/matches/${MATCH}/battles`),
          status: 200,
          json: async () => ({ battles }),
        }) as Response,
    );
    storeGuestToken();
    mockGetCampaign.mockReturnValue({
      ...makeSoloLaunchCampaign('Guest waits'),
      coopSession: createGuestCoopSession(MATCH, 'ABC234'),
    });
    const launched = async (missionId: string) => {
      battles = [{ ...battle, missionId }];
      await act(async () =>
        sockets[0].inject({
          kind: 'CampaignEvent',
          matchId: MATCH,
          ts: TS,
          event: {
            type: 'CampaignMissionLaunched',
            sequence: 7,
            campaignId: CAMPAIGN,
            ts: TS,
            authorPlayerId: 'pid-gm-1',
            scope: 'campaign',
            payload: { missionId },
          },
        }),
      );
      await settle();
    };
    try {
      await act(async () => render(<CoopMissionLaunchPage />));
      sockets[0].open();
      await settle();
      expect(screen.getByText('The host starts this mission.')).toBeVisible();
      await act(async () => sockets[0].inject(ownPick('force-host', 'deploy')));
      const forces = screen.getByTestId('mission-forces');
      expect(forces).toHaveTextContent(/the app referees/i);

      await launched('another-mission');
      expect(screen.queryByText('Battle in Progress')).toBeNull();
      expect(screen.getByTestId('coop-join-mission')).toBeVisible();

      await launched('mission-alpha');
      expect(screen.getByRole('link', { name: 'Open Battle' })).toHaveAttribute(
        'href',
        '/gameplay/encounters/enc-1?campaignId=campaign-coop-1&missionId=mission-alpha',
      );
      expect(screen.queryByTestId('coop-join-mission')).toBeNull();
      expect(screen.queryByText('The host starts this mission.')).toBeNull();
      expect(forces).not.toHaveTextContent(/the app referees/i);
    } finally {
      fetchMock.mockRestore();
    }
  });

  describe('while several battles of the contract run', () => {
    const running = (number: number) => ({
      matchId: `battle-${number}`,
      missionId: 'mission-alpha',
      scenarioId: `scn-${number}`,
      encounterId: `enc-${number}`,
      state: 'fighting',
    });
    const contract = makeTravelCampaign().missions.get('mission-alpha')!;
    const [first] = contract.battles!;
    const missions = new Map([
      [
        contract.id,
        {
          ...contract,
          scenarioIds: ['enc-2', 'enc-1'],
          battles: [
            { ...first, encounterId: 'enc-1' },
            {
              ...first,
              id: 'scn-2',
              scenarioType: 'probe',
              dueOn: '3025-06-26',
              encounterId: 'enc-2',
            },
          ],
        },
      ],
    ]);
    let battles: readonly object[];
    let fetchMock: jest.SpyInstance;

    beforeEach(() => {
      battles = [running(2)];
      fetchMock = jest.spyOn(global, 'fetch').mockImplementation(
        async (url) =>
          ({
            ok: true,
            status: 200,
            json: async () =>
              String(url).endsWith(`/matches/${MATCH}/battles`)
                ? { battles }
                : {
                    encounter: {
                      id: String(url).split('/').at(-1),
                      gameSessionId: `coop-${'a'.repeat(64)}`,
                    },
                  },
          }) as Response,
      );
      storeGuestToken();
      mockGetCampaign.mockReturnValue({
        ...makeTravelCampaign(),
        missions,
        coopSession: createGuestCoopSession(MATCH, 'ABC234'),
      });
    });
    afterEach(() => {
      mockBattleKey = undefined;
      fetchMock.mockRestore();
    });

    const mount = async () => {
      await act(async () => render(<CoopMissionLaunchPage />));
      sockets[0].open();
      await settle();
    };
    const hostLaunches = async () => {
      await act(async () =>
        sockets[0].inject({
          kind: 'CampaignEvent',
          matchId: MATCH,
          ts: TS,
          event: {
            type: 'CampaignMissionLaunched',
            sequence: 7,
            campaignId: CAMPAIGN,
            ts: TS,
            authorPlayerId: 'pid-gm-1',
            scope: 'campaign',
            payload: { missionId: 'mission-alpha' },
          },
        }),
      );
      await settle();
    };
    const openBattle = () =>
      screen.queryByRole('link', { name: 'Open Battle' });

    it('shows a guest only the battle they picked', async () => {
      mockBattleKey = 'scn-1';
      await mount();
      expect(openBattle()).toBeNull();
      expect(screen.getByTestId('coop-join-mission')).toBeVisible();

      battles = [running(2), running(1)];
      await hostLaunches();
      expect(openBattle()).toHaveAttribute(
        'href',
        expect.stringContaining('/gameplay/encounters/enc-1?'),
      );
      expect(screen.getByText('Battle in Progress')).toBeVisible();
      expect(screen.queryByTestId('coop-join-mission')).toBeNull();
    });

    it('names another battle to a guest who picked none, and still lets them join', async () => {
      await mount();
      expect(
        screen.getByText('Probe · Force force-host: Battle in Progress'),
      ).toBeVisible();
      expect(openBattle()).toHaveAttribute(
        'href',
        expect.stringContaining('/gameplay/encounters/enc-2?'),
      );
      expect(screen.getByTestId('coop-join-mission')).toBeVisible();
    });

    it('takes an extra battle, which no id ties to the page, for the one shown', async () => {
      battles = [{ ...running(1), scenarioId: 'placeholder' }];
      mockGetCampaign.mockReturnValue({
        ...makeTravelCampaign(),
        missions: new Map([[contract.id, { ...contract, battles: [] }]]),
        coopSession: createGuestCoopSession(MATCH, 'ABC234'),
      });
      await mount();
      expect(screen.getByText('Battle in Progress')).toBeVisible();
      expect(screen.queryByTestId('coop-join-mission')).toBeNull();
    });

    it.each([
      ['scn-1', 'enc-1'],
      ['scn-2', 'enc-2'],
    ])('joins the battle of this page (%s)', async (key, encounterId) => {
      mockBattleKey = key;
      battles = [];
      await mount();
      await act(async () => sockets[0].inject(ownPick('force-host', 'deploy')));
      await act(async () => screen.getByTestId('participation-deploy').click());
      await act(async () => screen.getByTestId('coop-join-mission').click());
      await settle();
      expect(mockRouterPush).toHaveBeenLastCalledWith(
        `/gameplay/encounters/${encounterId}?campaignId=campaign-coop-1&missionId=mission-alpha`,
      );
    });
  });

  it('forgets a removed player, so nobody waits for them', async () => {
    await mountHost();
    const socket = sockets[0];
    socket.open();
    await act(async () => socket.inject(guestPick('deploy')));
    expect(
      await screen.findByTestId('mission-force-pid-guest-1'),
    ).toBeInTheDocument();
    await act(async () =>
      socket.inject({
        kind: 'CampaignEvent',
        matchId: MATCH,
        ts: TS,
        event: {
          type: 'ParticipantRemoved',
          sequence: 3,
          campaignId: CAMPAIGN,
          ts: TS,
          authorPlayerId: 'pid-gm-1',
          scope: 'campaign',
          payload: { participantId: 'pid-guest-1' },
        },
      }),
    );
    expect(screen.queryByTestId('mission-force-pid-guest-1')).toBeNull();
  });

  it('ignores refusals that are not about participation or this match', async () => {
    await mountHost();
    const socket = sockets[0];
    socket.open();
    await act(async () => socket.inject(guestPick('deploy')));
    await act(async () =>
      socket.inject(refusal('campaign-application-receipt-required')),
    );
    await act(async () =>
      socket.inject({ ...refusal('foreign-force'), matchId: 'other-match' }),
    );
    await settle();

    expect(screen.queryByTestId('coop-participation-refusal')).toBeNull();
    expect(screen.getByTestId('coop-launch-mission')).not.toBeDisabled();
  });

  it('keeps the mission choices and refusal consequence beside the reviewed rules summary', async () => {
    const fetchRules = jest.spyOn(global, 'fetch').mockImplementation(
      async (url) =>
        ({
          ok: String(url).includes('/battle-rules?'),
          status: 200,
          json: async () => ({
            campaignId: CAMPAIGN,
            sessionId: MATCH,
            editHead: null,
            selection: {
              baseId: 'mekstation',
              baseVersion: 1,
              overrides: {},
              revision: 1,
            },
            status: 'active',
            offerId: '6f1c7a52-6a4e-4d43-9b7a-3c1f0e2d9a11',
            reviewed: true,
            awaitingCount: 0,
          }),
        }) as Response,
    );
    mockGetCampaign.mockReturnValue(makeTravelCampaign());
    try {
      await act(async () => render(<CoopMissionLaunchPage />));
      const rules = screen.getByTestId('shared-battle-rules');
      expect(rules.querySelector('summary')).toHaveTextContent(
        /Battle Rules.*Using defaults/,
      );
      expect(screen.getByText('Refresh Rules')).not.toBeVisible();
      expect(screen.getByTestId('participation-deploy')).toBeVisible();
      expect(screen.getByTestId('participation-command-hq')).toBeVisible();
      expect(screen.getByTestId('coop-launch-battle')).toHaveTextContent(
        /If Refused.*Counts as Lost/,
      );
      const launch = screen.getByTestId('coop-launch-mission');
      expect(launch).toBeVisible();
      const goal = screen.getByText('Destroy All');
      expect(goal).toBeVisible();
      expect(goal.compareDocumentPosition(launch)).toBe(
        Node.DOCUMENT_POSITION_FOLLOWING,
      );
      expect(launch).toHaveAccessibleDescription(/Goal.*Destroy All/);
      expect(screen.getByTestId('coop-launch-battle')).not.toHaveTextContent(
        'Goal',
      );
    } finally {
      fetchRules.mockRestore();
    }
  });

  it('reads the rules again when the server says a member reviewed them', async () => {
    const fetchRules = jest.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: false,
      status: 409,
      json: async () => ({ error: 'Not yet.' }),
    } as Response);
    const reads = () =>
      fetchRules.mock.calls.filter(([url]) =>
        String(url).includes('/battle-rules'),
      ).length;
    try {
      await mountHost();
      sockets[0].open();
      await settle();
      const before = reads();
      await act(async () =>
        sockets[0].inject({
          kind: 'CampaignRulesChanged',
          matchId: MATCH,
          ts: TS,
        }),
      );
      await settle();
      expect(reads()).toBe(before + 1);
    } finally {
      fetchRules.mockRestore();
    }
  });

  it("reads the campaign again when the host's forces change, and only then", async () => {
    mockLoadPersistedCampaign.mockReset().mockResolvedValue(true);
    storeGuestToken();
    const base = createCampaign('Co-op Guest', 'mercenary');
    const root = makeForce(base.rootForceId, ['u-host-1']);
    const guestCampaign = {
      ...base,
      id: CAMPAIGN,
      forces: new Map([[root.id, root]]),
      coopSession: createGuestCoopSession(MATCH, 'ABC234'),
    };
    mockGetCampaign.mockReturnValue(guestCampaign);
    const view = await act(async () => render(<CoopMissionLaunchPage />));
    const socket = sockets[0];
    socket.open();
    await settle();
    // Opening the page reads the campaign once.
    mockLoadPersistedCampaign.mockClear();
    const checkpoint = (
      sequence: number,
      forceUnits: Record<string, string[]>,
    ) => ({
      kind: 'CampaignEvent',
      matchId: MATCH,
      ts: TS,
      event: {
        type: 'CampaignSnapshotPublished',
        sequence,
        campaignId: CAMPAIGN,
        ts: TS,
        authorPlayerId: 'pid-gm-1',
        scope: 'campaign',
        payload: {
          state: { ...createEmptyCampaignState(CAMPAIGN), forceUnits },
        },
      },
    });

    await act(async () =>
      socket.inject(checkpoint(1, { [root.id]: ['u-host-1'] })),
    );
    expect(mockLoadPersistedCampaign).not.toHaveBeenCalled();

    const added = makeForce('force-new', ['u-guest-1']);
    mockLoadPersistedCampaign.mockImplementation(async () => {
      mockGetCampaign.mockReturnValue({
        ...guestCampaign,
        forces: new Map([
          [root.id, root],
          [added.id, added],
        ]),
      });
      return true;
    });
    await act(async () =>
      socket.inject(
        checkpoint(2, { [root.id]: ['u-host-1'], [added.id]: ['u-guest-1'] }),
      ),
    );
    expect(mockLoadPersistedCampaign).toHaveBeenCalledTimes(1);
    expect(mockLoadPersistedCampaign).toHaveBeenCalledWith(
      CAMPAIGN,
      expect.any(AbortSignal),
    );
    view.rerender(<CoopMissionLaunchPage />);
    fireEvent.click(screen.getByTestId('participation-deploy'));
    expect(
      screen.getAllByRole('option', { name: /Force force-new/ }).length,
    ).toBeGreaterThan(0);
  });

  it('detaches on unmount without closing the shared socket', async () => {
    const { view } = await mountHost();
    const socket = sockets[0];
    socket.open();
    const active = getActiveCampaignSyncTransport(MATCH);
    view.unmount();
    await settle();

    expect(socket.readyState).toBe(1);
    expect(getActiveCampaignSyncTransport(MATCH)).toBe(active);
  });
});
