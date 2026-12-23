/**
 * The awards granted since the player last dismissed them, for the on-screen
 * message. Screen state only: the vault pilot holds the award.
 */
import { create } from 'zustand';

import type { IDayEvent } from '@/types/campaign/DayEvent';

export interface IAwardNotice {
  readonly id: string;
  readonly awardId: string;
  readonly personName: string;
}

export const useAwardNoticeStore = create<{
  readonly notices: readonly IAwardNotice[];
}>(() => ({ notices: [] }));

let announced = 0;

/** Queue a message for each of these grants. */
export function announceAwards(
  awards: readonly { readonly awardId: string; readonly personName: string }[],
): void {
  if (awards.length === 0) return;
  const added = awards.map(({ awardId, personName }) => ({
    id: `award-notice-${(announced += 1)}`,
    awardId,
    personName,
  }));
  useAwardNoticeStore.setState(({ notices }) => ({
    notices: [...notices, ...added],
  }));
}

/** Queue a message for each `award_granted` event among `events`. */
export function announceAwardGrants(events: readonly IDayEvent[]): void {
  announceAwards(
    events.flatMap(({ type, data }) => {
      const { awardId, personName } = data ?? {};
      return type === 'award_granted' &&
        typeof awardId === 'string' &&
        typeof personName === 'string'
        ? [{ awardId, personName }]
        : [];
    }),
  );
}

export function dismissAwardNotice(id: string): void {
  useAwardNoticeStore.setState(({ notices }) => ({
    notices: notices.filter((notice) => notice.id !== id),
  }));
}
