/**
 * Single-player mission launch re-reads each selected unit's stored copy
 * at launch (task 1.2.2): the server revalidates it against the stored
 * campaign, a refusal stops before any launch request or write, and a
 * verified copy reaches materialization.
 */

import type { IMissionReadinessProjection } from '@/lib/campaign/readiness/missionReadinessProjection';
import type { AssignedDesignResult } from '@/types/campaign/AssignedDesign';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IRosterUnitProjection } from '@/types/campaign/RosterUnitProjection';
import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';

import { materializeCampaignMissionEncounter } from '@/lib/campaign/encounter/materializeCampaignMissionEncounter';
import { assignedDesignVerdictFor } from '@/lib/campaign/readiness/assignedDesignVerdict';
import {
  type CampaignPageStore,
  launchMissionFromPage,
} from '@/pages-modules/gameplay/campaigns/missionLaunchPage.launch';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import { createCampaign, type ICampaign } from '@/types/campaign/Campaign';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { MissionStatus } from '@/types/campaign/enums/MissionStatus';
import { createContract } from '@/types/campaign/Mission';

import atlas from '../../../../../public/data/units/battlemechs/2-star-league/standard/Atlas AS7-D.json';

const fetchAssignedDesign = jest.fn<
  Promise<AssignedDesignResult>,
  [string, unknown]
>();

jest.mock('@/lib/campaign/fetchAssignedDesign', () => ({
  fetchAssignedDesign: (campaignId: string, unit: unknown) =>
    fetchAssignedDesign(campaignId, unit),
}));

jest.mock(
  '@/lib/campaign/encounter/materializeCampaignMissionEncounter',
  () => ({
    ...jest.requireActual<
      typeof import('@/lib/campaign/encounter/materializeCampaignMissionEncounter')
    >('@/lib/campaign/encounter/materializeCampaignMissionEncounter'),
    materializeCampaignMissionEncounter: jest.fn(),
  }),
);

jest.mock('@/lib/campaign/readiness/canonicalCatalogAdmission', () => {
  const actual = jest.requireActual<
    typeof import('@/lib/campaign/readiness/canonicalCatalogAdmission')
  >('@/lib/campaign/readiness/canonicalCatalogAdmission');
  return {
    ...actual,
    fetchCanonicalCatalogSnapshot: jest.fn(async () =>
      actual.readyCanonicalCatalog(['atlas-as7-d'], ['custom-live']),
    ),
  };
});

const materializeMock =
  materializeCampaignMissionEncounter as jest.MockedFunction<
    typeof materializeCampaignMissionEncounter
  >;

const deleted: IRosterUnitProjection = {
  unitId: 'u-pinned',
  unitName: 'Pinned Atlas',
  chassisVariant: 'AS7-D',
  pilotId: 'pilot-1',
  unitRef: 'custom-deleted-atlas',
  unitSource: 'custom',
  sourceVersion: 2,
  readiness: 'Ready',
};

function projection(unit: IRosterUnitProjection): IMissionReadinessProjection {
  const entry = {
    unit,
    status: 'eligible' as const,
    selected: true,
    parsedSource: { kind: 'valid' as const, source: 'custom' as const },
    repairTicketCount: 0,
    blockingRepairTicketCount: 0,
    reasons: [],
  };
  return {
    campaignId: 'campaign-1',
    missionId: 'mission-1',
    missionName: 'Border Raid',
    selectedRosterUnitIds: [unit.unitId],
    eligibleUnitIds: [unit.unitId],
    riskyUnitIds: [],
    blockedUnitIds: [],
    units: [entry],
    selectedUnits: [entry],
    unresolvedBlockers: [],
    warnings: [],
    canLaunch: true,
  };
}

function fakeStore(campaign: ICampaign): CampaignPageStore {
  return {
    getState: () => ({
      campaign,
      updateCampaign: jest.fn(),
      getMissionsStore: () => ({
        getState: () => ({ addMission: jest.fn() }),
      }),
      saveCampaign: jest.fn(async () => ({ committed: true })),
    }),
  } as unknown as CampaignPageStore;
}

async function launch() {
  const mission = createContract({
    id: 'mission-1',
    name: 'Border Raid',
    employerId: 'davion',
    targetId: 'liao',
    status: MissionStatus.ACTIVE,
  });
  const campaign = {
    ...createCampaign('Gray Dawn', 'mercenary'),
    id: 'campaign-1',
    missions: new Map([[mission.id, mission]]),
  };
  const setLaunchError = jest.fn();
  const router = { push: jest.fn(async () => true) };
  await launchMissionFromPage({
    campaign,
    campaignKey: campaign.id,
    missionKey: mission.id,
    matchId: null,
    localChoice: 'deploy',
    readinessProjection: projection(deleted),
    router,
    store: fakeStore(campaign),
    setLaunchError,
    setIsLaunching: jest.fn(),
    left: new AbortController().signal,
  });
  return { setLaunchError, router };
}

describe('single-player launch with assigned designs', () => {
  const originalFetch = globalThis.fetch;
  let urls: string[];

  beforeEach(() => {
    urls = [];
    fetchAssignedDesign.mockReset();
    materializeMock.mockReset();
    materializeMock.mockResolvedValue({
      encounterId: 'enc-1',
      reused: false,
      missionScenarioIds: [],
    });
    useCampaignRosterStore.setState({
      units: [deleted],
      pilots: [
        {
          pilotId: 'pilot-1',
          status: CampaignPilotStatus.Active,
        } as ICampaignRosterEntry,
      ],
    });
    useCampaignPersistenceStore.getState().reset();
    useCampaignPersistenceStore.setState({
      saveCampaign: jest.fn(async () => ({
        status: 'saved' as const,
        record: {} as SerializedCampaign,
      })),
    });
    globalThis.fetch = jest.fn(async (input: RequestInfo | URL) => {
      urls.push(String(input));
      return {
        ok: true,
        status: 200,
        json: async () => ({ kind: 'no-authoritative-stream' }),
      } as Response;
    }) as typeof fetch;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    useCampaignRosterStore.setState({ units: [], pilots: [] });
  });

  it('re-reads the copy at launch and hands the verified verdict to materialization', async () => {
    fetchAssignedDesign.mockResolvedValue({
      kind: 'bound',
      unitSource: 'custom',
      digest: 'a'.repeat(64),
      design: { ...atlas, id: deleted.unitRef },
    });

    const { router, setLaunchError } = await launch();

    expect(fetchAssignedDesign).toHaveBeenCalledWith('campaign-1', {
      unitId: 'u-pinned',
      unitRef: 'custom-deleted-atlas',
      unitSource: 'custom',
      sourceVersion: 2,
    });
    const input = materializeMock.mock.calls[0]?.[0];
    expect(
      assignedDesignVerdictFor(input?.assignedDesigns, 'campaign-1', deleted),
    ).toEqual({ kind: 'bound' });
    expect(setLaunchError).toHaveBeenLastCalledWith(null);
    expect(router.push).toHaveBeenCalled();
  });

  it('stops on a refused copy before the launch head or any write', async () => {
    fetchAssignedDesign.mockResolvedValue({
      kind: 'refused',
      message: 'roster unit u-pinned names a different design',
    });

    const { router, setLaunchError } = await launch();

    expect(materializeMock).not.toHaveBeenCalled();
    expect(urls).toEqual([]);
    expect(router.push).not.toHaveBeenCalled();
    expect(setLaunchError).toHaveBeenLastCalledWith(
      expect.stringContaining('names a different design'),
    );
  });
});
