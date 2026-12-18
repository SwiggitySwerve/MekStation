import type { UseSharedReplayPlayerReturn } from '@/hooks/replay';
import type { IBaseEvent } from '@/types/events';

export type ReplayViewTab = 'timeline' | 'events';

export type ReplayTransport = Pick<
  UseSharedReplayPlayerReturn,
  | 'playbackState'
  | 'speed'
  | 'currentSequence'
  | 'currentIndex'
  | 'totalEvents'
  | 'progress'
  | 'markers'
  | 'play'
  | 'pause'
  | 'stop'
  | 'stepForward'
  | 'stepBackward'
  | 'jumpToIndex'
  | 'seek'
>;

export type ReplayProjection = ReplayTransport &
  Pick<UseSharedReplayPlayerReturn, 'jumpToEvent' | 'setSpeed'> & {
    readonly currentEvent: IBaseEvent | null;
  };
