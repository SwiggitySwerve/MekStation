/**
 * A rules draft is private until the owner confirms the exact comparison.
 * A fresh server head invalidates that comparison, but preserves the draft.
 * An older campaign without rules waits for the owner to confirm or edit the
 * proposed MekStation v1 rules; any other unreadable rules stay refused.
 * @spec openspec/specs/campaign-presets/spec.md
 * @spec openspec/specs/campaign-authority/spec.md
 */
import type { ReactElement } from 'react';

import type { SetHouseRules } from '@/types/campaign/SoloCampaign';
import type { ISoloOperationDesk } from '@/types/campaign/SoloOperations';

import { DEFAULT_HOUSE_RULES_DRAFT } from '@/types/gameplay/HouseRules';
import { reviewHouseRules } from '@/utils/gameplay/houseRules';

import { CampaignRulesChoice } from '../campaignRules/CampaignRulesChoice';
import { isPendingMigration } from '../campaignRules/RulesMigrationNotice';

interface ISoloRulesProps {
  readonly desk: ISoloOperationDesk;
  readonly busy: boolean;
  readonly onSave: (command: SetHouseRules) => Promise<boolean>;
}

/** The same proposal the co-op lobby receives for an unresolved campaign. */
const PROPOSED_RULES = reviewHouseRules({
  ...DEFAULT_HOUSE_RULES_DRAFT,
  revision: 1,
});

export function SoloRulesPanel({
  desk,
  busy,
  onSave,
}: ISoloRulesProps): ReactElement {
  const pending = !desk.rules && isPendingMigration(desk.ruleMigration);
  const rules = desk.rules ?? (pending ? PROPOSED_RULES : null);
  if (!rules)
    return (
      <p
        role="alert"
        className="border-border-theme bg-surface-raised rounded-lg border p-4"
      >
        This version cannot read the saved rules for future battles. Existing
        battles and replays still use their original rules. Open the campaign in
        a compatible version to deploy again.
      </p>
    );
  const frozen =
    desk.operation?.kind === 'playing' || desk.operation?.kind === 'ended';
  return (
    <section className="space-y-3" aria-label="Campaign battle rules">
      <CampaignRulesChoice
        rules={rules}
        migration={
          pending || desk.ruleMigration === 'equivalent'
            ? desk.ruleMigration
            : undefined
        }
        head={desk.head}
        busy={busy}
        onSave={onSave}
        scopeNote={
          <p className="text-text-theme-secondary text-sm">
            {frozen ? 'The current battle keeps its original rules. ' : ''}
            Changes apply to battles launched after you save. Replays keep the
            rules used at launch.
          </p>
        }
      />
    </section>
  );
}
