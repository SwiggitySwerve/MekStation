/**
 * Unit Info Banner stat cells
 *
 * The readout cells used by UnitInfoBanner: a value-only cell, the combined
 * walk / run / jump movement cell, and the budget cell with its fill bar.
 */

import React, { useId } from 'react';

import workbenchStyles from '../CustomizerWorkbench.module.css';
import {
  getBudgetFill,
  STAT_STATUS_FILL_COLOR,
  STAT_STATUS_TEXT_CLASS,
  type StatStatus,
} from './unitStatStatus';

// =============================================================================
// Styles
// =============================================================================

const styles = {
  /** Labels, caps and captions share a 12px minimum, legible at phone size. */
  label:
    'text-xs leading-[14px] font-medium text-text-theme-secondary uppercase tracking-wide',
  /**
   * One value size for every metric, budget or not. Phones use 18px, and
   * 16px on 360px-class screens so the weight pair ("107.0 / 100.0 t") still
   * fits beside the status chip.
   */
  value: 'text-base leading-6 font-bold max-md:min-[381px]:text-lg! sm:text-lg',
  status: STAT_STATUS_TEXT_CLASS,
  muted: 'text-[13px] text-text-theme-secondary',
  /**
   * Word after a number ("22 dissipation", "3 walk"): full words in 13px
   * regular secondary text on the value line, the same size as the "t" after
   * a tonnage, so the tracked-caps label above stands alone and the strip
   * keeps one height.
   */
  qualifier:
    'ml-1 text-[13px] leading-[14px] font-normal text-text-theme-secondary whitespace-nowrap',
  box: 'flex min-w-0 flex-col items-center gap-0.5 text-center tabular-nums',
} as const;

function statTestId(label: string): string {
  const normalized = label
    .toLowerCase()
    .replace(/\+/g, 'plus')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  return `unit-info-stat-${normalized}`;
}

// =============================================================================
// Stat Box Components
// =============================================================================

interface SimpleStatProps {
  label: string;
  value: number | string;
  status?: StatStatus;
  title?: string;
}

/** Value-only readout; a bar-height spacer keeps it level with budget stats. */
export function SimpleStat({
  label,
  value,
  status = 'normal',
  title,
}: SimpleStatProps): React.ReactElement {
  return (
    <div
      className={styles.box}
      data-testid={statTestId(label)}
      data-status={status !== 'normal' ? status : undefined}
      title={title}
    >
      <span className={styles.label}>{label}</span>
      <span className="flex flex-col items-stretch gap-[3px]">
        <span
          className={`${styles.value} ${workbenchStyles.budgetValue} ${styles.status[status]}`}
        >
          {value}
        </span>
        <span aria-hidden="true" className="block h-[3px]" />
      </span>
    </div>
  );
}

interface MovementStatProps {
  walk: number;
  run: number;
  /** Top run speed with a movement enhancement, when above `run`. */
  runPlus?: number;
  jump: number;
  /** A winged 'Mech's jump jets, which jump less far than `jump`. */
  jumpJets?: number;
}

const slash = <span className={`${styles.muted} font-normal`}>/</span>;

/** A number's qualifier word; wide screens only. */
function Qualifier({ word }: { word: string }): React.ReactElement {
  return (
    <span
      aria-hidden="true"
      data-stat-qualifier
      className={`${styles.qualifier} max-xl:hidden`}
    >
      {word}
    </span>
  );
}

/**
 * Walk, run and jump as one cell ("3 / 5 / 0", "3 walk / 5 run / 0 jump"
 * where there is room), so the strip reads as one row of evenly spaced
 * cells. Each part keeps its own test id.
 */
export function MovementStat({
  walk,
  run,
  runPlus,
  jump,
  jumpJets,
}: MovementStatProps): React.ReactElement {
  const jets =
    jumpJets === undefined
      ? ''
      : `${jumpJets} ${jumpJets === 1 ? 'Jet' : 'Jets'}`;
  const label = `Movement: walk ${walk}, run ${run}${
    runPlus ? ` (${runPlus} with enhancement)` : ''
  }, jump ${jump} MP${jets && ` from ${jets.toLowerCase()} and a partial wing`}`;
  return (
    <div
      className={styles.box}
      data-testid="unit-info-stat-movement"
      role="group"
      aria-label={label}
      title={label}
    >
      <span className={styles.label}>Movement</span>
      <span className="flex flex-col items-stretch gap-[3px]">
        <span
          aria-hidden="true"
          className={`${styles.value} ${workbenchStyles.budgetValue} ${styles.status.normal} flex items-baseline justify-center gap-1.5`}
        >
          <span>
            <span data-testid="unit-info-stat-walk">{walk}</span>
            <Qualifier word="walk" />
          </span>
          {slash}
          <span>
            <span data-testid="unit-info-stat-run">
              {run}
              {runPlus ? (
                <span
                  data-testid="unit-info-stat-run-plus"
                  className={`${styles.muted} ml-0.5 font-normal`}
                >
                  ({runPlus})
                </span>
              ) : null}
            </span>
            <Qualifier word="run" />
          </span>
          {slash}
          <span>
            <span data-testid="unit-info-stat-jump">
              {jump}
              {jets ? (
                <span className={`${styles.muted} ml-0.5 font-normal`}>
                  {' '}
                  ({jets})
                </span>
              ) : null}
            </span>
            <Qualifier word="jump" />
          </span>
        </span>
        <span aria-hidden="true" className="block h-[3px]" />
      </span>
    </div>
  );
}

interface BudgetStatBaseProps {
  label: string;
  max: number;
  /** Display text for the current value. */
  format?: (value: number) => string;
  /** Display text for the maximum; defaults to `format`. */
  formatMax?: (value: number) => string;
  unit?: string;
  status?: StatStatus;
  /** Hover/focus explanation; also makes the readout focusable. */
  title?: string;
  /**
   * Full word naming the cap ("dissipation"), shown after it where there is
   * room; the label above names the current value.
   */
  maxQualifier?: string;
  /** Phone: show only when all readouts are expanded. */
  phoneDetail?: boolean;
}

/** A value that can be missing carries the text its `unitStatStatus` readout chose. */
type BudgetStatProps = BudgetStatBaseProps &
  (
    | { current: number; unavailableText?: never }
    | { current: number | undefined; unavailableText: string }
  );

/** Primary budget readout: value against its cap with a state-colored fill bar. */
export function BudgetStat({
  label,
  current,
  max,
  format = String,
  formatMax = format,
  unavailableText,
  unit = '',
  status = 'normal',
  title,
  maxQualifier,
  phoneDetail = false,
}: BudgetStatProps): React.ReactElement {
  const tooltipId = useId();
  const currentText =
    current === undefined ? (unavailableText ?? '') : format(current);
  const maxText = `${formatMax(max)}${unit ? ` ${unit}` : ''}`;
  const fillWidth =
    current === undefined ? 0 : getBudgetFill(current, max) * 100;
  return (
    <div
      className={`${styles.box} ${workbenchStyles.budgetStat} ${title ? workbenchStyles.explainedStat : ''}`}
      data-testid={statTestId(label)}
      data-status={status}
      data-phone-detail={phoneDetail || undefined}
      title={title}
      role={title ? 'group' : undefined}
      aria-label={
        title ? `${label}: ${currentText} / ${maxText}. ${title}` : undefined
      }
      aria-describedby={title ? tooltipId : undefined}
      tabIndex={title ? 0 : undefined}
    >
      <span className={styles.label}>{label}</span>
      <span className="flex flex-col items-stretch gap-[3px]">
        <span className="flex items-baseline justify-center gap-0.5">
          <span
            className={`${styles.value} ${workbenchStyles.budgetValue} ${styles.status[status]}`}
          >
            {currentText}
          </span>
          <span className={styles.muted}> / </span>
          <span className={styles.muted}>{maxText}</span>
          {maxQualifier && <Qualifier word={maxQualifier} />}
        </span>
        <span aria-hidden="true" className={workbenchStyles.budgetTrack}>
          <span
            className={workbenchStyles.budgetFill}
            data-status={status}
            style={{
              width: `${fillWidth}%`,
              background: STAT_STATUS_FILL_COLOR[status],
            }}
          />
        </span>
      </span>
      {title && (
        <span
          id={tooltipId}
          role="tooltip"
          className={workbenchStyles.statTooltip}
        >
          {title}
        </span>
      )}
    </div>
  );
}
