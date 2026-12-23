import { campaignSaveSource } from '../campaignSaveSource';

describe('campaignSaveSource', () => {
  it('is the campaign save store once that store has loaded', async () => {
    expect(campaignSaveSource()).toBeNull();
    const { useCampaignPersistenceStore } =
      await import('../useCampaignPersistenceStore');
    expect(campaignSaveSource()).toBe(useCampaignPersistenceStore);
  });
});
