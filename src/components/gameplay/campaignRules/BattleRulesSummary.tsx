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
  /** A short heading folds the full summary into one row on the map. */
  readonly compactTitle?: string;
  /** Campaign maps show the change count first and keep the version in the disclosure. */
  readonly compactDetail?: 'version' | 'changes';
  /** The campaign page supplies its own control. The map uses BattleAction. */
  readonly renderPageToggle?: (props: {
    label: string;
    icon: 'chevron-up' | 'chevron-down';
    'aria-expanded': boolean;
    'aria-controls': string;
    onClick: () => void;
  }) => ReactElement;
  readonly heading?: 'h2' | 'h3';
  /** Above the full list while it is shown. */
  readonly expandedNote?: ReactNode;
  /**
   * What belongs to these rules: their scope and how to change them. A function
   * is told whether every rule is in view.
   */
  readonly children?: ReactNode | ((allShown: boolean) => ReactNode);
}

export function BattleRulesSummary({
  rules,
  chosen,
  title = 'Battle Rules',
  compactTitle,
  compactDetail = 'version',
  renderPageToggle: pageToggle,
  heading = 'h3',
  expandedNote,
  children,
}: IBattleRulesSummaryProps): ReactElement {
  const [expanded, setExpanded] = useState(false);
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
  const renderPageToggle = compactTitle ? undefined : pageToggle;
  const showChanges = compactTitle && compactDetail === 'changes';
  const readable = record && review?.ok;
  const below =
    typeof children === 'function'
      ? children(!!readable && expanded)
      : children;
  const version = record && (
    <span className="text-xs">
      {formatBaseName(record.baseId, record.baseVersion)}
    </span>
  );
  const headingContent = (
    <>
      {showChanges && (
        <div className="grid size-[44px] place-items-center">
          <AppIcon name="book" />
        </div>
      )}
      <Heading
        className={
          compactTitle
            ? 'flex-1 font-semibold whitespace-nowrap'
            : 'flex-1 font-semibold'
        }
      >
        {compactTitle ?? title}
      </Heading>
      {(!showChanges || !review?.ok) && version}
    </>
  );
  return (
    <BattleSection
      role="region"
      aria-label={title}
      data-testid="battle-rules-summary"
    >
      {((!compactTitle && !renderPageToggle) || !review?.ok) && (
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
          expanded={expanded}
          onToggle={() => setExpanded((open) => !open)}
          inlineHeading={compactTitle && headingContent}
          expandedVersion={showChanges && version}
          expandedNote={expandedNote}
          renderPageToggle={renderPageToggle}
          pageHeading={
            renderPageToggle && (
              <Heading className="text-text-theme-primary text-sm font-semibold">
                {title}
              </Heading>
            )
          }
          changes={review.review.changes}
          chosen={changedRuleLabels(chosen)}
        />
      )}
      {below && <div className="mt-3 space-y-3">{below}</div>}
    </BattleSection>
  );
}

function RecordedRules({
  inlineHeading,
  expandedVersion,
  expandedNote,
  pageHeading,
  renderPageToggle,
  record,
  expanded,
  onToggle,
  changes,
  chosen,
}: {
  readonly inlineHeading?: ReactNode;
  readonly expandedVersion?: ReactNode;
  readonly expandedNote?: ReactNode;
  readonly pageHeading?: ReactNode;
  readonly renderPageToggle?: IBattleRulesSummaryProps['renderPageToggle'];
  readonly record: RecordedHouseRules;
  readonly expanded: boolean;
  readonly onToggle: () => void;
  readonly changes: IHouseRuleReview['changes'];
  /** The names of the other rules this battle changes. */
  readonly chosen: readonly string[];
}): ReactElement {
  const panelId = useId();
  const count = changes.length + chosen.length;
  const changedKeys = new Set(changes.map((change) => change.key));
  const chevron = expanded ? 'chevron-up' : 'chevron-down';
  const toggleLabel = expanded ? 'Hide All Rules' : 'Show All Rules';
  const toggleProps = {
    'aria-expanded': expanded,
    'aria-controls': panelId,
    onClick: onToggle,
  };
  const toggle = renderPageToggle ? (
    renderPageToggle({ label: toggleLabel, icon: chevron, ...toggleProps })
  ) : (
    <BattleAction icon={chevron} label={toggleLabel} {...toggleProps} />
  );
  const changeCount =
    chosen.length === 0
      ? formatChangeCount(changes.length)
      : `${plural(count, 'rule')} changed`;
  return (
    <>
      {pageHeading && (
        <div className="flex flex-wrap items-center justify-between gap-x-4">
          <div className="flex flex-wrap items-baseline gap-x-3">
            {pageHeading}
            <p className="text-text-theme-secondary text-sm">
              {`${changeCount} · ${formatBaseName(record.baseId, record.baseVersion)}`}
            </p>
          </div>
          {toggle}
        </div>
      )}
      {inlineHeading && (
        <BattleRow>
          {inlineHeading}
          {expandedVersion && (
            <div className="text-text-theme-secondary text-xs whitespace-nowrap">
              {count === 0 ? 'Default' : `${count} changed`}
            </div>
          )}
          {toggle}
        </BattleRow>
      )}
      {(!inlineHeading || expanded) && (
        <>
          {expandedVersion}
          {!pageHeading && (
            <p className="text-text-theme-secondary text-sm font-normal">
              {changeCount}
            </p>
          )}
          {count > 0 && (
            <ul aria-label="Changed Rules" className="mt-1 space-y-1">
              {changes.map((change) => (
                <li key={change.key} className={CHANGED_RULE}>
                  {change.label},{' '}
                  <ValueChange from={change.defaultValue} to={change.value} />
                  {/* The full list below says it too, once it is open. */}
                  {pageHeading && !expanded && (
                    <span className="text-text-theme-secondary block">
                      {ruleDefinition(change.key).description}
                    </span>
                  )}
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
      {!inlineHeading && !pageHeading && toggle}
      {expanded && expandedNote}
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
