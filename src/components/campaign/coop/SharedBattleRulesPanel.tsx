/**
 * Shared battle rules for a co-op campaign. Every member sees the saved rules,
 * or the proposed MekStation v1 rules while an older campaign waits for its
 * GM. Only the GM, who alone receives an edit head, gets editing controls,
 * and a draft stays in this browser until the GM saves it.
 */
import { useState, type ReactElement } from 'react';

import type { SharedRulesView } from '@/types/campaign/SharedBattleRules';
import type { SetHouseRules } from '@/types/campaign/SoloCampaign';

import { CampaignPanel } from '@/components/campaign/CampaignPanel';
import {
  CampaignRulesChoice,
  STALE_RULES_NOTICE,
} from '@/components/gameplay/campaignRules/CampaignRulesChoice';
import {
  formatChangeCount,
  ruleDefinition,
  ruleKeys,
} from '@/components/gameplay/campaignRules/ruleDisplay';
import { AppIcon, Button, LoadingState, Notice } from '@/components/ui';
import { Disclosure } from '@/components/ui/Disclosure';
import {
  reviewHouseRules,
  type IHouseRuleReview,
} from '@/utils/gameplay/houseRules';

import {
  INITIAL_RULES_FOLD,
  nextRulesFold,
  type RulesPhase,
} from './rulesFold';
import { UNREADABLE_RULES } from './sharedBattleRulesClient';

export interface ISharedBattleRulesPanelProps {
  readonly view?: SharedRulesView;
  /** Keep reviewed rules within reach without pushing participation off screen. */
  readonly missionLaunch?: boolean;
  readonly loadError: string;
  readonly actionError: string;
  readonly busy: boolean;
  readonly onRefresh: () => void;
  readonly onSave: (command: SetHouseRules) => Promise<boolean>;
  readonly onAcknowledge: () => Promise<boolean>;
}

const REVIEWED = 'You reviewed these rules.';
const NAMES = new Intl.ListFormat('en', { type: 'conjunction' });

function awaitingText(count: number): string {
  if (count === 0) return 'Every member has reviewed these rules.';
  return count === 1
    ? '1 member has not reviewed these rules yet.'
    : `${count} members have not reviewed these rules yet.`;
}

/** The count includes a viewer whose own review is missing. */
function missingReviewText(count: number): string {
  if (count <= 1) return 'You have not reviewed these rules yet.';
  return `You and ${count - 1} other ${count === 2 ? 'member' : 'members'} have not reviewed these rules yet.`;
}

/**
 * The rules that differ from the ones this viewer last reviewed while the panel
 * was open or, before any review, from the first ones it showed. The server
 * does not say what changed, so after a reload nothing is named.
 */
function useChangedRules(
  review: IHouseRuleReview | undefined,
  reviewed: boolean,
): readonly string[] {
  const [seen, setSeen] = useState(review);
  if (review && (!seen || (reviewed && seen.digest !== review.digest)))
    setSeen(review);
  if (!review || !seen) return [];
  return ruleKeys
    .filter((key) => seen.recorded.values[key] !== review.recorded.values[key])
    .map((key) => ruleDefinition(key).label);
}

function reviewOf(view: SharedRulesView): IHouseRuleReview | undefined {
  try {
    return reviewHouseRules(view.selection);
  } catch {
    return undefined;
  }
}

/** Active rules this player has reviewed ask nothing more of them. */
function rulesPhase(
  view: SharedRulesView | undefined,
  error: string | boolean | undefined,
): RulesPhase {
  if (error) return 'error';
  if (!view) return 'loading';
  return view.status === 'active' && view.reviewed ? 'settled' : 'review';
}

export function SharedBattleRulesPanel({
  missionLaunch,
  view,
  loadError,
  actionError,
  busy,
  onRefresh,
  onSave,
  onAcknowledge,
}: ISharedBattleRulesPanelProps): ReactElement {
  const review = view && reviewOf(view);
  const error =
    actionError || loadError || (view && !review && UNREADABLE_RULES);
  const phase = rulesPhase(view, error);
  const changed = useChangedRules(review, !!view?.reviewed);
  const [drafting, setDrafting] = useState(false);
  const [held, setHeld] = useState(INITIAL_RULES_FOLD);
  const fold = nextRulesFold(held, {
    kind: 'read',
    phase,
    offerId: view?.offerId ?? null,
    drafting,
  });
  if (fold !== held) setHeld(fold);
  const onOpenChange = (open: boolean): void =>
    setHeld((now) => nextRulesFold(now, { kind: 'toggled', open }));
  const settled = phase === 'settled' && view && review;
  const settledText = settled && (
    <span>
      {view.awaitingCount > 0 && <span>{REVIEWED} </span>}
      {awaitingText(view.awaitingCount)}
    </span>
  );
  const content = (
    <div className="space-y-3">
      {!missionLaunch && <Notice>{error}</Notice>}
      {view && review ? (
        <SharedRules
          view={view}
          review={review}
          changed={changed}
          busy={busy}
          onSave={onSave}
          onAcknowledge={onAcknowledge}
          onDraftChange={setDrafting}
          summarized={!!settled}
        />
      ) : (
        !error && <LoadingState message="Loading battle rules…" />
      )}
    </div>
  );

  // Keep the editor mounted when the player opens the rules or a new offer
  // arrives. `rulesFold` decides when they stand open.
  if (missionLaunch) {
    return (
      <>
        <Notice className="mb-2">{error}</Notice>
        <Disclosure
          data-testid="shared-battle-rules"
          open={fold.open}
          onOpenChange={onOpenChange}
          title={
            settled ? (
              <span className="flex flex-wrap items-baseline gap-x-3 text-left">
                <span className="text-text-theme-primary font-semibold">
                  Battle Rules · {formatChangeCount(settled.changes.length)}
                </span>
                {settledText}
                {drafting && (
                  <span className="text-accent">Unsaved Rule Changes</span>
                )}
              </span>
            ) : (
              'Campaign Battle Rules'
            )
          }
        >
          {content}
          <div className="mt-2 flex justify-end">
            <Button variant="secondary" onClick={onRefresh}>
              Refresh Rules
            </Button>
          </div>
        </Disclosure>
      </>
    );
  }
  return (
    <CampaignPanel
      title="Campaign Battle Rules"
      level={3}
      data-testid="shared-battle-rules"
      className="mb-6"
      actions={
        // The word ends on the text edge, and its touch area adds no height.
        <Button
          variant="ghost"
          aria-label="Refresh Rules"
          leftIcon={<AppIcon name="refresh" size="inline" />}
          className="-my-2 -mr-3"
          onClick={onRefresh}
        >
          Refresh
        </Button>
      }
    >
      {/* Without the line nothing can be closed over a due review or a draft. */}
      <Disclosure
        className={`[&>div]:px-0 [&>div]:pb-0 [&>summary]:px-0 ${settled && !drafting ? '' : '[&>div]:pt-0 [&>summary]:hidden'}`}
        open={fold.open}
        onOpenChange={onOpenChange}
        title={
          settled && (
            <span className="flex flex-wrap items-baseline gap-x-3 text-left">
              <span className="text-text-theme-primary font-semibold">
                {formatChangeCount(settled.changes.length)}
              </span>
              {settledText}
            </span>
          )
        }
      >
        {content}
      </Disclosure>
    </CampaignPanel>
  );
}

function SharedRules({
  view,
  review,
  changed,
  summarized,
  busy,
  onSave,
  onAcknowledge,
  onDraftChange,
}: {
  readonly view: SharedRulesView;
  readonly review: IHouseRuleReview;
  /** The names of rules that changed since this viewer last saw them. */
  readonly changed: readonly string[];
  readonly summarized: boolean;
  readonly busy: boolean;
  readonly onSave: (command: SetHouseRules) => Promise<boolean>;
  readonly onAcknowledge: () => Promise<boolean>;
  readonly onDraftChange: (drafting: boolean) => void;
}): ReactElement {
  const acknowledge = !view.reviewed && view.offerId && (
    <Button
      variant="secondary"
      className="max-sm:w-full"
      disabled={busy}
      onClick={() => void onAcknowledge()}
    >
      I Have Reviewed These Rules
    </Button>
  );
  return (
    <CampaignRulesChoice
      rules={review}
      migration={view.status === 'active' ? undefined : view.status}
      head={view.editHead}
      busy={busy}
      onSave={onSave}
      scopeNote={
        <p className="text-text-theme-secondary text-sm">
          Changes the host saves apply to new battles only. Battles in progress
          and replays keep their original rules.
        </p>
      }
      waitingNotice="Waiting for the host to confirm the battle rules before the next battle launches."
      reviewStatus={
        !summarized && <ReviewStatus view={view} changed={changed} />
      }
      savedAction={acknowledge}
      staleNotice={STALE_RULES_NOTICE}
      onDraftChange={onDraftChange}
      pageRow
    />
  );
}

/**
 * Whose review is missing; the viewer's own is a request, so it stands out. A
 * guest is also told which rules the host changed; only the host can save any.
 */
function ReviewStatus({
  view,
  changed,
}: {
  readonly view: SharedRulesView;
  readonly changed: readonly string[];
}): ReactElement {
  return (
    <p
      className={`text-sm ${view.reviewed ? 'text-text-theme-secondary' : 'text-text-theme-primary'}`}
    >
      {changed.length > 0 && !view.editHead && (
        <span>The host changed {NAMES.format(changed)}. </span>
      )}
      {view.reviewed && view.awaitingCount > 0 && <span>{REVIEWED} </span>}
      <span>
        {view.reviewed
          ? awaitingText(view.awaitingCount)
          : missingReviewText(view.awaitingCount)}
      </span>
    </p>
  );
}
