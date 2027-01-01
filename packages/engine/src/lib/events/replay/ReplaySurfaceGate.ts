/**
 * Replay surface gate.
 *
 * The shared validation + identity-reporting layer every replay surface
 * rides: cold recovery and snapshot hydration route their OBJECT-BACKED
 * stored events through here (the Replay Library's byte-backed NDJSON
 * path shares the same report builder), so one registered pipeline -
 * legacy-source attribution, composed baseline schemas, provenance,
 * census projector - serves every surface, and each surface reports
 * the same identity septet for the same history: stream, fixed root
 * branch, event range, schema-pipeline fingerprint, projector
 * id/version, state digest, and audience-safe digest.
 *
 * ALL-OR-NOTHING: one unsupported event blocks the WHOLE history with
 * typed per-event evidence; no partial baseline can be hydrated from a
 * blocked gate result because accepted events are only returned on the
 * fully-accepted arm.
 */

import type { IGameEvent } from '@/types/gameplay';

import { GameEventType } from '@/types/gameplay/GameSessionCoreTypes';
import { ReplayFidelityVersionError } from '@/types/gameplay/ReplayFidelityVersion';

import type { LegacySourceAttributionCode } from './ReplayLegacySourceAdapters';
import type { ReplayQuarantineReason } from './ReplayQuarantineRegistry';

import { REPLAY_BASELINE_CANONICAL_EVENT_TYPES } from './ReplayBaselineDomainRegistry';
import {
  digestCanonicalText,
  digestReplayCheckpointState,
} from './ReplayCheckpointCompatibility';
import {
  acceptAttributedReplayEvent,
  replayRegistryForOpening,
  REPLAY_SURFACE_REGISTRY,
} from './ReplayEventAcceptance';
import {
  LegacySourceAttributionError,
  bindLegacyJsonImage,
} from './ReplayLegacySourceAdapters';
import {
  ReplayProjector,
  assertReplayProjectorCompleteness,
} from './ReplayProjectorRegistry';
import { classifyReplayFailure } from './ReplayQuarantineRegistry';
import {
  UnsupportedReplayHistoryError,
  type ICurrentReplayPayload,
} from './ReplaySchemaRegistry';

export type ReplaySurfaceBlockReason =
  | 'reload-required'
  | LegacySourceAttributionCode
  | ReplayQuarantineReason;

export interface IReplayLibraryCensusState {
  readonly eventsApplied: number;
}

/**
 * Library census projector: the same apply decision for every canonical
 * discriminant (the surface projection is an event census - it derives no
 * authoritative game state).
 */
export const REPLAY_LIBRARY_CENSUS_PROJECTOR =
  new ReplayProjector<IReplayLibraryCensusState>({
    projectorId: 'replay-library.census',
    projectorVersion: 1,
    initialState: (): IReplayLibraryCensusState => ({ eventsApplied: 0 }),
    decisions: REPLAY_BASELINE_CANONICAL_EVENT_TYPES.map((eventType) => ({
      eventType,
      decision: {
        kind: 'apply' as const,
        apply: (state: IReplayLibraryCensusState) => ({
          eventsApplied: state.eventsApplied + 1,
        }),
      },
    })),
  });
assertReplayProjectorCompleteness(
  REPLAY_LIBRARY_CENSUS_PROJECTOR,
  REPLAY_BASELINE_CANONICAL_EVENT_TYPES,
);

/** The identity septet plus source-format identity for one surface. */
export interface IReplaySurfaceReport {
  readonly surfaceId: string;
  readonly formatId: string;
  readonly formatVersion: number;
  readonly streamId: string;
  readonly branchId: 'root';
  readonly range: {
    readonly firstSequence: number | null;
    readonly lastSequence: number | null;
    readonly eventCount: number;
  };
  readonly schemaPipelineFingerprint: string;
  readonly projectorId: string;
  readonly projectorVersion: number;
  readonly stateDigest: string;
  readonly audienceSafeDigest: string;
}

export interface IReplaySurfaceBlockedEvent {
  readonly index: number;
  readonly sequence: number | null;
  readonly reason: ReplaySurfaceBlockReason;
  readonly eventType: string | null;
  readonly evidenceDigest: string | null;
  readonly message: string;
}

export type ReplaySurfaceGateResult =
  | {
      readonly kind: 'accepted';
      readonly events: readonly IGameEvent[];
      readonly report: IReplaySurfaceReport;
    }
  | {
      readonly kind: 'blocked';
      readonly surfaceId: string;
      readonly streamId: string;
      readonly formatId: string;
      readonly formatVersion: number;
      readonly blockedEvents: readonly IReplaySurfaceBlockedEvent[];
    };

/**
 * Builds the surface report every surface must agree on for the same
 * accepted history. Exported so the byte-backed library pipeline and
 * the object-backed gate share ONE identity computation.
 */
export function buildReplaySurfaceReport(options: {
  readonly surfaceId: string;
  readonly formatId: string;
  readonly formatVersion: number;
  readonly streamId: string;
  readonly events: readonly IGameEvent[];
  /** Each event's canonical JSON text, as its source adapter bound it. */
  readonly canonicalEvents: readonly string[];
  readonly census: IReplayLibraryCensusState;
}): IReplaySurfaceReport {
  const opening = options.events.find(
    (event) => event.type === GameEventType.GameCreated,
  );
  const registry = opening
    ? replayRegistryForOpening(opening.payload)
    : REPLAY_SURFACE_REGISTRY;
  const sequences = options.events.map((event) => event.sequence);
  const historicalVersions = Array.from(
    new Set(options.events.map((event) => event.type)),
  ).map((eventType) => ({ eventType, schemaVersion: 1 }));
  // Bind the immutable texts now. A reader can reuse its array before
  // asking for the digest, and a report need not keep the events alive.
  const canonicalEvents = options.canonicalEvents.slice();
  let stateDigest: string | undefined;
  return Object.freeze({
    surfaceId: options.surfaceId,
    formatId: options.formatId,
    formatVersion: options.formatVersion,
    streamId: options.streamId,
    branchId: 'root',
    range: Object.freeze({
      firstSequence: sequences.length > 0 ? Math.min(...sequences) : null,
      lastSequence: sequences.length > 0 ? Math.max(...sequences) : null,
      eventCount: options.events.length,
    }),
    schemaPipelineFingerprint: registry.fingerprintPipeline(historicalVersions),
    projectorId: REPLAY_LIBRARY_CENSUS_PROJECTOR.projectorId,
    projectorVersion: REPLAY_LIBRARY_CENSUS_PROJECTOR.projectorVersion,
    // It covers the whole log, and a page that rebuilds its battle for every
    // event reads none. The texts are fixed, so it is the same when read later.
    get stateDigest() {
      stateDigest ??= digestCanonicalText(`[${canonicalEvents.join(',')}]`);
      return stateDigest;
    },
    audienceSafeDigest: digestReplayCheckpointState(options.census),
  });
}

/** What the gate made of a record, true only below the same opening. */
interface ICheckedRecord {
  readonly opening: IGameEvent | undefined;
  readonly event: IGameEvent;
  readonly current: ICurrentReplayPayload;
  readonly canonicalText: string;
}

/** Kept by a caller that gates the same record objects again and again. */
export type CheckedRecords = WeakMap<object, ICheckedRecord>;

/**
 * Gates one object-backed stored history (cold recovery, snapshot
 * hydration) through the registered pipeline.
 */
export function gateReplaySurfaceHistory(
  storedEvents: readonly unknown[],
  options: {
    readonly surfaceId: string;
    readonly streamId: string;
    readonly formatId: string;
    readonly formatVersion: number;
    /** The records must not change after they were checked. */
    readonly checked?: CheckedRecords;
  },
): ReplaySurfaceGateResult {
  const accepted: IGameEvent[] = [];
  const canonicalEvents: string[] = [];
  const blocked: IReplaySurfaceBlockedEvent[] = [];
  let census = REPLAY_LIBRARY_CENSUS_PROJECTOR.initialState();

  for (let index = 0; index < storedEvents.length; index += 1) {
    const stored = storedEvents[index];
    const opening = accepted.find(
      (event) => event.type === GameEventType.GameCreated,
    );
    const known = options.checked?.get(stored as object);
    if (known && known.opening === opening) {
      census = REPLAY_LIBRARY_CENSUS_PROJECTOR.project(census, known.current);
      accepted.push(known.event);
      canonicalEvents.push(known.canonicalText);
      continue;
    }
    const sequence =
      typeof (stored as { sequence?: unknown })?.sequence === 'number'
        ? (stored as { sequence: number }).sequence
        : null;
    let eventType: string | null = null;
    let boundEvidenceDigest: string | null = null;
    try {
      // Bind the record's JSON IMAGE: live/stored event objects may
      // carry keys whose value is `undefined` (structured clone keeps
      // them; JSON has no such value) and non-finite numbers
      // (Infinity/NaN image to null - exactly the stored forms),
      // and the canonical encoding rightly refuses both. Every
      // byte-backed surface reads the JSON serialization, so the JSON
      // image IS the stored form this object-backed surface binds and
      // the ACCEPTED envelopes returned to callers are those imaged
      // records - the validated record and the consumed record are the
      // same object, never the un-imaged original.
      let jsonImage: unknown;
      try {
        jsonImage = JSON.parse(JSON.stringify(stored));
      } catch (error) {
        throw new LegacySourceAttributionError(
          'invalid-source-event',
          options.formatId,
          options.formatVersion,
          `Stored record has no JSON image: ${String(error)}`,
        );
      }
      const attributed = bindLegacyJsonImage(
        options.formatId,
        options.formatVersion,
        jsonImage,
      );
      eventType = attributed.eventType;
      boundEvidenceDigest = attributed.source.evidenceDigest;
      const { event: envelope, current: upcast } = acceptAttributedReplayEvent(
        attributed,
        options.formatId,
        undefined,
        opening,
      );
      census = REPLAY_LIBRARY_CENSUS_PROJECTOR.project(census, upcast);
      accepted.push(envelope);
      canonicalEvents.push(attributed.canonicalText);
      options.checked?.set(stored as object, {
        opening,
        event: envelope,
        current: upcast,
        canonicalText: attributed.canonicalText,
      });
    } catch (error) {
      if (error instanceof ReplayFidelityVersionError) {
        blocked.push(
          Object.freeze({
            index,
            sequence,
            reason:
              error.code === 'reload-required'
                ? 'reload-required'
                : 'invalid-payload',
            eventType,
            evidenceDigest: boundEvidenceDigest,
            message: error.message,
          }),
        );
        continue;
      }
      if (error instanceof LegacySourceAttributionError) {
        blocked.push(
          Object.freeze({
            index,
            sequence,
            reason: error.code,
            eventType,
            evidenceDigest: null,
            message: error.message,
          }),
        );
        continue;
      }
      if (error instanceof UnsupportedReplayHistoryError) {
        blocked.push(
          Object.freeze({
            index,
            sequence,
            reason: classifyReplayFailure(error),
            eventType: error.eventType,
            evidenceDigest: boundEvidenceDigest,
            message: error.message,
          }),
        );
        continue;
      }
      throw error;
    }
  }

  if (blocked.length > 0)
    return Object.freeze({
      kind: 'blocked',
      surfaceId: options.surfaceId,
      streamId: options.streamId,
      formatId: options.formatId,
      formatVersion: options.formatVersion,
      blockedEvents: Object.freeze(blocked),
    });
  return Object.freeze({
    kind: 'accepted',
    events: Object.freeze(accepted),
    report: buildReplaySurfaceReport({
      surfaceId: options.surfaceId,
      formatId: options.formatId,
      formatVersion: options.formatVersion,
      streamId: options.streamId,
      events: accepted,
      canonicalEvents,
      census,
    }),
  });
}
