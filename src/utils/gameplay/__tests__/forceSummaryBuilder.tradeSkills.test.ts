/** The briefing shows the skills of the trade a unit asks for. */
import type { IFullUnit } from '@/services/units/CanonicalUnitService';
import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IForce } from '@/types/force';
import type { IPilot } from '@/types/pilot';

import { fetchAssignedDesign } from '@/lib/campaign/fetchAssignedDesign';
import { getNodeCanonicalUnitService } from '@/services/units/NodeCanonicalUnitService';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import {
  resetCampaignStore,
  useCampaignStore,
} from '@/stores/campaign/useCampaignStore';
import { createCampaign } from '@/types/campaign/Campaign';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';

import { buildPreBattleForceSummaries } from '../forceSummaryBuilder';

jest.mock('@/lib/campaign/fetchAssignedDesign', () => ({
  fetchAssignedDesign: jest.fn(),
}));

afterEach(() => {
  resetCampaignStore();
  useCampaignRosterStore.setState({ campaignId: null, units: [], pilots: [] });
});

it.each([
  [true, 6, 7],
  [false, 3, 4],
])(
  'shows a tank with its driver’s own skills only with the option (%s)',
  async (useTradeSkills, gunnery, piloting) => {
    const tank: IFullUnit = getNodeCanonicalUnitService().getByIdSync(
      'vehicles:ac-2-carrier',
    )!;
    jest.mocked(fetchAssignedDesign).mockResolvedValue({
      kind: 'bound',
      unitSource: 'canonical',
      design: tank as Record<string, unknown>,
      digest: 'a'.repeat(64),
    });
    const base = createCampaign('Briefing', 'mercenary');
    const campaign = {
      ...base,
      options: { ...base.options, useTradeSkills },
      unitMaxStates: {
        tank: { crewRole: CampaignPersonnelRole.VEHICLE_DRIVER },
      },
    } as unknown as ICampaign;
    useCampaignStore().setState({ campaign });
    useCampaignRosterStore.setState({
      campaignId: campaign.id,
      units: [
        {
          unitId: 'tank',
          unitRef: 'vehicles:ac-2-carrier',
          unitSource: 'canonical',
          pilotId: 'p',
        },
      ] as never,
      pilots: [
        {
          pilotId: 'p',
          primaryRole: CampaignPersonnelRole.PILOT,
          secondaryRole: CampaignPersonnelRole.VEHICLE_DRIVER,
          tradeSkills: { 'Gunnery/Vehicle': 6, 'Piloting/Ground': 7 },
        } as unknown as ICampaignRosterEntry,
      ],
    });

    const { playerSummary } = await buildPreBattleForceSummaries({
      playerForce: {
        assignments: [
          {
            id: 'slot-1',
            slot: 1,
            unitId: 'vehicles:ac-2-carrier',
            pilotId: 'p',
            campaignId: campaign.id,
            rosterUnitId: 'tank',
          },
        ],
      } as unknown as IForce,
      opponentForce: undefined,
      pilots: [
        {
          id: 'p',
          name: 'Ada',
          skills: { gunnery: 3, piloting: 4 },
          abilities: [],
        } as unknown as IPilot,
      ],
      campaignId: campaign.id,
    });

    expect(playerSummary).toMatchObject({
      avgGunnery: gunnery,
      avgPiloting: piloting,
    });
  },
);
