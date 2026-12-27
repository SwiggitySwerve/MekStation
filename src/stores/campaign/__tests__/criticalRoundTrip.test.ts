/** A Critical pilot is still Critical after a reload. */

import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';

import { useCampaignRosterStore } from '../useCampaignRosterStore';

function makeCriticalPilot(): ICampaignRosterEntry {
  return {
    pilotId: 'pilot-critical-001',
    pilotName: 'Critically Wounded Pilot',
    status: CampaignPilotStatus.Critical,
    wounds: 5,
    recoveryTime: 35,
    xp: 100,
    campaignXpEarned: 100,
    campaignKills: 0,
    campaignMissions: 1,
    primaryRole: CampaignPersonnelRole.PILOT,
    rankIndex: 0,
    hireDate: new Date('3025-01-01'),
    injuries: [],
  };
}

// =============================================================================
// Test
// =============================================================================

describe('PR4 — Critical→Wounded round-trip regression', () => {
  beforeEach(() => {
    localStorage.clear();
    useCampaignRosterStore.setState({
      campaignId: null,
      units: [],
      pilots: [],
      missions: [],
      activeMissionId: null,
      missionCount: 0,
    });
  });

  it('preserves Critical status across persist → rehydrate (no Wounded collapse)', async () => {
    useCampaignRosterStore.setState({
      campaignId: 'campaign-pr4-regression',
      units: [],
      pilots: [makeCriticalPilot()],
      missions: [],
      activeMissionId: null,
      missionCount: 0,
    });

    const persisted = localStorage.getItem('campaign-roster-store');
    expect(persisted).not.toBeNull();
    const parsed = JSON.parse(persisted!) as {
      state: { pilots: ICampaignRosterEntry[] };
    };
    expect(parsed.state.pilots[0].status).toBe(CampaignPilotStatus.Critical);

    // setState writes storage, so put the snapshot back before rehydrating.
    const persistedSnapshot = persisted!;
    useCampaignRosterStore.setState({
      campaignId: null,
      units: [],
      pilots: [],
      missions: [],
      activeMissionId: null,
      missionCount: 0,
    });
    localStorage.setItem('campaign-roster-store', persistedSnapshot);
    await useCampaignRosterStore.persist.rehydrate();

    const reloaded = useCampaignRosterStore
      .getState()
      .pilots.find((p) => p.pilotId === 'pilot-critical-001');

    expect(reloaded!.status).toBe(CampaignPilotStatus.Critical);
    expect(reloaded!.wounds).toBe(5);
    expect(reloaded!.recoveryTime).toBe(35);
  });
});

/** Writes a current-version save holding `entry`, then rehydrates from it. */
async function rehydrateSaved(entry: unknown): Promise<void> {
  localStorage.setItem(
    'campaign-roster-store',
    JSON.stringify({
      version: 3,
      state: {
        campaignId: 'legacy-departure',
        units: [],
        pilots: [entry],
        missions: [],
        activeMissionId: null,
        missionCount: 0,
      },
    }),
  );
  await useCampaignRosterStore.persist.rehydrate();
}

describe('legacy departure roster hydration', () => {
  it.each(['retired', 'deserted'])(
    'normalizes Active + %s for current-version saves',
    async (departureReason) => {
      useCampaignRosterStore.getState().reset();
      const entry = {
        ...makeCriticalPilot(),
        status: CampaignPilotStatus.Active,
        departureReason,
      };
      await rehydrateSaved(entry);
      expect(useCampaignRosterStore.getState().pilots[0]).toMatchObject({
        status: departureReason,
        departureReason,
      });
      expect(typeof useCampaignRosterStore.getState().applyPilotPatches).toBe(
        'function',
      );
    },
  );
});

it.each([
  CampaignPilotStatus.Active,
  CampaignPilotStatus.Wounded,
  CampaignPilotStatus.Critical,
  CampaignPilotStatus.MIA,
  CampaignPilotStatus.KIA,
  CampaignPilotStatus.Retired,
  CampaignPilotStatus.Deserted,
])(
  'preserves saved %s status and unknown reasons on roster hydration',
  async (status) => {
    useCampaignRosterStore.getState().reset();
    const entry = {
      ...makeCriticalPilot(),
      status,
      departureReason: 'unknown',
    };
    await rehydrateSaved(entry);
    expect(useCampaignRosterStore.getState().pilots[0]).toMatchObject({
      status,
      departureReason: 'unknown',
    });
  },
);
