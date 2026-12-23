import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';

describe('ICampaign Interface', () => {
  describe('interface structure', () => {
    it('personnel is sourced from useCampaignRosterStore (PR4 hard-cutover)', () => {
      // Per PR4 of `wire-iperson-hard-cutover`: ICampaign no longer has
      // a `personnel` field. The roster store is canonical.
      const pilots = useCampaignRosterStore.getState().pilots;
      expect(Array.isArray(pilots)).toBe(true);
    });
  });
});
