import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';

import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';

import { rosterChanges } from '../GmTimeJumpEffects';

it('names a changed status in words, not by its code', () => {
  const before = {
    pilotId: 'mira',
    pilotName: 'Mira Holt',
    status: CampaignPilotStatus.OnLeave,
  } as ICampaignRosterEntry;
  const after = { ...before, status: CampaignPilotStatus.MIA };
  expect(rosterChanges('c1', [before], [after])[0]?.summary).toBe(
    'Mira Holt: on leave -> missing in action',
  );
});
