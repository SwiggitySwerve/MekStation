import React, { useCallback, useEffect, useRef, useState } from 'react';

import { AppIcon } from '@/components/ui/AppIcon';

import type { IRailUnit } from './TacticalTurnRail.types';

import { useBattleSurface } from '../compactBattle/BattleSurface';
import { BattleRow } from '../compactBattle/BattleWindow';
import {
  FORCE_LABEL_CLASS,
  FORCE_RULE_CLASS,
  STATUS_AVAILABILITY,
  type ForceTone,
} from './TacticalTurnRail.tokens';

/** Minimum edge cue width; focus and auto-scroll keep cells clear of it. */
const EDGE_CUE_PX = 24;
/** Half the `gap-1` between columns, so a cue ends mid-gap. */
const HALF_GAP_PX = 2;

interface IOverflowCount {
  readonly before: number;
  readonly after: number;
  /** Cue widths in px, wide enough to cover every hidden cell in view. */
  readonly beforeWidth: number;
  readonly afterWidth: number;
  /** Indexes of cells covered by a cue; they take no pointer input. */
  readonly covered: readonly number[];
}

const NO_OVERFLOW: IOverflowCount = {
  before: 0,
  after: 0,
  beforeWidth: 0,
  afterWidth: 0,
  covered: [],
};

/**
 * Count cells that reach into either edge cue zone, and size each opaque cue
 * to cover them whole. A partial column is hidden rather than shown as
 * clipped letters beside the count; focus scrolling reveals it in full.
 */
function measureOverflow(container: HTMLElement): IOverflowCount {
  if (container.scrollWidth <= container.clientWidth + 1) return NO_OVERFLOW;
  const bounds = container.getBoundingClientRect();
  const cells = Array.from(container.children).map((item) =>
    item.getBoundingClientRect(),
  );
  // Only a side whose content is actually clipped gets a cue; the list's
  // inner padding must not count the first column as hidden at the start.
  const clippedBefore = cells.some((cell) => cell.left < bounds.left - 0.5);
  const clippedAfter = cells.some((cell) => cell.right > bounds.right + 0.5);
  let before = 0;
  let after = 0;
  let coverTo = bounds.left;
  let coverFrom = bounds.right;
  const covered: number[] = [];
  cells.forEach((cell, index) => {
    if (clippedBefore && cell.left < bounds.left + EDGE_CUE_PX) {
      before += 1;
      coverTo = Math.max(coverTo, cell.right + HALF_GAP_PX);
      covered.push(index);
    } else if (clippedAfter && cell.right > bounds.right - EDGE_CUE_PX) {
      after += 1;
      coverFrom = Math.min(coverFrom, cell.left - HALF_GAP_PX);
      covered.push(index);
    }
  });
  const width = (span: number): number =>
    Math.round(Math.max(EDGE_CUE_PX, span));
  return {
    before,
    after,
    beforeWidth: before > 0 ? width(coverTo - bounds.left) : 0,
    afterWidth: after > 0 ? width(bounds.right - coverFrom) : 0,
    covered,
  };
}

/**
 * A tap on a cue falls through the covered cells to the scroller. Scroll the
 * nearest hidden column clear of the cue instead of selecting it unseen.
 */
function revealUnderCue(
  container: HTMLElement,
  overflow: IOverflowCount,
  clientX: number,
): void {
  const bounds = container.getBoundingClientRect();
  const onBefore =
    overflow.before > 0 && clientX < bounds.left + overflow.beforeWidth;
  const onAfter =
    overflow.after > 0 && clientX > bounds.right - overflow.afterWidth;
  if (!onBefore && !onAfter) return;
  const cells = overflow.covered
    .map((index) => container.children[index]?.getBoundingClientRect())
    .filter((cell): cell is DOMRect => cell !== undefined);
  if (onBefore) {
    const nearest = Math.max(
      ...cells
        .filter((cell) => cell.left < bounds.left + EDGE_CUE_PX)
        .map((cell) => cell.left),
    );
    container.scrollLeft = Math.max(
      0,
      container.scrollLeft + nearest - bounds.left - EDGE_CUE_PX,
    );
  } else {
    const nearest = Math.min(
      ...cells
        .filter((cell) => cell.right > bounds.right - EDGE_CUE_PX)
        .map((cell) => cell.right),
    );
    container.scrollLeft += nearest - bounds.right + EDGE_CUE_PX;
  }
}

function EdgeCue({
  side,
  count,
  width,
  testId,
}: {
  readonly side: 'before' | 'after';
  readonly count: number;
  readonly width: number;
  readonly testId: string;
}): React.ReactElement {
  const after = side === 'after';
  // Opaque, so a partly scrolled column never shows clipped letters. Pointer
  // events pass through the cue and the covered cells to the scroller, so
  // swipes still scroll and a tap reveals rather than selects.
  return (
    <span
      className={`text-tactical-text-secondary pointer-events-none absolute inset-y-0 flex items-center bg-transparent text-xs leading-none font-semibold tabular-nums ${
        after ? 'right-0 justify-start pl-0.5' : 'left-0 justify-end pr-0.5'
      }`}
      style={{ width }}
      data-testid={testId}
      aria-hidden="true"
    >
      +{count}
    </span>
  );
}

interface ForceGroupProps {
  /** Names the group's test ids: a tone, or the side in a free-for-all. */
  readonly id: string;
  readonly tone: ForceTone;
  /** Sets `--side-color` for a third side or later. */
  readonly colorClass?: string;
  /** A short third line under the count. */
  readonly note?: string;
  readonly label: string;
  readonly units: readonly IRailUnit[];
  readonly morale?: React.ReactNode;
  readonly side?: IRailUnit['side'];
  readonly renderUnit: (unit: IRailUnit) => React.ReactNode;
}

export function ForceGroup(props: ForceGroupProps): React.ReactElement {
  const { id, tone, colorClass = '', note, label, units, renderUnit } = props;
  const surface = useBattleSurface();
  const [all, setAll] = useState(false);
  const inBattle = !!surface;
  const pending = units.filter(
    ({ status }) => status === 'active' || status === 'upcoming',
  );
  const foldable =
    inBattle && units.length > 1 && pending.length < units.length;
  const visible = foldable && !all ? pending : units;
  const shown = surface?.panel === 'roster';
  useEffect(() => {
    if (!shown) setAll(false);
  }, [shown]);
  const terminalCount = (status: IRailUnit['status']): number =>
    units.filter((unit) => unit.status === status).length;
  const eliminatedCount = terminalCount('destroyed');
  const withdrawnCount = terminalCount('withdrawn');
  const capturedCount = terminalCount('captured');
  const operationalCount =
    units.length - eliminatedCount - withdrawnCount - capturedCount;
  const labelId = `rail-force-${id}-label`;

  const remaining = units.filter(
    (unit) => STATUS_AVAILABILITY[unit.status] === 'available',
  ).length;
  const summary = [
    `${remaining} available`,
    `${operationalCount} operational`,
    eliminatedCount > 0 && `${eliminatedCount} eliminated`,
    withdrawnCount > 0 && `${withdrawnCount} withdrawn`,
    capturedCount > 0 && `${capturedCount} captured`,
  ]
    .filter(Boolean)
    .join(' · ');
  const list = useRef<HTMLDivElement>(null);
  const [overflow, setOverflow] = useState<IOverflowCount>(NO_OVERFLOW);
  const lastMeasurement = useRef(NO_OVERFLOW);
  const remeasure = useCallback(() => {
    const container = list.current;
    if (!container) return;
    const next = measureOverflow(container);
    // A log append can rebuild the unit list without changing the rail.
    // Avoid scheduling another React commit for an identical measurement.
    const prev = lastMeasurement.current;
    if (
      prev === next ||
      (prev.before === next.before &&
        prev.after === next.after &&
        prev.beforeWidth === next.beforeWidth &&
        prev.afterWidth === next.afterWidth &&
        prev.covered.join() === next.covered.join())
    )
      return;
    lastMeasurement.current = next;
    setOverflow(next);
  }, []);
  useEffect(() => {
    const container = list.current;
    if (!container) return;
    remeasure();
    container.addEventListener('scroll', remeasure, { passive: true });
    const observer = new ResizeObserver(remeasure);
    observer.observe(container);
    return () => {
      container.removeEventListener('scroll', remeasure);
      observer.disconnect();
    };
  }, [remeasure, visible.length]);
  const hiddenCount = overflow.before + overflow.after;
  const overflowId = `rail-force-${id}-overflow`;
  const activeId = units.find((unit) => unit.status === 'active')?.id;
  useEffect(() => {
    // Only move this force's scroller. Changing turns must never pan the map
    // or jump the page, and manual scrolling lasts until the next activation.
    const container = list.current;
    const active = container?.querySelector('[aria-current="true"]');
    if (!container || !active) return;
    const bounds = container.getBoundingClientRect();
    const cell = active.getBoundingClientRect();
    if (cell.left < bounds.left + EDGE_CUE_PX)
      container.scrollLeft += cell.left - bounds.left - EDGE_CUE_PX;
    else if (cell.right > bounds.right - EDGE_CUE_PX)
      container.scrollLeft += cell.right - bounds.right + EDGE_CUE_PX;
  }, [activeId]);

  return (
    <section
      className={`grid min-h-0 min-w-0 items-center overflow-hidden ${colorClass} ${tone === 'unassigned' ? 'grid-cols-[5.5rem_minmax(0,1fr)]' : 'grid-cols-[4.5rem_minmax(0,1fr)]'}`}
      data-testid={`rail-force-${id}`}
      data-operational-count={operationalCount}
      data-eliminated-count={eliminatedCount}
      data-withdrawn-count={withdrawnCount}
      aria-labelledby={labelId}
    >
      <div
        className={`flex min-h-0 flex-col justify-center border-l-2 px-2 ${FORCE_RULE_CLASS[tone]}`}
      >
        <span
          id={labelId}
          className={`text-xs leading-tight font-semibold tracking-[0.05em] uppercase ${FORCE_LABEL_CLASS[tone]}`}
          data-testid={`rail-force-${id}-label`}
        >
          <span aria-hidden="true">{label.replace(/ Force$/, '')}</span>
          <span className="sr-only">{label}</span>
        </span>
        <span
          className="text-tactical-text-secondary text-xs leading-tight whitespace-nowrap tabular-nums"
          title={summary}
        >
          {/* "N left" says what the number counts; a bare "0/2" beside
              checked cells read as a score. */}
          <span aria-hidden="true" data-testid={`rail-force-${id}-count`}>
            {remaining} left
          </span>
          <span className="sr-only">{summary}</span>
        </span>
        {note && (
          <span className="text-tactical-text-strong text-xs leading-tight font-semibold">
            {note}
          </span>
        )}
      </div>
      {inBattle && units.length !== 1 && (
        <BattleRow data-force-heading="" data-side={props.side}>
          {foldable ? (
            <button
              type="button"
              aria-expanded={all}
              aria-controls={labelId + '-units'}
              onClick={() => setAll(!all)}
              title={summary}
            >
              {label.replace(/ Force$/, '')} {units.length}{' '}
              <AppIcon
                name={all ? 'chevron-up' : 'chevron-down'}
                size="inline"
              />
            </button>
          ) : (
            <span>{label.replace(/ Force$/, '')}</span>
          )}
          {props.morale}
        </BattleRow>
      )}
      {/* Edge cues overlay the scroller so they never add height or scroll. */}
      <div
        id={labelId + '-units'}
        hidden={foldable && !visible.length}
        className="relative min-h-0 min-w-0"
      >
        <div
          ref={list}
          // Touch screens keep one 44px-high row. Fit up to three columns
          // into a narrow tablet strip before offering horizontal scrolling.
          // Padding leaves room for selection and keyboard focus outlines.
          className={`relative grid min-w-0 scroll-px-6 [scrollbar-width:thin] auto-cols-[5.25rem] grid-flow-col content-center gap-1 overflow-x-auto overflow-y-hidden p-1 ${units.length > 2 ? 'grid-rows-2 pointer-coarse:auto-cols-[clamp(3.5rem,calc((100%_-_0.5rem)/3),5.25rem)] pointer-coarse:grid-rows-1' : 'grid-rows-1'}`}
          data-testid={`rail-force-${id}-list`}
          role="list"
          aria-labelledby={labelId}
          aria-describedby={hiddenCount > 0 ? overflowId : undefined}
          onClick={(event) => {
            // Taps on visible cells reach their buttons; only the bare
            // scroller, which sits under the cues, reveals hidden columns.
            if (event.target === event.currentTarget)
              revealUnderCue(event.currentTarget, overflow, event.clientX);
          }}
        >
          {units.length === 0 && (
            <span
              role="listitem"
              className="text-tactical-text-muted px-1 text-xs whitespace-nowrap"
            >
              No units
            </span>
          )}
          {visible.map((unit, index) => {
            // Covered cells ignore pointers so a tap on the opaque cue never
            // selects a unit the user cannot see. They stay focusable, and
            // focus scrolling (scroll-px-6) brings them out from the cue.
            const underCue = overflow.covered.includes(index);
            return (
              <div
                key={unit.id}
                role="listitem"
                className={`min-w-0 ${underCue ? 'pointer-events-none' : ''}`}
                data-under-cue={underCue ? 'true' : undefined}
              >
                {renderUnit(unit)}
              </div>
            );
          })}
        </div>
        {(!inBattle || units.length === 1) && props.morale}
        {overflow.before > 0 && (
          <EdgeCue
            side="before"
            count={overflow.before}
            width={overflow.beforeWidth}
            testId={`rail-force-${id}-more-before`}
          />
        )}
        {overflow.after > 0 && (
          <EdgeCue
            side="after"
            count={overflow.after}
            width={overflow.afterWidth}
            testId={`rail-force-${id}-more-after`}
          />
        )}
        {hiddenCount > 0 && (
          <span id={overflowId} className="sr-only">
            {`${hiddenCount} more unit${hiddenCount === 1 ? '' : 's'} out of view. Scroll the list to reach them.`}
          </span>
        )}
      </div>
    </section>
  );
}
