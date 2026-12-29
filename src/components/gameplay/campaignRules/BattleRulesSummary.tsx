/**
 * Read-only summary of the rules recorded for a battle. It shows the record
 * exactly and never substitutes today's defaults for a missing or bad record.
 */
import { useId, useState, type ReactElement, type ReactNode } from 'react';

import type { IHouseRuleReview } from '@/utils/gameplay/houseRules';

import {
  BattleAction,
  BattleRow,
  BattleSection,
} from '@/components/gameplay/compactBattle/BattleWindow';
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
  /** A short heading folds the full summary into the version row on the map. */
  readonly compactTitle?: string;
  readonly heading?: 'h2' | 'h3';
  /** What belongs to these rules: their scope and how to change them. */
  readonly children?: ReactNode;
}

export function BattleRulesSummary({
  rules,
  chosen,
  title = 'Battle Rules',
  compactTitle,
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

  const Heading = heading;
  const headingContent = (
    <>
      <Heading className="flex-1 font-semibold">
        {compactTitle ?? title}
      </Heading>
      {record && (
        <span className="text-xs">
          {formatBaseName(record.baseId, record.baseVersion)}
        </span>
      )}
    </>
  );
  return (
    <BattleSection
      role="region"
      aria-label={title}
      data-testid="battle-rules-summary"
    >
      {(!compactTitle || !review?.ok) && (
        <BattleRow>{headingContent}</BattleRow>
      )}
      {rules === undefined ? (
        <p className="text-text-theme-secondary text-sm">Rules not recorded</p>
      ) : !record || !review?.ok ? (
        <BattleRow role="alert">
          The recorded battle rules could not be read. Nothing was assumed in
          their place.
        </BattleRow>
      ) : (
        <RecordedRules
          record={record}
          inlineHeading={compactTitle && headingContent}
          changes={review.review.changes}
          chosen={changedRuleLabels(chosen)}
        />
      )}
      {children && <div className="mt-3 space-y-3">{children}</div>}
    </BattleSection>
  );
}

function RecordedRules({
  inlineHeading,
  record,
  changes,
  chosen,
}: {
  readonly inlineHeading?: ReactNode;
  readonly record: RecordedHouseRules;
  readonly changes: IHouseRuleReview['changes'];
  /** The names of the other rules this battle changes. */
  readonly chosen: readonly string[];
}): ReactElement {
  const [expanded, setExpanded] = useState(false);
  const panelId = useId();
  const count = changes.length + chosen.length;
  const changedKeys = new Set(changes.map((change) => change.key));
  const toggle = (
    <BattleAction
      icon={expanded ? 'chevron-up' : 'chevron-down'}
      label={expanded ? 'Hide All Rules' : 'Show All Rules'}
      aria-expanded={expanded}
      aria-controls={panelId}
      onClick={() => setExpanded((open) => !open)}
    />
  );
  return (
    <>
      {inlineHeading && (
        <BattleRow>
          {inlineHeading}
          {toggle}
        </BattleRow>
      )}
      {(!inlineHeading || expanded) && (
        <>
          <p className="text-text-theme-secondary text-sm font-normal">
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
        </>
      )}
      {!inlineHeading && toggle}
      <ul
        id={panelId}
        hidden={!expanded}
        className="mt-2 grid gap-x-6 sm:grid-cols-2"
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
              className="border-edge-box border-t py-3"
            >
              <p
                id={labelId}
                className="text-text-theme-primary text-sm font-normal"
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
                className={`mt-1 text-xs font-normal ${changed ? 'text-accent' : 'text-text-theme-muted'}`}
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
