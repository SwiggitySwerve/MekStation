import type { IReplayManifestEntry } from '@/lib/replay-library/types';

import { stampReplayBvTotal } from '@/lib/replay-library/eventMetadata';
import { GameSide, ReplaySource, type IGameEvent } from '@/types/gameplay';
import { ALL_GAME_SIDES } from '@/utils/gameplay/battleSides';

import { replayLibraryRoot } from './libraryRoot';

/** The `game_created` event; one without a payload object fails before any disk write. */
export function readOpening(
  events: readonly IGameEvent[],
): IGameEvent | undefined {
  const created = events.find((event) => event.type === 'game_created');
  if (
    created &&
    (created.payload === null || typeof created.payload !== 'object')
  ) {
    throw new Error('GameCreated payload must be an object');
  }
  return created;
}

/** The side that won; a draw or no winner is null. */
export function winnerOf(winner: string | null): GameSide | null {
  return ALL_GAME_SIDES.find((side) => `${side}` === winner) ?? null;
}

/** Gives an event without a source this one, and the recorded total when there is one. */
export function stampReplaySource(
  events: readonly IGameEvent[],
  source: ReplaySource,
  bvTotal?: number,
): readonly IGameEvent[] {
  return events.map((event) =>
    stampReplayBvTotal(
      event.replaySource === undefined
        ? { ...event, replaySource: source }
        : event,
      bvTotal,
    ),
  );
}

/** Writes the recording, then its index entry. Returns the recording's path. */
export async function persistReplay(
  manifestEntry: IReplayManifestEntry,
  events: readonly IGameEvent[],
  partition: 'quick' | 'encounter',
  { gameId, cwd }: { readonly gameId: string; readonly cwd?: string },
): Promise<string> {
  // Lazy-import the Node-only modules so the browser bundle never
  // pulls them in. `await import` returns the module namespace; the
  // bundler tree-shakes the dynamic-import branch when statically
  // confident the runtime is browser.
  const path = await import('node:path');
  // Deep import (not the barrel) so the static-trace path in the
  // browser bundler never sees `node:fs/promises`. The dynamic
  // `await import` is sufficient on its own only when the bundler
  // skips the barrel; since Turbopack walks value re-exports through
  // the barrel statically, we go directly to the source.
  const { appendManifestEntry } =
    await import('@/lib/replay-library/index-writer');
  const { writeEventLog } =
    await import('@/lib/simulation-files/eventLogPersistence');

  const partitionDir = path.resolve(
    replayLibraryRoot(cwd),
    'simulation-reports',
    partition,
  );
  const filePath = await writeEventLog(gameId, events, partitionDir);

  await appendManifestEntry(manifestEntry, { cwd });

  return filePath;
}
