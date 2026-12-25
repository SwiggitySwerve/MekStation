/**
 * Replay manifest types — discriminated union covering every replay source
 * the engine produces. Per add-replay-library (replay-library spec —
 * IReplayManifestEntry Discriminated Union): one entry shape per
 * `ReplaySource` so the central `simulation-reports/replay-index.json`
 * can be filtered, narrowed, and rendered with source-specific metadata.
 *
 * Council #4 ruled an enum-discriminated union (Option C hybrid) over a
 * flat shape with optional fields because TypeScript can enforce that
 * "swarm entries always have configName" while a flat shape cannot.
 */

import type { ScenarioTemplateType } from '@/types/encounter/EncounterInterfaces';
import type { GameSide, ReplaySource } from '@/types/gameplay';

/**
 * Fields shared by every replay source. BV is recorded at launch and copied
 * into this derived index at persistence/backfill time. Unknown is null;
 * recorded zero is a valid value. Reading legacy zero sentinels repairs only
 * the index, never the immutable recording.
 */
export interface IReplayManifestEntryBase {
  /** Game identifier — also the file basename (without `.jsonl` extension). */
  readonly id: string;
  /** Replay source discriminator. */
  readonly replaySource: ReplaySource;
  /**
   * File path relative to `simulation-reports/` (e.g. `"swarm/sim-1.jsonl"`,
   * `"quick/quick-99.jsonl"`). The Library page reads `simulation-reports/`
   * + this path to load the event log.
   */
  readonly path: string;
  /** ISO 8601 timestamp at manifest-write time. */
  readonly createdAt: string;
  /**
   * Number of turns played. Derived from `GameEnded.turns` when present;
   * falls back to count of `turn_started` events; falls back to `0` when
   * neither is present (e.g. crashed mid-run).
   */
  readonly turns: number;
  /** Winner side, or `null` for draws / no result. */
  readonly winner: GameSide | null;
  /** Recorded total, or null when the battle value was never recorded. */
  readonly bvTotal: number | null;
  /** Only persisted for confirmed real zeros during the one-time legacy repair. */
  readonly bvTotalRecorded?: true;
}

/**
 * Swarm CLI runner output. Stored under `simulation-reports/swarm/`.
 * `batchTimestamp` groups runs from a single `run-simulation.ts` invocation
 * (was the directory segment in the legacy flat layout; now a metadata
 * field on the entry so the partition stays flat-by-id).
 */
export interface ISwarmReplayManifestEntry extends IReplayManifestEntryBase {
  readonly replaySource: ReplaySource.Swarm;
  /** Swarm config file basename (e.g. `"duel-3kbv-temperate"`). */
  readonly configName: string;
  /** Run seed for reproducibility. */
  readonly seed: number;
  /** Per-invocation timestamp (preserved from the legacy `run-timestamp`). */
  readonly batchTimestamp: string;
}

/**
 * In-app quick game. Stored under `simulation-reports/quick/`. Persisted
 * by `QuickGameResults` on completion (today the stream lives in memory
 * and dies with the React tree — this is the new write path).
 */
export interface IQuickReplayManifestEntry extends IReplayManifestEntryBase {
  readonly replaySource: ReplaySource.Quick;
  /** Side the player chose. */
  readonly playerSide: GameSide;
  /** AI variant identifier in use for this quick game. */
  readonly aiVariant: string;
}

/**
 * A hosted match between players, saved by the server when it ends. Stored
 * under `simulation-reports/pvp/`. The library has no viewer, so the entry
 * names both sides and never says who won from one side's view.
 */
export interface IPvPReplayManifestEntry extends IReplayManifestEntryBase {
  readonly replaySource: ReplaySource.PvP;
  /** Everyone who faced them, side by side; empty when unknown. */
  readonly opponentName: string;
  /** The players of the `player` side; absent when unknown. */
  readonly playerName?: string;
  /** In a free-for-all, who won; `winner` only knows the first two sides. */
  readonly winnerName?: string;
  readonly matchId: string;
}

/**
 * Campaign mission record. Nothing writes this source: a campaign battle
 * fought through an encounter is filed as an encounter entry that carries
 * `campaign`.
 */
export interface ICampaignReplayManifestEntry extends IReplayManifestEntryBase {
  readonly replaySource: ReplaySource.Campaign;
  readonly campaignId: string;
  readonly missionId: string;
  readonly difficulty: string;
}

/**
 * Encounter session record. Stored under `simulation-reports/encounter/`.
 * Persisted by the encounter session terminal-state hook on completion
 * (added by `link-encounters-to-replays` PR 2). The summary fields are
 * baked at write-time so a force renamed/deleted post-write does not
 * change the historical row — see proposal §"Why summary strings, not
 * force IDs" for the immutability rationale.
 */
export interface IEncounterReplayManifestEntry extends IReplayManifestEntryBase {
  readonly replaySource: ReplaySource.Encounter;
  /** Encounter row identifier — links back to `EncounterRow.id`. */
  readonly encounterId: string;
  /** Snapshot of the encounter's display name at launch time. */
  readonly encounterName: string;
  /** Scenario template, or `null` for free-form / custom encounters. */
  readonly templateType: ScenarioTemplateType | null;
  /**
   * Snapshot string describing the player force at launch
   * (e.g. `"Wolf's Dragoons (4500 BV, 4 units)"`), or its units when no force
   * was stored; empty when unknown. Built by `forceSummary.ts`.
   */
  readonly playerForceSummary: string;
  /**
   * Snapshot string describing the opponent at launch — explicit force
   * (`"Clan Jade Falcon (5200 BV, 5 units)"`) or opForConfig-driven
   * (`"Generated lance (~5000 BV)"`).
   */
  readonly opponentSummary: string;
  /**
   * Present when this was a campaign battle; the library then lists it under
   * Campaign. Taken from the opening the server verified before publishing.
   * `missionId` is never written: the server keeps no verified mission link.
   */
  readonly campaign?: {
    readonly campaignId: string;
    readonly missionId?: string;
  };
}

/**
 * Discriminated union of every manifest entry shape. Narrows on
 * `entry.replaySource`. Consumers iterating `IReplayManifestEntry[]`
 * must handle every variant or fail compilation.
 */
export type IReplayManifestEntry =
  | ISwarmReplayManifestEntry
  | IQuickReplayManifestEntry
  | IPvPReplayManifestEntry
  | ICampaignReplayManifestEntry
  | IEncounterReplayManifestEntry;
