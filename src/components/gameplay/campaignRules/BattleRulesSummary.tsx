/**
 * Read-only summary of the rules recorded for a battle. It shows the record
 * exactly and never substitutes today's defaults for a missing or bad record.
 */
import { useId, useState, type ReactElement, type ReactNode } from 'react';

import type { IHouseRuleReview } from '@/utils/gameplay/houseRules';

import { CampaignPanel } from '@/components/campaign/CampaignPanel';
import { Button, Notice } from '@/components/ui';
import { AppIcon } from '@/components/ui/AppIcon';
import { changedRuleLabels } from '@/constants/scenario/battleSetupRules';
import {
  recordedHouseRulesSchema,
  type RecordedHouseRules,
} from '@/types/gameplay/HouseRules';
import { plural } from '@/utils/formatting/plural';

import {
  formatBaseName,
  formatChangeCount,
  formatRuleValue,
  reviewDraft,
  ruleDefinition,
  ruleKeys,
} from './ruleDisplay';
import { ValueChange } from './ValueChange';

const CHANGED_RULE =
  'text-text-theme-primary border-accent border-l-2 pl-2 text-sm';

export interface IBattleRulesSummaryProps {
  readonly rules?: RecordedHouseRules;
  /** The battle's own optional and Core rules, by stored id. */
  readonly chosen?: readonly string[];
  readonly title?: string;
  readonly heading?: 'h2' | 'h3';
  /** What belongs to these rules: their scope and how to change them. */
  readonly children?: ReactNode;
}

export function BattleRulesSummary({
  rules,
  chosen,
  title = 'Battle Rules',
  heading = 'h3',
  children,
}: IBattleRulesSummaryProps): ReactElement {
  const parsed =
    rules === undefined ? undefined : recordedHouseRulesSchema.safeParse(rules);
  const record = parsed?.success ? parsed.data : undefined;
  const review = record
    ? reviewDraft({
        baseId: record.baseId,
        baseVersion: record.baseVersion,
        overrides: record.values,
      })
    : undefined;

  return (
    <CampaignPanel
      title={title}
      level={heading === 'h2' ? 2 : 3}
      data-testid="battle-rules-summary"
      actions={
        record && (
          <span className="text-text-theme-muted text-xs">
            {formatBaseName(record.baseId, record.baseVersion)}
          </span>
        )
      }
    >
      {rules === undefined ? (
        <p className="text-text-theme-secondary text-sm">Rules not recorded</p>
      ) : !record || !review?.ok ? (
        <Notice>
          The recorded battle rules could not be read. Nothing was assumed in
          their place.
        </Notice>
      ) : (
        <RecordedRules
          record={record}
          changes={review.review.changes}
          chosen={changedRuleLabels(chosen)}
        />
      )}
      {children && <div className="mt-3 space-y-3">{children}</div>}
    </CampaignPanel>
  );
}

function RecordedRules({
  record,
  changes,
  chosen,
}: {
  readonly record: RecordedHouseRules;
  readonly changes: IHouseRuleReview['changes'];
  /** The names of the other rules this battle changes. */
  readonly chosen: readonly string[];
}): ReactElement {
  const [expanded, setExpanded] = useState(false);
  const panelId = useId();
  const count = changes.length + chosen.length;
  const changedKeys = new Set(changes.map((change) => change.key));
  return (
    <>
      <p className="text-text-theme-secondary text-sm font-medium">
        {chosen.length === 0
          ? formatChangeCount(changes.length)
          : `${plural(count, 'rule')} changed`}
      </p>
      {count > 0 && (
        <ul aria-label="Changed Rules" className="mt-1 space-y-1">
          {changes.map((change) => (
            <li key={change.key} className={CHANGED_RULE}>
              {change.label},{' '}
              <ValueChange from={change.defaultValue} to={change.value} />
            </li>
          ))}
          {chosen.map((label) => (
            <li key={label} className={CHANGED_RULE}>
              {label}
            </li>
          ))}
        </ul>
      )}
      <Button
        type="button"
        variant="ghost"
        className="mt-3"
        aria-expanded={expanded}
        aria-controls={panelId}
        onClick={() => setExpanded((open) => !open)}
        leftIcon={
          <AppIcon
            name={expanded ? 'chevron-down' : 'chevron-right'}
            size="inline"
          />
        }
      >
        {expanded ? 'Hide All Rules' : 'Show All Rules'}
      </Button>
      <ul
        id={panelId}
        hidden={!expanded}
        className="mt-2 grid gap-2 sm:grid-cols-2"
      >
        {ruleKeys.map((key) => {
          const definition = ruleDefinition(key);
          const value = record.values[key];
          const changed = changedKeys.has(key);
          const labelId = `${panelId}-${key}`;
          return (
            <li
              key={key}
              role="group"
              aria-labelledby={labelId}
              className="border-border-theme-subtle rounded border p-3"
            >
              <p
                id={labelId}
                className="text-text-theme-primary text-sm font-medium"
              >
                {definition.label}
              </p>
              <p className="text-text-theme-muted text-xs">
                {definition.description}
              </p>
              <p className="text-text-theme-secondary mt-1 text-xs">
                {`Default ${formatRuleValue(definition.defaultValue)}`}
              </p>
              <p className="text-text-theme-primary text-sm">
                {`Used ${formatRuleValue(value)}`}
              </p>
              <p
                className={`mt-1 text-xs font-medium ${changed ? 'text-accent' : 'text-text-theme-muted'}`}
              >
                {changed ? 'Changed' : 'Unchanged'}
              </p>
            </li>
          );
        })}
      </ul>
    </>
  );
}
