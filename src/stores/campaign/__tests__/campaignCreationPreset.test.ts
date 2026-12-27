/** Campaign type defaults sit under the preset options. */

import { applyPreset } from '@/lib/campaign/presetService';
import {
  resetCampaignStore,
  useCampaignStore,
} from '@/stores/campaign/useCampaignStore';
import { clientSafeStorage } from '@/stores/utils/clientSafeStorage';
import { CampaignPreset } from '@/types/campaign/CampaignPreset';
import { CampaignType } from '@/types/campaign/CampaignType';

function resetWorld(): void {
  resetCampaignStore();
  clientSafeStorage.removeItem('campaign-store');
}

describe('createCampaign — preset-derived options seam (D-3)', () => {
  beforeEach(resetWorld);
  afterEach(resetWorld);

  it('layers campaign-type defaults under the preset overrides', () => {
    const store = useCampaignStore();
    // CUSTOM has no overrides, so the PIRATE type defaults shine through.
    store
      .getState()
      .createCampaign(
        'Black Marauders',
        CampaignType.PIRATE,
        applyPreset(CampaignPreset.CUSTOM, CampaignType.PIRATE),
      );

    const options = store.getState().getCampaign()?.options;
    expect(options?.startingFunds).toBe(500000);
    expect(options?.trackFactionStanding).toBe(false);
  });
});
