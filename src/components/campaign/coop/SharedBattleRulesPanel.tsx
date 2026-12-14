/**
 * Shared battle rules for a co-op campaign. Every member sees the saved rules,
 * or the proposed MekStation v1 rules while an older campaign waits for its
 * GM. Only the GM, who alone receives an edit head, gets editing controls,
 * and a draft stays in this browser until the GM saves it.
 *
 * @spec openspec/specs/coop-campaign-sync/spec.md
 * @spec openspec/specs/campaign-authority/spec.md
 * @spec openspec/specs/campaign-presets/spec.md
 */
import { useId, type ReactElement } from 'react';

import type { SharedRulesView } from '@/types/campaign/SharedBattleRules';
import type { SetHouseRules } from '@/types/campaign/SoloCampaign';

import {
  CampaignRulesChoice,
  STALE_RULES_NOTICE,
} from '@/components/gameplay/campaignRules/CampaignRulesChoice';
import { Button } from '@/components/ui';
import {
  reviewHouseRules,
  type IHouseRuleReview,
} from '@/utils/gameplay/houseRules';

import { UNREADABLE_RULES } from './sharedBattleRulesClient';

export interface ISharedBattleRulesPanelProps {
  readonly view?: SharedRulesView;
  readonly loadError: string;
  readonly actionError: string;
  readonly busy: boolean;
  readonly onRefresh: () => void;
  readonly onSave: (command: SetHouseRules) => Promise<boolean>;
  readonly onAcknowledge: () => Promise<boolean>;
}

function awaitingText(count: number): string {
  if (count === 0) return 'Every member has reviewed these rules.';
  return count === 1
    ? '1 member has not reviewed these rules yet.'
    : `${count} members have not reviewed these rules yet.`;
}

function reviewOf(view: SharedRulesView): IHouseRuleReview | undefined {
  try {
    return reviewHouseRules(view.selection);
  } catch {
    return undefined;
  }
}

export function SharedBattleRulesPanel({
  view,
  loadError,
  actionError,
  busy,
  onRefresh,
  onSave,
  onAcknowledge,
}: ISharedBattleRulesPanelProps): ReactElement {
  const headingId = useId();
  const error = actionError || loadError;
  return (
    <section
      aria-labelledby={headingId}
      className="border-border-theme bg-surface-base space-y-3 rounded-lg border p-4"
      data-testid="shared-battle-rules"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2
          id={headingId}
          className="text-text-theme-primary text-base font-semibold"
        >
          Campaign battle rules
        </h2>
        <Button variant="secondary" size="sm" onClick={onRefresh}>
          Refresh rules
        </Button>
      </div>
      {error && (
        <p role="alert" className="text-sm text-red-400">
          {error}
        </p>
      )}
      {view ? (
        <SharedRules
          view={view}
          busy={busy}
          onSave={onSave}
          onAcknowledge={onAcknowledge}
        />
      ) : (
        !error && (
          <p className="text-text-theme-secondary text-sm">
            Loading battle rules…
          </p>
        )
      )}
    </section>
  );
}

function SharedRules({
  view,
  busy,
  onSave,
  onAcknowledge,
}: {
  readonly view: SharedRulesView;
  readonly busy: boolean;
  readonly onSave: (command: SetHouseRules) => Promise<boolean>;
  readonly onAcknowledge: () => Promise<boolean>;
}): ReactElement {
  const review = reviewOf(view);
  if (!review)
    return (
      <p role="alert" className="text-sm text-red-400">
        {UNREADABLE_RULES}
      </p>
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
          Battles already in progress, and their replays, keep their original
          rules. Changes apply to battles launched after the GM saves.
        </p>
      }
      waitingNotice="Waiting for the GM to confirm the battle rules before the next battle launches."
      reviewStatus={
        <ReviewStatus view={view} busy={busy} onAcknowledge={onAcknowledge} />
      }
      staleNotice={STALE_RULES_NOTICE}
    />
  );
}

function ReviewStatus({
  view,
  busy,
  onAcknowledge,
}: {
  readonly view: SharedRulesView;
  readonly busy: boolean;
  readonly onAcknowledge: () => Promise<boolean>;
}): ReactElement {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm">
      {view.reviewed ? (
        <p className="text-text-theme-primary font-medium">
          You reviewed these rules.
        </p>
      ) : (
        view.offerId && (
          <Button
            variant="secondary"
            disabled={busy}
            onClick={() => void onAcknowledge()}
          >
            I have reviewed these rules
          </Button>
        )
      )}
      <p className="text-text-theme-secondary">
        {awaitingText(view.awaitingCount)}
      </p>
    </div>
  );
}
