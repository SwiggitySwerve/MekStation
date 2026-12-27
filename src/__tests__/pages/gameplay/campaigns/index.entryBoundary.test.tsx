/** The list and timeline need neither the unit editor nor the solo roster view. */
jest.mock('@/utils/serialization/CustomUnitSerializer', () => {
  throw new Error('Campaign entry loaded the custom unit serializer');
});

jest.mock('@/components/gameplay/soloDesk/roster/soloRosterModel', () => {
  throw new Error('Campaign entry loaded the solo roster view');
});

it.each(['@/pages/gameplay/campaigns/index', '@/pages/audit/timeline'])(
  'boots the campaign store without loading editor or solo roster code on %s',
  (page) => {
    jest.isolateModules(() => {
      expect(jest.requireActual(page).default).toEqual(expect.any(Function));
      const { getCampaignStoreForRoster } = jest.requireActual<
        typeof import('@/stores/campaign/campaignStoreAccessor')
      >('@/stores/campaign/campaignStoreAccessor');
      const first = getCampaignStoreForRoster();
      expect(first).not.toBeNull();

      const { resetCampaignStore, useCampaignStore } = jest.requireActual<
        typeof import('@/stores/campaign/useCampaignStore')
      >('@/stores/campaign/useCampaignStore');
      expect(useCampaignStore()).toBe(first);
      resetCampaignStore();
      expect(getCampaignStoreForRoster()).toBe(useCampaignStore());
      expect(useCampaignStore()).not.toBe(first);
      resetCampaignStore();
    });
  },
);
