/** Saves a finished quick game: its recording and its entry in the replay index. */

import type { IQuickReplayManifestEntry } from '@/lib/replay-library/types';

import {
  isReplayBvTotal,
  replayBvTotal,
  replayTurnCount,
} from '@/lib/replay-library/eventMetadata';
import { GameSide, ReplaySource, type IGameEvent } from '@/types/gameplay';

import { shouldPersistToDisk } from './libraryRoot';
import {
  persistReplay,
  readOpening,
  stampReplaySource,
  winnerOf,
} from './persistReplay';

/** An empty aiVariant is listed as 'unknown'. */
export interface IPersistQuickGameInput {
  readonly gameId: string;
  readonly events: readonly IGameEvent[];
  readonly winner: 'player' | 'opponent' | 'draw' | null;
  readonly aiVariant: string;
  /** Recorded force total supplied by the completed Quick Game. */
  readonly bvTotal?: number;
  readonly cwd?: string;
}

export interface IPersistQuickGameResult {
  readonly persisted: boolean;
  readonly path: string | null;
  readonly manifestEntry: IQuickReplayManifestEntry | null;
}

/**
 * Build the `IQuickReplayManifestEntry` from a completed quick-game
 * session. Pure — no IO. Exported so the React component can render
 * an optimistic "saved" UI cell from the same shape that lands in
 * `replay-index.json`.
 */
export function buildQuickManifestEntry(
  input: IPersistQuickGameInput,
): IQuickReplayManifestEntry {
  const { gameId, events, winner, aiVariant } = input;
  const created = readOpening(events);

  const turns = replayTurnCount(events);
  const bvTotal = isReplayBvTotal(input.bvTotal)
    ? input.bvTotal
    : (replayBvTotal(created) ?? null);

  return {
    id: gameId,
    replaySource: ReplaySource.Quick,
    path: `quick/${gameId}.jsonl`,
    createdAt: new Date().toISOString(),
    turns,
    winner: winnerOf(winner),
    bvTotal,
    playerSide: GameSide.Player,
    aiVariant: aiVariant.length > 0 ? aiVariant : 'unknown',
  };
}

/**
 * Persist a completed quick game to disk + append a manifest entry.
 *
 * Caller MUST guard against double-invocation — the React component
 * uses a ref+effect pattern so this is called exactly once per
 * `endedAt` transition.
 */
export async function persistQuickGame(
  input: IPersistQuickGameInput,
): Promise<IPersistQuickGameResult> {
  if (!shouldPersistToDisk(input.cwd !== undefined)) {
    return { persisted: false, path: null, manifestEntry: null };
  }

  // Build the manifest entry BEFORE any disk IO (audit 2026-06-09
  // W5.2): the builder reads `game_created.payload.units`, so a
  // malformed event throws here — with the old write-then-build order
  // that throw landed AFTER the JSONL write, leaving an orphan file the
  // manifest never references.
  const manifestEntry = buildQuickManifestEntry(input);

  const filePath = await persistReplay(
    manifestEntry,
    stampReplaySource(input.events, ReplaySource.Quick, input.bvTotal),
    'quick',
    input,
  );

  return { persisted: true, path: filePath, manifestEntry };
}
