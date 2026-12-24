/**
 * Read-only summary of the rules recorded for a battle. It shows the record
 * exactly and never substitutes today's defaults for a missing or bad record.
 */
import { useId, useState, type ReactElement } from 'react';

import { AppIcon } from '@/components/ui/AppIcon';
import {
  recordedHouseRulesSchema,
  type RecordedHouseRules,
} from '@/types/gameplay/HouseRules';

import {
  formatBaseName,
  formatChangeCount,
  formatRuleValue,
  reviewDraft,
  ruleDefinition,
  ruleKeys,
} from './ruleDisplay';
import { ValueChange } from './ValueChange';

export interface IBattleRulesSummaryProps {
  readonly rules?: RecordedHouseRules;
  readonly title?: string;
  readonly heading?: 'h2' | 'h3';
}

const panelClass =
  'border-border-theme-subtle bg-surface-raised/40 rounded-lg border p-4';

export function BattleRulesSummary({
  rules,
  title = 'Battle rules',
  heading: Heading = 'h3',
}: IBattleRulesSummaryProps): ReactElement {
  const headingId = useId();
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
    <section
      aria-labelledby={headingId}
      className={panelClass}
      data-testid="battle-rules-summary"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <Heading
          id={headingId}
          className="text-text-theme-primary text-sm font-semibold"
        >
          {title}
        </Heading>
        {record && (
          <span className="text-text-theme-muted text-xs">
            {formatBaseName(record.baseId, record.baseVersion)}
          </span>
        )}
      </div>
      {rules === undefined ? (
        <p className="text-text-theme-secondary mt-2 text-sm">
          Rules not recorded
        </p>
      ) : !record || !review?.ok ? (
        <p role="alert" className="mt-2 text-sm text-red-400">
          The recorded battle rules could not be read. Nothing was assumed in
          their place.
        </p>
      ) : (
        <RecordedRules record={record} changes={review.review.changes} />
      )}
    </section>
  );
}

function RecordedRules({
  record,
  changes,
}: {
  readonly record: RecordedHouseRules;
  readonly changes: readonly {
    key: string;
    label: string;
    defaultValue: unknown;
    value: unknown;
  }[];
}): ReactElement {
  const [expanded, setExpanded] = useState(false);
  const panelId = useId();
  const changedKeys = new Set(changes.map((change) => change.key));
  return (
    <>
      <p className="text-text-theme-secondary mt-2 text-sm font-medium">
        {formatChangeCount(changes.length)}
      </p>
      {changes.length > 0 && (
        <ul aria-label="Changed rules" className="mt-1 space-y-1">
          {changes.map((change) => (
            <li
              key={change.key}
              className="text-text-theme-primary border-accent border-l-2 pl-2 text-sm"
            >
              {change.label},{' '}
              <ValueChange from={change.defaultValue} to={change.value} />
            </li>
          ))}
        </ul>
      )}
      <button
        type="button"
        aria-expanded={expanded}
        aria-controls={panelId}
        onClick={() => setExpanded((open) => !open)}
        className="text-text-theme-secondary hover:text-text-theme-primary focus-visible:ring-text-theme-primary mt-3 inline-flex min-h-[44px] items-center gap-2 rounded px-2 text-sm underline-offset-2 hover:underline focus-visible:ring-2 focus-visible:outline-none"
      >
        <AppIcon
          name={expanded ? 'chevron-down' : 'chevron-right'}
          size="inline"
        />
        {expanded ? 'Hide all rules' : 'Show all rules'}
      </button>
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
