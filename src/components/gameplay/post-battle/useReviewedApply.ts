/** Apply and Retry of the battle under review, and what the page shows of them. */
import { useRouter } from 'next/router';
import { useEffect, useRef, useState } from 'react';

import type { ICombatOutcome } from '@/types/combat/CombatOutcome';

import { tellCampaignLeft, whileOpen } from '@/stores/campaign/campaignVisit';
import { isPromiseLike } from '@/stores/campaign/maybePromise';
import {
  applyReviewedOutcome,
  type ReviewedApplyResult,
} from '@/stores/campaign/reviewedOutcome';
import { useCampaignStore } from '@/stores/campaign/useCampaignStore';

interface IReviewedApply {
  readonly applied: boolean;
  readonly isApplying: boolean;
  readonly isRetrying: boolean;
  /** Why the last attempt failed, when the store recorded no error itself. */
  readonly failure: string | null;
  readonly apply: () => void;
  readonly retry: () => void;
}

/**
 * Either may wait for the pilots or the server. Its answer returns the player
 * to the campaign only from the review they started it on. When it was not
 * carried out because another campaign was opened, a message says so.
 */
export function useReviewedApply(
  outcome: ICombatOutcome | null,
): IReviewedApply {
  const router = useRouter();
  const store = useCampaignStore();
  const [isApplying, setIsApplying] = useState(false);
  const [applied, setApplied] = useState(false);
  const [isRetrying, setIsRetrying] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  // False once the player went elsewhere, or the review started over.
  const isShown = useRef(false);
  useEffect(() => {
    isShown.current = true;
    return () => {
      isShown.current = false;
    };
  }, []);

  /** The dashboard highlights the outcome named in `pendingBattle`. */
  const returnToCampaign = (matchId: string): void => {
    const campaign = store.getState().campaign;
    if (!campaign || !isShown.current) return;
    void router.push(
      `/gameplay/campaigns/${campaign.id}?pendingBattle=${matchId}`,
    );
  };

  const apply = (): void => {
    if (!outcome) return;
    setIsApplying(true);
    const isHere = whileOpen();
    const settle = (result: ReviewedApplyResult): void => {
      setIsApplying(false);
      if ('failure' in result) {
        if (!isHere()) tellCampaignLeft();
        setFailure(result.failure);
        return;
      }
      setApplied(true);
      if (result.applied) returnToCampaign(outcome.matchId);
    };
    const result = applyReviewedOutcome(store, outcome);
    if (isPromiseLike(result)) void result.then(settle);
    else settle(result);
  };

  const retry = (): void => {
    if (!outcome) return;
    setIsRetrying(true);
    setFailure(null);
    const isHere = whileOpen();
    const settle = (ok: boolean): void => {
      setIsRetrying(false);
      if (ok) {
        setApplied(true);
        returnToCampaign(outcome.matchId);
        return;
      }
      if (!isHere()) tellCampaignLeft();
      setFailure('The outcome still could not be applied. Try again.');
    };
    // A pilot vault that never loaded loads first (the store's retry).
    const retried = store.getState().retryOutcomeApplication(outcome.matchId);
    if (isPromiseLike(retried)) void retried.then(settle);
    else settle(retried);
  };

  return { applied, isApplying, isRetrying, failure, apply, retry };
}
