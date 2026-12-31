/**
 * Shared battle rules for a co-op campaign. Every member sees the saved rules,
 * or the proposed MekStation v1 rules while an older campaign waits for its
 * GM. Only the GM, who alone receives an edit head, gets editing controls,
 * and a draft stays in this browser until the GM saves it.
 */
import { useState, type ReactElement, type ReactNode } from 'react';

import type { SharedRulesView } from '@/types/campaign/SharedBattleRules';
import type { SetHouseRules } from '@/types/campaign/SoloCampaign';

import { CampaignPanel } from '@/components/campaign/CampaignPanel';
import {
  CampaignRulesChoice,
  STALE_RULES_NOTICE,
} from '@/components/gameplay/campaignRules/CampaignRulesChoice';
import { formatChangeCount } from '@/components/gameplay/campaignRules/ruleDisplay';
import { Button, IconButton, LoadingState, Notice } from '@/components/ui';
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
  const [held, setHeld] = useState(INITIAL_RULES_FOLD);
  const fold = nextRulesFold(held, {
    kind: 'read',
    phase,
    offerId: view?.offerId ?? null,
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
          busy={busy}
          onSave={onSave}
          onAcknowledge={onAcknowledge}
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
        // The icon ends on the text edge, and its touch area adds no height.
        <IconButton
          icon="refresh"
          label="Refresh Rules"
          className="-my-2 -mr-3 md:pointer-fine:-mr-2"
          onClick={onRefresh}
        />
      }
    >
      {/* Without the line there is nothing to close while a review is due. */}
      <Disclosure
        className={`[&>div]:px-0 [&>div]:pb-0 [&>summary]:px-0 ${settled ? '' : '[&>div]:pt-0 [&>summary]:hidden'}`}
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
  summarized,
  busy,
  onSave,
  onAcknowledge,
}: {
  readonly view: SharedRulesView;
  readonly review: IHouseRuleReview;
  readonly summarized: boolean;
  readonly busy: boolean;
  readonly onSave: (command: SetHouseRules) => Promise<boolean>;
  readonly onAcknowledge: () => Promise<boolean>;
}): ReactElement {
  const acknowledge = !view.reviewed && view.offerId && (
    <Button
      variant="secondary"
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
        !summarized && (
          <ReviewStatus view={view}>
            {!view.editHead && acknowledge}
          </ReviewStatus>
        )
      }
      savedAction={acknowledge}
      staleNotice={STALE_RULES_NOTICE}
      pageRow
    />
  );
}

/** Whose review is missing, with the viewer's own review button if given. */
function ReviewStatus({
  view,
  children,
}: {
  readonly view: SharedRulesView;
  readonly children: ReactNode;
}): ReactElement {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm">
      {view.reviewed && view.awaitingCount > 0 && (
        <p className="text-text-theme-primary font-normal">{REVIEWED}</p>
      )}
      <p className="text-text-theme-secondary">
        {view.reviewed
          ? awaitingText(view.awaitingCount)
          : missingReviewText(view.awaitingCount)}
      </p>
      {children}
    </div>
  );
}
