/**
 * Encounter-game persistence pipeline. Per `link-encounters-to-replays`
 * PR 2 (replay-library spec — Filesystem Partition Layout extended with
 * the `encounter/` partition; game-session-management spec — Encounter
 * Game Event Log Persistence ADDED): when an encounter session reaches
 * a terminal state (`endedAt` is set), persist its full event log to
 * `simulation-reports/encounter/<gameId>.jsonl` and append an
 * `IEncounterReplayManifestEntry` to the central replay-index.json.
 *
 * Post-stamping `replaySource: ReplaySource.Encounter` happens at the
 * boundary here (mirrors the persistQuickGame pattern from PR 5 of
 * add-replay-library): events on the wire carry the discriminator
 * without needing every `createGameEvent` callsite to thread it.
 *
 * Note on `encounterMeta`: PR 1's `buildEncounterEntry` in
 * `backfill-scan.ts` reads `GameCreated.payload.encounterMeta` to
 * recover the per-encounter fields when re-scanning the disk. This
 * pipeline writes the manifest entry directly off the input fields
 * (no need to read it back from `encounterMeta`); the encounter meta
 * lives on the GameCreated event because PR 3 of this change stamps
 * it onto the payload at session creation in `EncounterService`.
 * Backfill remains the recovery path for files written before the
 * manifest existed (e.g. rebuilt fresh checkout); the persist path
 * here is the authoritative write.
 */

// Import the type from the deeper module path (not the barrel) so the
// browser bundler doesn't trace `index-reader.ts` / `index-writer.ts`
// (which import `node:fs/promises`) when erasing the type-only import.
// Turbopack's chunking still walks value re-exports in the barrel even
// when the import is `import type`, hence the deep path.

import type { BattleWinner } from '@/lib/battle-session/GameOutcomeCalculator';
import type { IEncounterReplayManifestEntry } from '@/lib/replay-library/types';
import type { ScenarioTemplateType } from '@/types/encounter/EncounterInterfaces';

import {
  replayBvTotal,
  replayCampaignLink,
  replayTurnCount,
} from '@/lib/replay-library/eventMetadata';
import { ReplaySource, type IGameEvent } from '@/types/gameplay';

import { shouldPersistToDisk } from './libraryRoot';
import {
  persistReplay,
  readOpening,
  stampReplaySource,
  winnerOf,
} from './persistReplay';

/** The names and summaries are taken at launch and never follow later renames. */
export interface IPersistEncounterGameInput {
  readonly gameId: string;
  readonly events: readonly IGameEvent[];
  readonly winner: BattleWinner | null;
  readonly encounterId: string;
  readonly encounterName: string;
  readonly templateType: ScenarioTemplateType | null;
  readonly playerForceSummary: string;
  readonly opponentSummary: string;
  /** When the battle ended; the time of writing when omitted. */
  readonly createdAt?: string;
  readonly cwd?: string;
}

export interface IPersistEncounterGameResult {
  readonly persisted: boolean;
  readonly path: string | null;
  readonly manifestEntry: IEncounterReplayManifestEntry | null;
}

/**
 * Build the `IEncounterReplayManifestEntry` from a completed encounter
 * session. Pure — no IO. Exported so the service / route can render an
 * optimistic "saved" UI cell from the same shape that lands in
 * `replay-index.json`, and so the dedup branch in the API route can
 * return the same shape the persist branch would have produced.
 */
export function buildEncounterManifestEntry(
  input: IPersistEncounterGameInput,
): IEncounterReplayManifestEntry {
  const {
    gameId,
    events,
    winner,
    encounterId,
    encounterName,
    templateType,
    playerForceSummary,
    opponentSummary,
  } = input;

  const turns = replayTurnCount(events);
  // Preserve the persistence boundary: malformed events must fail before IO.
  const created = readOpening(events);
  const bvTotal = replayBvTotal(created) ?? null;
  const campaign = replayCampaignLink(created);

  return {
    id: gameId,
    replaySource: ReplaySource.Encounter,
    path: `encounter/${gameId}.jsonl`,
    createdAt: input.createdAt ?? new Date().toISOString(),
    turns,
    winner: winnerOf(winner),
    bvTotal,
    encounterId,
    encounterName,
    templateType,
    playerForceSummary,
    opponentSummary,
    ...(campaign ? { campaign } : {}),
  };
}

/**
 * Persist a completed encounter session to disk + append a manifest
 * entry.
 *
 * Caller MUST guard against double-invocation — the React component /
 * service hook uses a ref+effect or one-shot pattern so this is called
 * exactly once per `endedAt` transition. The API route does an
 * additional dedup check via `readReplayIndex` to defend against hard
 * refresh re-firing the persist effect on the client.
 */
export async function persistEncounterGame(
  input: IPersistEncounterGameInput,
): Promise<IPersistEncounterGameResult> {
  if (!shouldPersistToDisk(input.cwd !== undefined)) {
    return { persisted: false, path: null, manifestEntry: null };
  }

  // Build the manifest entry BEFORE any disk IO (audit 2026-06-09
  // W5.2): the builder reads recorded GameCreated metadata, so a
  // malformed event throws here — with the old write-then-build order
  // that throw landed AFTER the JSONL write, leaving an orphan file the
  // manifest never references.
  const manifestEntry = buildEncounterManifestEntry(input);

  const filePath = await persistReplay(
    manifestEntry,
    stampReplaySource(input.events, ReplaySource.Encounter),
    'encounter',
    input,
  );

  return { persisted: true, path: filePath, manifestEntry };
}
