import type { IReplayEventLine } from '@/components/gameplay/battleLog/replayEventLines';
import type { IGameEvent } from '@/types/gameplay';

import { ReplayEventIcon, ReplayEventText } from './ReplayEventList';

/** The event under the playhead, in the battle log's words. */
export function ReplayCurrentEvent({
  event,
  line,
  index,
  total,
}: {
  readonly event: IGameEvent;
  readonly line: IReplayEventLine;
  readonly index: number;
  readonly total: number;
}): React.ReactElement {
  return (
    <div
      data-testid="replay-current-event"
      data-event-type={event.type}
      className="bg-surface-base border-edge-box rounded-control border p-3"
    >
      <div className="text-text-theme-primary flex items-start gap-2 text-sm leading-5">
        <ReplayEventIcon line={line} />
        <div className="min-w-0 break-words">
          <p>
            <ReplayEventText line={line} signed />
          </p>
          {line.detail && (
            <p className="text-text-theme-secondary mt-1">{line.detail}</p>
          )}
        </div>
      </div>
      <p className="text-text-theme-muted mt-2 flex justify-between text-xs">
        <span>
          Event {index + 1} / {total}
        </span>
        <span>#{event.sequence}</span>
      </p>
    </div>
  );
}
