import { useCampaignPersistenceStore } from '../useCampaignPersistenceStore';

/**
 * For `afterEach` with fake timers and `serveCampaign`. Applying a battle saves
 * the campaign at once; that save is answered here, inside the test that made
 * it. Then drops the other timers and the mocks, and fails when the save did.
 */
export async function finishCampaignSave(): Promise<void> {
  await jest.advanceTimersByTimeAsync(0);
  const { saveState } = useCampaignPersistenceStore.getState();
  jest.clearAllTimers();
  jest.useRealTimers();
  jest.restoreAllMocks();
  expect(['idle', 'saved']).toContain(saveState);
}
