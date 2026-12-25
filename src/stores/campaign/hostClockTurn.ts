/**
 * One window at a time moves a co-op host's clock. The host's commit shows the
 * new date in every window before the acting one has saved the day's work, so
 * a click in another window meanwhile would do that work a second time and be
 * refused as a conflict. It waits for its turn instead, on a lock the browser
 * frees when the window holding it closes.
 */

import { toast } from '@/components/shared/Toast';

import type { CampaignGet, MaybePromise } from './useCampaignStore.types';

import { useCampaignPersistenceStore } from './useCampaignPersistenceStore';

/** Tells the player that another window moved this day first. */
export function toastDayAlreadyAdvanced(): void {
  toast({
    message:
      'This day was already advanced in another window, so nothing was applied again.',
    variant: 'info',
    duration: 7000,
  });
}

/**
 * Run `run` in this window's turn. After a wait the record is read again
 * first; when the other window already moved the date this one was asked to
 * move, nothing runs and `skipped` is returned. A campaign this window does
 * not host, or a browser without locks (a page not on https or localhost),
 * runs at once.
 */
export function inHostClockTurn<T>(
  get: CampaignGet,
  skipped: T,
  run: () => MaybePromise<T>,
): MaybePromise<T> {
  const { campaign } = get();
  const locks = globalThis.navigator?.locks;
  if (campaign?.coopSession?.mode !== 'host' || !locks) return run();
  const name = `mekstation-campaign-clock:${campaign.id}`;
  const asked = campaign.currentDate.getTime();

  const runAfterWait = async (): Promise<T> => {
    const isCurrent = (): boolean => {
      const { dirty, saveState } = useCampaignPersistenceStore.getState();
      return (
        !dirty && saveState !== 'conflict' && get().campaign?.id === campaign.id
      );
    };
    await useCampaignPersistenceStore
      .getState()
      .refreshAfterCommittedCommand(
        { kind: 'committed', state: { campaignId: campaign.id } },
        { isCurrent },
      );
    const live = get().campaign;
    if (live?.id !== campaign.id) return skipped;
    if (live.currentDate.getTime() !== asked) {
      toastDayAlreadyAdvanced();
      return skipped;
    }
    return run();
  };

  return (async () => {
    const first = await locks.request(
      name,
      { ifAvailable: true },
      async (lock) => (lock ? { result: await run() } : null),
    );
    return first ? first.result : locks.request(name, runAfterWait);
  })();
}
