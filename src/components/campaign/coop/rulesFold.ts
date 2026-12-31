/**
 * Whether the shared battle rules stand open. This is the only place that
 * opens or folds them: a read tells what the rules ask of the player, and the
 * player may open or close them in between.
 *
 * - Whatever asks for a look (loading, an error, a missing review) opens them,
 *   also when the player had closed an earlier offer.
 * - An answer to the offer in view, or one found at the first read, folds them,
 *   but never over an open draft.
 * - Nothing else moves them: not the same rules read again, not rules that come
 *   back after an error, not another offer that arrives already reviewed. The
 *   last one is how a host's own save comes back, with its confirmation inside.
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
      /** The host has a draft of other rules open. */
      readonly drafting: boolean;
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
  const answered =
    fold.phase === 'loading' ||
    (fold.phase === 'review' && fold.offerId === offerId);
  return {
    phase,
    offerId,
    open: answered && !event.drafting ? false : fold.open,
  };
}
