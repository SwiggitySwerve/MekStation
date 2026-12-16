/**
 * Wizard panels for the solo campaign path: the opt-in on
 * the first step, the battle rules beside the ordinary preset, and the
 * review of rules and enrollment problems.
 *
 * @spec openspec/specs/campaign-presets/spec.md
 */
import { useId } from 'react';

import type { HouseRulesDraft } from '@/types/gameplay/HouseRules';

import { BattleRulesEditor } from '@/components/gameplay/campaignRules/BattleRulesEditor';
import { BattleRulesSummary } from '@/components/gameplay/campaignRules/BattleRulesSummary';
import { reviewDraft } from '@/components/gameplay/campaignRules/ruleDisplay';
import { Card } from '@/components/ui';

import type { SoloEnrollmentDerivation } from './CreateCampaignPage.soloEnrollment';

export function SoloBattlesChoice({
  enabled,
  onChange,
}: {
  readonly enabled: boolean;
  readonly onChange: (enabled: boolean) => void;
}): React.ReactElement {
  const id = useId();
  return (
    <Card className="mx-auto mt-4 max-w-2xl" data-testid="solo-battles-choice">
      <div className="flex min-h-[44px] items-start gap-3">
        <input
          id={id}
          type="checkbox"
          checked={enabled}
          onChange={(event) => onChange(event.target.checked)}
          aria-describedby={`${id}-description`}
          className="accent-accent focus-visible:ring-accent mt-1 h-5 w-5 focus-visible:ring-2 focus-visible:outline-none"
          data-testid="solo-battles-toggle"
        />
        <div>
          <label
            htmlFor={id}
            className="text-text-theme-primary text-sm font-medium"
          >
            Solo campaign battles
          </label>
          <p
            id={`${id}-description`}
            className="text-text-theme-muted mt-1 text-xs"
          >
            Still in development. Opens Solo Operations instead of the ordinary
            campaign dashboard, with battles against computer-controlled
            opponents. Needs at least one unit and one pilot. Damage, spent
            ammunition and pilot wounds carry into later missions. The server
            keeps this campaign, and only the browser or app that created it can
            open it.
          </p>
        </div>
      </div>
    </Card>
  );
}

export function SoloBattleRulesPanel({
  value,
  onChange,
}: {
  readonly value: HouseRulesDraft;
  readonly onChange: (next: HouseRulesDraft) => void;
}): React.ReactElement {
  return (
    <div className="mx-auto mt-6 max-w-4xl" data-testid="solo-battle-rules">
      <p className="text-text-theme-secondary mb-2 text-sm">
        Solo battles use these rules. The defaults need no changes.
      </p>
      <BattleRulesEditor value={value} onChange={onChange} />
    </div>
  );
}

export function SoloReviewPanel({
  battleRules,
  derivation,
  submitError,
}: {
  readonly battleRules: HouseRulesDraft;
  readonly derivation: SoloEnrollmentDerivation;
  readonly submitError: string | null;
}): React.ReactElement {
  const review = reviewDraft(battleRules);
  return (
    <div className="mx-auto mt-4 max-w-2xl space-y-4">
      {review.ok && (
        <BattleRulesSummary
          title="Solo battle rules"
          rules={review.review.recorded}
        />
      )}
      {!derivation.ok && (
        <div
          role="alert"
          className="rounded-lg border border-red-600/30 bg-red-900/20 p-4 text-sm text-red-400"
          data-testid="solo-enrollment-issues"
        >
          <p className="font-medium">Fix these before creating:</p>
          <ul className="mt-1 list-disc pl-5">
            {derivation.issues.map((issue) => (
              <li key={issue}>{issue}</li>
            ))}
          </ul>
        </div>
      )}
      {submitError && (
        <div
          role="alert"
          className="rounded-lg border border-red-600/30 bg-red-900/20 p-4 text-sm text-red-400"
          data-testid="solo-submit-error"
        >
          <p>{submitError}</p>
          <p className="mt-1 text-xs">
            Retrying keeps the same campaign, so nothing is created twice.
          </p>
        </div>
      )}
    </div>
  );
}
