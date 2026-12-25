/** What a player is told when the campaign does not fit in the browser storage. */

import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICombatOutcome } from '@/types/combat/CombatOutcome';

import { toast } from '@/components/shared/Toast';
import { CAMPAIGN_STORE_PERSIST_NAME } from '@/lib/campaign/persistence/lifecycleStorage';
import { lifecycleAwareStorage } from '@/stores/utils/lifecycleAwareStorage';

interface IQueuedResults {
  readonly campaign: ICampaign | null;
  readonly pendingBattleOutcomes: readonly ICombatOutcome[];
}

/** What a player can do about a full browser storage. */
export const MAKE_ROOM =
  'Keep this page open and make room: in the Customizer, close units you no longer need and discard their changes.';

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

/** Tell the player that the result of the battle just fought does not fit. */
export function toastResultNotStored(): void {
  toast({
    message: `The result of this battle is not stored in this browser yet, because its storage is full. ${MAKE_ROOM} It is stored with the next change to the campaign.`,
    variant: 'error',
    // Stays until it is closed: it tells the player what to do.
    duration: 0,
  });
}
