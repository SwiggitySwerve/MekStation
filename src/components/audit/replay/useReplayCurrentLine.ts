/** @spec openspec/changes/version-battle-turn-sequence/specs/replay-library/spec.md */
import { useMemo } from 'react';

import type { IGameEvent } from '@/types/gameplay';

import {
  replayEventLine,
  replayUnitNames,
  type IReplayEventLine,
} from './replayEventLines';

/** The sentence for the event under the playhead. */
export function useReplayCurrentLine(
  events: readonly IGameEvent[],
  index: number,
): IReplayEventLine | null {
  const names = useMemo(() => replayUnitNames(events), [events]);
  return useMemo(
    () => (events[index] ? replayEventLine(events, index, names) : null),
    [events, index, names],
  );
}
