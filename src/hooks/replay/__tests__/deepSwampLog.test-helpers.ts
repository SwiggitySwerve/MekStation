import { readFileSync } from 'node:fs';
import path from 'node:path';

import type { IGameEvent } from '@/types/gameplay';

/** The events of the committed deep-swamp log, read from disk on each call. */
export function deepSwampLog(): IGameEvent[] {
  return readFileSync(
    path.join(
      process.cwd(),
      'packages/engine/src/lib/events/replay/__fixtures__/legacy-psr-unfixed/deep-swamp-continuation.ndjson',
    ),
    'utf8',
  )
    .split('\n')
    .filter((line) => line.trim().length > 0)
    .map((line) => JSON.parse(line) as IGameEvent);
}
