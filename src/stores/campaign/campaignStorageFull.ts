/** What a player is told when the campaign does not fit in the browser storage. */

import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICombatOutcome } from '@/types/combat/CombatOutcome';

import { toast } from '@/components/shared/Toast';
import { CAMPAIGN_STORE_PERSIST_NAME } from '@/lib/campaign/persistence/lifecycleStorage';
import { isStorageFull, STORAGE_FULL } from '@/stores/utils/clientSafeStorage';
import { lifecycleAwareStorage } from '@/stores/utils/lifecycleAwareStorage';

interface IQueuedResults {
  readonly campaign: ICampaign | null;
  readonly pendingBattleOutcomes: readonly ICombatOutcome[];
}

const HOW_TO_MAKE_ROOM =
  'in the Customizer, close units you no longer need and discard their changes.';

/** What a player can do about a full browser storage. */
export const MAKE_ROOM = `Keep this page open and make room: ${HOW_TO_MAKE_ROOM}`;

/** A refusal, with what to do about it when a full storage is the reason. */
export const withRoomAdvice = (message: string): string =>
  isStorageFull(message) ? `${message}. ${MAKE_ROOM} Then try again.` : message;

/** Why no other campaign is created or opened: this one would be lost. */
export const unsavedCopyStays = (name = 'Another campaign'): string =>
  `${name} has unsaved changes and ${STORAGE_FULL}. Open it and save it first.`;

/** Tell the player that an edit waits on this page for the server alone.
 * Returns what withdraws the notice. */
export function toastEditOnlyHere({
  full,
  otherWindow,
}: {
  /** The storage has no room, rather than failing in another way. */
  readonly full: boolean;
  /** It still has another window's edits. */
  readonly otherWindow: boolean;
}): (() => void) | undefined {
  const because = !full
    ? 'this browser could not store them'
    : otherWindow
      ? `${STORAGE_FULL}, and it still has unsaved changes from another window`
      : STORAGE_FULL;
  return toast({
    message: `Your latest changes are only on this page: ${because}. Keep this page open until the campaign is saved.${full ? ` To make room: ${HOW_TO_MAKE_ROOM}` : ''}`,
    variant: 'warning',
    duration: 0,
  });
}

/** Tell the player that edits made on a day went with it when they left. */
export function toastDayEditsLost(name = 'the campaign you left'): void {
  toast({
    message: `What you changed in ${name} while its day was being saved was not kept, because you opened another campaign first. Open it again and make those changes again.`,
    variant: 'warning',
    duration: 0,
  });
}

/** Whether a queued battle result is missing from the browser's copy. */
export function lacksStoredResult({
  campaign,
  pendingBattleOutcomes,
}: IQueuedResults): boolean {
  if (typeof window === 'undefined' || !campaign) return false;
  if (pendingBattleOutcomes.length === 0) return false;
  const raw = lifecycleAwareStorage.getItem(CAMPAIGN_STORE_PERSIST_NAME) as
    | string
    | null;
  const copy = JSON.parse(raw ?? 'null') as {
    state?: { campaign?: Partial<IQueuedResults> | null };
  } | null;
  const stored = new Set(
    copy?.state?.campaign?.pendingBattleOutcomes?.map((o) => o.matchId),
  );
  return pendingBattleOutcomes.some((o) => !stored.has(o.matchId));
}

/**
 * What a day refused for want of room leaves behind. A battle result that did
 * not fit before the day is still missing from the browser's copy after it.
 */
export function whatIsKept(state: IQueuedResults): string {
  return lacksStoredResult(state)
    ? 'The result of a battle is not stored in this browser yet.'
    : 'Nothing was lost.';
}

/** Why a battle is not fought: neither place could take its result. */
export const battleNotFought = (reason: string): string =>
  `The battle was not fought: this browser's storage is full, and the server did not take the campaign (${reason}), so the result could not be stored. First apply the battle results that wait for review: they take the most room. ${MAKE_ROOM} Then try again.`;

/** A battle that was fought, and whose result neither place took. */
export const battleNotStored = (reason: string): string =>
  `The battle is over, but its result is not stored yet: this browser's storage is full, and the server did not take it (${reason}). ${MAKE_ROOM} Then try again: the same result is stored, and no second battle is fought.`;

/** Tell the player that a contract battle was decided without this result. */
export function toastResultNotCounted(): void {
  toast({
    message:
      'This battle was already settled or declined, or launched again, so this result does not count.',
    variant: 'warning',
    duration: 0,
  });
}

/** Tell the player that the server alone has the applied outcome. */
export function toastOutcomeOnServerOnly(): void {
  toast({
    message: `The outcome was applied and is kept on the server, because this browser's storage is full. To make room: ${HOW_TO_MAKE_ROOM}`,
    variant: 'warning',
    duration: 0,
  });
}

/** Why an outcome was not applied: neither place could take it. */
export const outcomeNotApplied = (reason: string): string =>
  `The outcome was not applied: this browser's storage is full, and the server did not take the campaign (${reason}). Nothing was changed, and the result still waits. ${MAKE_ROOM} Then try again.`;

/** Tell the player that the server alone has the result of the battle. */
export function toastResultOnServerOnly(): void {
  toast({
    message: `The result of this battle is kept on the server, because this browser's storage is full. To make room, review and apply it. You can also make room ${HOW_TO_MAKE_ROOM}`,
    variant: 'warning',
    duration: 0,
  });
}

/** Tell the player that the campaign was left before the result was stored. */
export function toastResultLeftBehind(): void {
  toast({
    message: `The campaign does not have the result of its last battle: this browser's storage is full, and another campaign was opened before the server had the result. Open that campaign again; if it still offers the battle, fight or settle it again. To make room first: ${HOW_TO_MAKE_ROOM}`,
    variant: 'error',
    duration: 0,
  });
}

/** Tell the player that neither has it, and why the server does not. */
export function toastResultNotStored(reason: string): void {
  toast({
    message: `The result of this battle is not stored yet: this browser's storage is full, and the server did not take it (${reason}). If you leave this page now, the campaign does not have it. ${MAKE_ROOM} It is stored with the next change to the campaign.`,
    variant: 'error',
    // Stays until it is closed: it tells the player what to do.
    duration: 0,
  });
}
