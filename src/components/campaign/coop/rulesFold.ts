/**
 * Whether the shared battle rules stand open. This is the only place that
 * opens or folds them: a read tells what the rules ask of the player, and the
 * player may open or close them in between.
 *
 * - Whatever asks for a look (loading, an error, a missing review) opens them,
 *   also when the player had closed an earlier offer.
 * - A review that is done, or found done at the first read, folds them.
 * - The same rules read again change nothing, nor do rules that come back after
 *   an error or arrive already reviewed: an editor may be open in there.
 */
export type RulesPhase = 'loading' | 'error' | 'review' | 'settled';

export interface IRulesFold {
  readonly phase: RulesPhase;
  /** The rules on offer; null while there is no offer to review. */
  readonly offerId: string | null;
  readonly open: boolean;
}

export type RulesFoldEvent =
  | {
      readonly kind: 'read';
      readonly phase: RulesPhase;
      readonly offerId: string | null;
    }
  | { readonly kind: 'toggled'; readonly open: boolean };

export const INITIAL_RULES_FOLD: IRulesFold = {
  phase: 'loading',
  offerId: null,
  open: true,
};

/** Returns the same object when the event changes nothing. */
export function nextRulesFold(
  fold: IRulesFold,
  event: RulesFoldEvent,
): IRulesFold {
  if (event.kind === 'toggled')
    return event.open === fold.open ? fold : { ...fold, open: event.open };
  const { phase, offerId } = event;
  if (phase === fold.phase && offerId === fold.offerId) return fold;
  if (phase !== 'settled') return { phase, offerId, open: true };
  const answered = fold.phase === 'loading' || fold.phase === 'review';
  return { phase, offerId, open: answered ? false : fold.open };
}
