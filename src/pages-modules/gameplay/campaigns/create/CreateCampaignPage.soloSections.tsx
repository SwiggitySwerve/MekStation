/**
 * Wizard panels for the solo campaign path: the opt-in on
 * the first step, the battle rules beside the ordinary preset, and the
 * review of rules and enrollment problems.
 */
import type { HouseRulesDraft } from '@/types/gameplay/HouseRules';

import { BattleRulesEditor } from '@/components/gameplay/campaignRules/BattleRulesEditor';
import { BattleRulesSummary } from '@/components/gameplay/campaignRules/BattleRulesSummary';
import { reviewDraft } from '@/components/gameplay/campaignRules/ruleDisplay';
import { Card, Checkbox, Notice } from '@/components/ui';

import type { SoloEnrollmentDerivation } from './CreateCampaignPage.soloEnrollment';

export function SoloBattlesChoice({
  enabled,
  onChange,
}: {
  readonly enabled: boolean;
  readonly onChange: (enabled: boolean) => void;
}): React.ReactElement {
  return (
    <Card className="mx-auto mt-4 max-w-3xl" data-testid="solo-battles-choice">
      <Checkbox
        label="Solo Campaign Battles"
        description="Still in development. Opens Solo Operations instead of the ordinary campaign dashboard, with battles against computer-controlled opponents. Needs at least one unit and one pilot. Damage, spent ammunition and pilot wounds carry into later missions. The server keeps this campaign, and only the browser or app that created it can open it."
        checked={enabled}
        onChange={onChange}
        data-testid="solo-battles-toggle"
      />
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
    <div
      className="border-border-theme-subtle bg-surface-base/50 mx-auto mt-4 max-w-3xl rounded-xl border p-4"
      data-testid="solo-battle-rules"
    >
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
    <div className="mx-auto mt-4 max-w-3xl space-y-4">
      {review.ok && (
        <BattleRulesSummary
          title="Solo Battle Rules"
          rules={review.review.recorded}
        />
      )}
      {!derivation.ok && (
        <Notice
          title="Fix these before creating:"
          data-testid="solo-enrollment-issues"
        >
          <ul className="list-disc pl-5">
            {derivation.issues.map((issue) => (
              <li key={issue}>{issue}</li>
            ))}
          </ul>
        </Notice>
      )}
      {submitError && (
        <Notice data-testid="solo-submit-error">
          <p>{submitError}</p>
          <p className="mt-1 text-xs">
            Retrying keeps the same campaign, so nothing is created twice.
          </p>
        </Notice>
      )}
    </div>
  );
}
