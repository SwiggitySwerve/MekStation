import { createReadStream } from 'node:fs';
import path from 'node:path';
import { createInterface } from 'node:readline';

import type { IGameEvent } from '@/types/gameplay';

import {
  replayBvTotal,
  replayTurnCount,
} from '@/lib/replay-library/eventMetadata';

/** The events of a recording, read only; none when it is missing. */
async function* recordedEvents(
  reportsRoot: string,
  recordingPath: string,
): AsyncGenerator<IGameEvent> {
  const absolute = path.resolve(reportsRoot, recordingPath);
  const relative = path.relative(reportsRoot, absolute);
  if (relative.startsWith('..') || path.isAbsolute(relative)) return;
  const stream = createReadStream(absolute, { encoding: 'utf8' });
  const lines = createInterface({ input: stream, crlfDelay: Infinity });
  try {
    for await (const line of lines) {
      if (!line.trim()) continue;
      const event: unknown = JSON.parse(line);
      if (event !== null && typeof event === 'object' && 'type' in event)
        yield event as IGameEvent;
    }
  } finally {
    lines.close();
    stream.destroy();
  }
}

/** The opening of a recording; none when it is missing or damaged. */
export async function readRecordedOpening(
  reportsRoot: string,
  recordingPath: string,
): Promise<IGameEvent | null> {
  try {
    for await (const event of recordedEvents(reportsRoot, recordingPath)) {
      if (event.type === 'game_created') return event;
    }
  } catch {
    // A damaged/unavailable recording cannot establish a historical value.
  }
  return null;
}

/** Read only: missing, unreadable, or unrecorded BV is unknown. */
export async function readRecordedBv(
  reportsRoot: string,
  recordingPath: string,
): Promise<number | null> {
  return (
    replayBvTotal(await readRecordedOpening(reportsRoot, recordingPath)) ?? null
  );
}

/** The turns a recording shows; 0 when it cannot be read to its end. */
export async function readRecordedTurns(
  reportsRoot: string,
  recordingPath: string,
): Promise<number> {
  const events: IGameEvent[] = [];
  try {
    for await (const event of recordedEvents(reportsRoot, recordingPath))
      events.push(event);
  } catch {
    return 0;
  }
  return replayTurnCount(events);
}
