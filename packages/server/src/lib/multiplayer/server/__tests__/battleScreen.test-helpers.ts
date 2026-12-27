/** What a player's screen knows of a hosted battle. Not a test file. */

import type { IGameEvent } from '@/types/gameplay';
import type { IServerMessage } from '@/types/multiplayer/Protocol';

import { buildMirrorSession } from '@/lib/multiplayer/mirrorMatchSession';

/** The battle as the frames sent to a player's screen tell it. */
export function screenOf(frames: readonly IServerMessage[]) {
  const events = frames.flatMap((frame) => {
    if (frame.kind === 'Event')
      return [
        { ...(frame.event as IGameEvent), sequence: frame.deliverySequence },
      ];
    return frame.kind === 'ReplayChunk'
      ? frame.events.map((event, index) => ({
          ...(event as IGameEvent),
          sequence: frame.deliverySequences?.[index],
        }))
      : [];
  });
  return buildMirrorSession(events)!;
}
