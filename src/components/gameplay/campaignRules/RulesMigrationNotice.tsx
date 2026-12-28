/**
 * Explains why an older campaign must confirm its future battle rules, or
 * that MekStation v1 was pinned for it. The server says only whether earlier
 * battles differed or could not be identified, never which rule differed, so
 * every concrete difference here is an example, not a finding.
 */
import type { ReactElement } from 'react';

import { CampaignPanel } from '@/components/campaign/CampaignPanel';

import { formatRuleValue, ruleDefinition, ruleKeys } from './ruleDisplay';

export type PendingRuleMigration = 'different' | 'unknown';
export type RuleMigration = PendingRuleMigration | 'equivalent';

export function isPendingMigration(
  migration: RuleMigration | undefined,
): migration is PendingRuleMigration {
  return migration === 'different' || migration === 'unknown';
}

const TITLE = {
  different: 'Earlier battles used different rules',
  unknown: 'Earlier rules could not be identified',
} as const;

const LEAD = {
  different:
    'Earlier battles in this campaign did not match MekStation v1 in at least one way. This version cannot show which rule differed. Future battles need a confirmed choice.',
  unknown:
    'This version cannot tell which rules earlier battles in this campaign used. They may or may not match MekStation v1. Future battles need a confirmed choice.',
} as const;

const CLOSING = {
  different:
    'A campaign can differ in just one of these. Nothing here says which one applied to this campaign.',
  unknown: 'None of these is confirmed for this campaign.',
} as const;

export function PendingRulesExplanation({
  status,
}: {
  readonly status: PendingRuleMigration;
}): ReactElement {
  return (
    <CampaignPanel
      level={3}
      title={TITLE[status]}
      className="!border-warning/60 text-sm"
    >
      <div className="space-y-2">
        <p className="text-text-theme-secondary">{LEAD[status]}</p>
        <p className="text-text-theme-secondary">
          Possible differences include:
        </p>
        <ul className="text-text-theme-secondary list-disc space-y-1 pl-4">
          <li>
            Hull-down without partial cover: older versions added +2 to hit.
            MekStation v1 adds 0.
          </li>
          <li>
            Leg hits on a hull-down BattleMech: older versions did not move
            front leg hits to the center torso or let partial cover absorb leg
            hits. MekStation v1 does both.
          </li>
          <li>
            Pilot wounds: earlier battles may have added 0 instead of +1 per
            wound to ranged attacks.
          </li>
          <li>
            Hull-down in partial cover: earlier battles may have stacked both
            modifiers for +3 instead of replacing the +1 with +2.
          </li>
        </ul>
        <p className="text-text-theme-secondary">{CLOSING[status]}</p>
        <RuleChoiceGuide />
        <p className="text-text-theme-secondary">
          Battles already played keep their original rules.
        </p>
      </div>
    </CampaignPanel>
  );
}

/** The editable choices, read from the rule definitions. */
function RuleChoiceGuide(): ReactElement {
  return (
    <>
      <p className="text-text-theme-secondary">
        You can choose for future battles:
      </p>
      <ul className="text-text-theme-secondary list-disc space-y-1 pl-4">
        {ruleKeys.map((key) => {
          const definition = ruleDefinition(key);
          return (
            <li key={key}>
              {definition.label}:{' '}
              {definition.choices.map(formatRuleValue).join(' or ')}. MekStation
              v1 uses {formatRuleValue(definition.defaultValue)}.{' '}
              {definition.description}
            </li>
          );
        })}
      </ul>
    </>
  );
}

export function PinnedRulesNotice(): ReactElement {
  return (
    <p
      role="note"
      className="border-edge-box bg-surface-raised text-text-theme-secondary rounded-control border p-3 text-sm"
    >
      Earlier battles in this campaign matched MekStation v1, so v1 was pinned
      automatically for future battles.
    </p>
  );
}
