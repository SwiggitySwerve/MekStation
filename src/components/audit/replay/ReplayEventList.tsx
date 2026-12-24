import { memo, useEffect, useId, useMemo, useRef } from 'react';

import type { IFormattedEvent, IGameEvent } from '@/types/gameplay';

import { getIconColor } from '@/components/gameplay/EventLogDisplay.helpers';
import { EVENT_ICON_NAMES } from '@/components/gameplay/EventLogDisplayRow';
import { RollText } from '@/components/gameplay/RollText';
import { tabletopSideColor } from '@/components/gameplay/tabletop/TabletopLabels.headingTag';
import { AppIcon } from '@/components/ui/AppIcon';

import type { IReplayEventLine } from './replayEventLines';

import {
  replayLog,
  type IReplayLogRow,
  type IReplayLogUnit,
} from './replayLogRows';

interface IReplayEventListProps {
  readonly events: readonly IGameEvent[];
  readonly currentIndex: number;
  readonly onSelect: (index: number) => void;
}

/** The whole battle as a short log: one line per action, grouped by turn. */
export function ReplayEventList({
  events,
  currentIndex,
  onSelect,
}: IReplayEventListProps): React.ReactElement {
  const id = useId();
  const turns = useMemo(() => replayLog(events), [events]);
  return (
    <div className="-mx-1 lg:-mx-2">
      {turns.map(({ label, rows }) => {
        const heading = `${id}-${rows[0].first}`;
        return (
          <div key={heading} role="group" aria-labelledby={heading}>
            <h3
              id={heading}
              className="bg-surface-deep text-text-theme-secondary sticky top-11 z-10 px-2 py-1 text-xs font-semibold"
            >
              {label}
            </h3>
            {rows.map((row) => (
              <ReplayLogRow
                key={row.first}
                row={row}
                isCurrent={
                  row.first <= currentIndex && currentIndex <= row.last
                }
                onSelect={onSelect}
              />
            ))}
          </div>
        );
      })}
    </div>
  );
}

const ReplayLogRow = memo(function ReplayLogRow({
  row,
  isCurrent,
  onSelect,
}: {
  readonly row: IReplayLogRow;
  readonly isCurrent: boolean;
  readonly onSelect: (index: number) => void;
}): React.ReactElement {
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (isCurrent) button.current?.scrollIntoView({ block: 'nearest' });
  }, [isCurrent]);
  return (
    <button
      ref={button}
      type="button"
      aria-current={isCurrent || undefined}
      title={row.sentence}
      onClick={() => onSelect(row.index)}
      className={`flex min-h-9 w-full scroll-mt-20 scroll-mb-4 items-center gap-1.5 rounded border-l-2 px-1.5! py-0.5! text-left text-[13px]! leading-4! font-normal! lg:min-h-6 ${
        isCurrent
          ? 'border-accent bg-surface-raised'
          : 'hover:bg-surface-base border-transparent'
      } ${row.muted ? 'text-text-theme-secondary' : 'text-text-theme-primary'}`}
    >
      <ReplayEventIcon icon={row.icon} />{' '}
      <span className="min-w-0 flex-1 break-words">
        {row.actor && <LogUnit unit={row.actor} />} <RollText text={row.text} />
        {row.target && (
          <>
            {' '}
            <span aria-hidden="true">→</span>
            <span className="sr-only">at</span> <LogUnit unit={row.target} />
          </>
        )}
      </span>{' '}
      {row.result && (
        <span className="shrink-0 tabular-nums">{row.result}</span>
      )}
    </button>
  );
});

/** The name and side colour the unit carries on the map. */
function LogUnit({
  unit,
}: {
  readonly unit: IReplayLogUnit;
}): React.ReactElement {
  return (
    <span
      className="font-semibold"
      style={unit.side && { color: tabletopSideColor(unit.side) }}
    >
      {unit.name}
    </span>
  );
}

export function ReplayEventIcon({
  icon,
}: {
  readonly icon: IFormattedEvent['icon'];
}): React.ReactElement {
  return (
    <span className={`shrink-0 ${getIconColor(icon)}`}>
      <AppIcon name={EVENT_ICON_NAMES[icon]} size="inline" aria-hidden="true" />
    </span>
  );
}

export function ReplayEventText({
  line,
}: {
  readonly line: IReplayEventLine;
}): React.ReactElement {
  return (
    <>
      {line.actor && <span className="font-semibold">{line.actor}</span>}{' '}
      <span>
        <RollText text={line.text} />
      </span>
    </>
  );
}
