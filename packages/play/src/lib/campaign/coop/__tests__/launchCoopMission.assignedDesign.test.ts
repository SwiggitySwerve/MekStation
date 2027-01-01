/**
 * Co-op launch preparation re-reads each deploying unit's stored copy
 * (task 1.2.2) before the launch head, launch authority or any write, and
 * hands the verified verdicts to the client launch gate.
 */

import type { ICoopForceContribution } from '@/lib/campaign/coop/composeCoopEncounter';
import type { AssignedDesignResult } from '@/types/campaign/AssignedDesign';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IRosterUnitProjection } from '@/types/campaign/RosterUnitProjection';
import type { IEncounter } from '@/types/encounter';

import { prepareCoopMissionLaunch } from '@/lib/campaign/coop/launchCoopMission';
import { readCampaignLaunchHead } from '@/lib/campaign/encounter/readCampaignLaunchHead';
import { admitCampaignLaunch } from '@/lib/campaign/readiness/canonicalCatalogAdmission';
import { createCampaign } from '@/types/campaign/Campaign';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { ForceRole, FormationLevel } from '@/types/campaign/enums';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';
import { MissionStatus } from '@/types/campaign/enums/MissionStatus';
import { createContract } from '@/types/campaign/Mission';
import { createInitialCombatState } from '@/types/campaign/UnitCombatState';

import atlas from '../../../../../../../public/data/units/battlemechs/2-star-league/standard/Atlas AS7-D.json';

const fetchAssignedDesign = jest.fn<
  Promise<AssignedDesignResult>,
  [string, unknown]
>();

jest.mock('@/lib/campaign/fetchAssignedDesign', () => ({
  fetchAssignedDesign: (campaignId: string, unit: unknown) =>
    fetchAssignedDesign(campaignId, unit),
}));

jest.mock('@/lib/campaign/encounter/readCampaignLaunchHead', () => ({
  readCampaignLaunchHead: jest.fn(async () => ({
    kind: 'no-authoritative-stream',
  })),
}));

jest.mock('@/lib/campaign/encounter/requestLaunchAuthority', () => ({
  resolveLaunchForces: jest.fn(async () => undefined),
}));

jest.mock('@/lib/campaign/coop/coopMissionLaunchAttempt', () => ({
  readRecordedCoopEncounter: jest.fn(async () => null),
}));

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

const headMock = readCampaignLaunchHead as jest.MockedFunction<
  typeof readCampaignLaunchHead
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

const pilot: ICampaignRosterEntry = {
  pilotId: 'pilot-1',
  pilotName: 'Ari',
  status: CampaignPilotStatus.Active,
  primaryRole: CampaignPersonnelRole.PILOT,
  rankIndex: 0,
  wounds: 0,
  recoveryTime: 0,
  xp: 0,
  campaignXpEarned: 0,
  campaignKills: 0,
  campaignMissions: 0,
  hireDate: new Date('3025-01-01'),
};

function contribution(): ICoopForceContribution {
  return {
    playerId: 'host',
    role: 'host',
    participation: 'deploy',
    force: {
      id: 'force-1',
      name: 'Command',
      subForceIds: [],
      unitIds: [deleted.unitId],
      forceType: ForceRole.STANDARD,
      formationLevel: FormationLevel.LANCE,
      createdAt: '2026-09-03T00:00:00.000Z',
      updatedAt: '2026-09-03T00:00:00.000Z',
    },
  };
}

async function prepare(
  unitCombatStates: ReturnType<typeof createCampaign>['unitCombatStates'] = {},
) {
  const mission = createContract({
    id: 'mission-1',
    name: 'Border Raid',
    employerId: 'davion',
    targetId: 'liao',
    status: MissionStatus.ACTIVE,
  });
  const launch = jest.fn();
  const operation = await prepareCoopMissionLaunch({
    campaign: {
      ...createCampaign('K15', 'mercenary'),
      id: 'campaign-1',
      unitCombatStates,
      missions: new Map([[mission.id, mission]]),
    },
    missionKey: mission.id,
    matchId: 'match-1',
    encounter: { id: 'enc-1' } as IEncounter,
    contributions: [contribution()],
    // The runtime selection carries no pinned version.
    selectedUnits: [
      {
        unitId: deleted.unitId,
        unitName: deleted.unitName,
        unitRef: deleted.unitRef,
        unitSource: deleted.unitSource,
      },
    ],
    roster: { units: [deleted], pilots: [pilot] },
    waitingResults: () => [],
    beforeLaunch: jest.fn(),
    launch,
  });
  return { operation, launch };
}

describe('prepareCoopMissionLaunch with assigned designs', () => {
  beforeEach(() => {
    fetchAssignedDesign.mockReset();
    headMock.mockClear();
  });

  it('admits a deploying unit whose library design was deleted through its verified copy', async () => {
    fetchAssignedDesign.mockResolvedValue({
      kind: 'bound',
      unitSource: 'custom',
      digest: 'a'.repeat(64),
      design: { ...atlas, id: deleted.unitRef },
    });

    const { operation, launch } = await prepare();
    await operation();

    expect(fetchAssignedDesign).toHaveBeenCalledWith('campaign-1', {
      unitId: 'u-pinned',
      unitRef: 'custom-deleted-atlas',
      unitSource: 'custom',
      sourceVersion: 2,
    });
    const admission = launch.mock.calls[0]?.[3];
    expect(
      admitCampaignLaunch({
        snapshot: admission.snapshot,
        expected: admission.expected,
        selectedUnits: admission.selectedUnits,
      }),
    ).toEqual({ admitted: true });
  });

  it('refuses a unit with a broken cockpit and says why', async () => {
    fetchAssignedDesign.mockResolvedValue({
      kind: 'bound',
      unitSource: 'custom',
      digest: 'a'.repeat(64),
      design: { ...atlas, id: deleted.unitRef },
    });
    const state = {
      ...createInitialCombatState({
        unitId: deleted.unitId,
        armorPerLocation: { center_torso: 30 },
        structurePerLocation: { center_torso: 20, head: 3 },
      }),
      destroyedComponents: [
        {
          location: 'head',
          slot: 2,
          componentType: 'cockpit',
          name: 'Cockpit',
          destroyedAt: 'match-1',
        },
      ],
    };

    await expect(prepare({ [deleted.unitId]: state })).rejects.toThrow(
      "The cockpit is broken. Repair it before this 'Mech goes out.",
    );
  });

  it('refuses a refused copy before the launch head is read', async () => {
    fetchAssignedDesign.mockResolvedValue({
      kind: 'refused',
      message: 'roster unit u-pinned names a different design',
    });

    await expect(prepare()).rejects.toThrow('names a different design');
    expect(headMock).not.toHaveBeenCalled();
  });
});
