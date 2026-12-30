import { memo, useEffect, useId, useMemo, useRef } from 'react';

import type { IReplayEventLine } from '@/components/gameplay/battleLog/replayEventLines';
import type { IGameEvent } from '@/types/gameplay';

import {
  BattleLogRow,
  EVENT_ICON_NAMES,
} from '@/components/gameplay/battleLog/BattleLogRow';
import {
  BattleLogWords,
  openingSign,
} from '@/components/gameplay/battleLog/BattleLogWords';
import {
  replayLog,
  type IReplayLogRow,
} from '@/components/gameplay/battleLog/replayLogRows';
import { getIconColor } from '@/components/gameplay/EventLogDisplay.formatters';
import { AppIcon } from '@/components/ui/AppIcon';
import { LogHeading, LogSign } from '@/components/ui/Log';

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

/** The icon ahead of one event, the same as its row has in the log. */
export function ReplayEventIcon({
  line,
}: {
  readonly line: IReplayEventLine;
}): React.ReactElement {
  const sign = openingSign(line.text);
  return (
    <span
      className={`shrink-0 ${sign?.className ?? getIconColor(line.icon)}`}
      title={sign?.word}
    >
      <AppIcon
        name={sign?.icon ?? EVENT_ICON_NAMES[line.icon]}
        size="inline"
        aria-hidden="true"
      />
    </span>
  );
}

/** One event's sentence with the log's icons for its words. */
export function ReplayEventText({
  line,
  signed = false,
}: {
  readonly line: IReplayEventLine;
  /** `ReplayEventIcon` stands ahead, so keep the log's visible captions. */
  readonly signed?: boolean;
}): React.ReactElement {
  const sign = openingSign(line.text);
  return (
    <>
      {line.actor && <span className="font-semibold">{line.actor}</span>}{' '}
      {/* Keep the result signs together. A truncated inline line can clip
          individual SVGs after a jump to the final event. */}
      <span
        className={
          sign?.icon === 'game-over'
            ? 'inline-flex items-center gap-1 align-middle'
            : undefined
        }
      >
        {sign &&
          (signed ? (
            <span className={sign.caption ? undefined : 'sr-only'}>
              {sign.word}
            </span>
          ) : (
            <LogSign {...sign} title={sign.word} />
          ))}
        {sign && ' '}
        <BattleLogWords text={sign ? sign.rest : line.text} />
      </span>
    </>
  );
}
