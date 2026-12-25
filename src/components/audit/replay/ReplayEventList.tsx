import { memo, useEffect, useId, useMemo, useRef } from 'react';

import type { IReplayEventLine } from '@/components/gameplay/battleLog/replayEventLines';
import type { IFormattedEvent, IGameEvent } from '@/types/gameplay';

import {
  BattleLogRow,
  EVENT_ICON_NAMES,
} from '@/components/gameplay/battleLog/BattleLogRow';
import {
  replayLog,
  type IReplayLogRow,
} from '@/components/gameplay/battleLog/replayLogRows';
import { getIconColor } from '@/components/gameplay/EventLogDisplay.formatters';
import { RollText } from '@/components/gameplay/RollText';
import { AppIcon } from '@/components/ui/AppIcon';
import { LogHeading } from '@/components/ui/Log';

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
            <LogHeading id={heading} className="sticky top-11 z-10">
              {label}
            </LogHeading>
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
  const button = useRef<HTMLElement>(null);
  useEffect(() => {
    if (isCurrent) button.current?.scrollIntoView({ block: 'nearest' });
  }, [isCurrent]);
  return (
    <BattleLogRow
      row={row}
      rowRef={button}
      current={isCurrent}
      onSelect={() => onSelect(row.index)}
      className="scroll-mt-20 scroll-mb-4"
    />
  );
});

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
