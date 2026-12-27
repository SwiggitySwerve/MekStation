import { useCampaignRosterStore } from '../useCampaignRosterStore';

describe('useCampaignRosterStore mission identity', () => {
  beforeEach(() => {
    useCampaignRosterStore.getState().reset();
    useCampaignRosterStore.getState().initRoster('campaign-alpha');
  });

  it('uses the supplied mission id when campaign launch already owns the identity', () => {
    const missionId = 'mission-shared';

    const createdMissionId = useCampaignRosterStore
      .getState()
      .createMission('Mission 1', ['unit-alpha'], 'encounter-ready', missionId);

    expect(createdMissionId).toBe(missionId);
    expect(
      useCampaignRosterStore.getState().getMissionHistory(),
    ).toContainEqual(
      expect.objectContaining({
        id: missionId,
        encounterId: 'encounter-ready',
      }),
    );
  });
});
