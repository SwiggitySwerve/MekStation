import type { IGameCreatedPayload, IGameEvent } from '@/types/gameplay';

import { GameEventType } from '@/types/gameplay/GameSessionCoreTypes';
import { isGameEvent } from '@/types/gameplay/GameSessionInterfaces';
import {
  BATTLEFIELD_RELEASE,
  LIVE_TURN_RELEASE,
  RECORDED_BATTLE_RELEASE,
  isReplayFidelityRuleEnabled,
  readReplayFidelityVersion,
} from '@/types/gameplay/ReplayFidelityVersion';

import { isUnrecordedMeleeBlow } from './CombatDamageBaselineSchemaPack';
import { isCanonicalImage, markCanonicalPart } from './eventValues';
import {
  LOCAL_RANDOM_STAMP_KEYS,
  readLocalRandomStamp,
} from './LocalRandomStamp';
import { readBattleOpening } from './RecordedBattleOpening';
import {
  createReplayBaselineDomainRegistry,
  REPLAY_BASELINE_DOMAIN_SCHEMA_PACK,
} from './ReplayBaselineDomainRegistry';
import { assertReplayInputProvenance } from './ReplayInputProvenanceManifest';
import {
  LEGACY_SOURCE_FORMATS,
  LegacySourceAttributionError,
  bindLegacyByteEvent,
  bindLegacyObjectEvent,
  type IAttributedLegacyEvent,
} from './ReplayLegacySourceAdapters';
import {
  ReplaySchemaRegistry,
  UnsupportedReplayHistoryError,
  type ICurrentReplayPayload,
} from './ReplaySchemaRegistry';

/** One registry and one acceptance rule for readers and stored-image writers. */
export const REPLAY_SURFACE_REGISTRY = createReplayBaselineDomainRegistry();

// Source schema version 1 describes the envelope. The payload parser is
// selected by the producer's named rule. Earlier reports keep their exact
// parser identity and input bytes.
function recordedOpeningRegistry(version: number): ReplaySchemaRegistry {
  return new ReplaySchemaRegistry({
    events: REPLAY_BASELINE_DOMAIN_SCHEMA_PACK.map((registration) =>
      registration.eventType !== GameEventType.GameCreated
        ? registration
        : {
            ...registration,
            schemas: [
              {
                schemaVersion: 1,
                schemaId: 'combat.game_created.v1.recorded-battle-' + version,
                parse: (payload: unknown) => {
                  if (readReplayFidelityVersion(payload) !== version)
                    throw new Error('Mismatched battle producer');
                  return readBattleOpening(
                    payload as Parameters<typeof readBattleOpening>[0],
                  );
                },
              },
            ],
          },
    ),
  });
}
const recordedRegistry = recordedOpeningRegistry(
  RECORDED_BATTLE_RELEASE.writer,
);
const liveRegistry = recordedOpeningRegistry(LIVE_TURN_RELEASE.writer);
const battlefieldRegistry = recordedOpeningRegistry(BATTLEFIELD_RELEASE.writer);
export function replayRegistryForOpening(
  payload: unknown,
): ReplaySchemaRegistry {
  const version = readReplayFidelityVersion(payload);
  if (
    isReplayFidelityRuleEnabled(
      version,
      BATTLEFIELD_RELEASE.rules.infantryTrenches,
    )
  )
    return battlefieldRegistry;
  if (
    isReplayFidelityRuleEnabled(version, LIVE_TURN_RELEASE.rules.sequencedTurns)
  )
    return liveRegistry;
  return isReplayFidelityRuleEnabled(
    version,
    RECORDED_BATTLE_RELEASE.rules.recordedHouseRules,
  )
    ? recordedRegistry
    : REPLAY_SURFACE_REGISTRY;
}

export class ReplayUnverifiableEventError extends UnsupportedReplayHistoryError {
  constructor(eventType: string, schemaVersion: number) {
    super(
      'invalid-payload',
      eventType,
      schemaVersion,
      'The recording writer marked this event unverifiable.',
    );
  }
}

const HOST_STAMPED_FORMATS: ReadonlySet<string> = new Set(['match-broadcast']);
const HOST_STAMP_KEYS = ['rolls', 'intentId'] as const;

function withoutKeys(record: object, keys: readonly string[]) {
  const copy: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(record))
    if (!keys.includes(key)) copy[key] = value;
  return copy;
}

/** Host transport stamps stay in consumed envelopes, outside canonical payloads. */
function splitHostStamps(
  formatId: string,
  payload: unknown,
): { canonical: unknown; stamped: boolean } {
  if (
    !HOST_STAMPED_FORMATS.has(formatId) ||
    payload === null ||
    typeof payload !== 'object' ||
    Array.isArray(payload)
  )
    return { canonical: payload, stamped: false };
  const record = payload as Record<string, unknown>;
  if (HOST_STAMP_KEYS.every((key) => !(key in record)))
    return { canonical: payload, stamped: false };
  return { canonical: withoutKeys(record, HOST_STAMP_KEYS), stamped: true };
}

/**
 * A local battle's random stamp (`aiDraws`, with its batch `rolls`) stays in
 * the stored image, outside the canonical payload. It never crosses the
 * host wire. A malformed stamp is refused here; its values are verified
 * against the recorded seed by recoverLocalBattleRandom.
 */
function splitLocalRandomStamp(
  formatId: string,
  payload: unknown,
  eventType: string,
  schemaVersion: number,
): unknown {
  if (HOST_STAMPED_FORMATS.has(formatId)) return payload;
  try {
    if (!readLocalRandomStamp(payload)) return payload;
  } catch (error) {
    throw new UnsupportedReplayHistoryError(
      'invalid-payload',
      eventType,
      schemaVersion,
      error instanceof Error ? error.message : String(error),
    );
  }
  return withoutKeys(payload as object, LOCAL_RANDOM_STAMP_KEYS);
}

export interface IAcceptedReplayEvent {
  readonly event: IGameEvent;
  readonly current: ICurrentReplayPayload;
}

/** Attribution owns version/Unicode; this owns envelope, mark, schema and provenance acceptance. */
export function acceptAttributedReplayEvent(
  attributed: IAttributedLegacyEvent,
  formatId: string,
  invalidEnvelopeMessage = 'Stored record is not a valid IGameEvent envelope',
  /** The history's opening. Readers pass it; writers do not. */
  opening?: IGameEvent,
): IAcceptedReplayEvent {
  const event = attributed.payload;
  if (!isGameEvent(event))
    throw new UnsupportedReplayHistoryError(
      'invalid-payload',
      attributed.eventType,
      attributed.schemaVersion,
      invalidEnvelopeMessage,
    );
  // Battles saved before 2026-12-23 hold melee blows on vehicles that the
  // writer itself could not read back, so it may have marked them.
  if (
    event.type === GameEventType.DamageApplied &&
    opening !== undefined &&
    isUnrecordedMeleeBlow(
      event.payload,
      (opening.payload as IGameCreatedPayload).units,
    )
  )
    return {
      event,
      current: {
        eventType: event.type,
        schemaVersion: attributed.schemaVersion,
        payload: event.payload,
      },
    };
  if (event.replayIntegrity !== undefined)
    throw new ReplayUnverifiableEventError(
      event.type,
      attributed.schemaVersion,
    );
  const canonical = splitLocalRandomStamp(
    formatId,
    splitHostStamps(formatId, event.payload).canonical,
    attributed.eventType,
    attributed.schemaVersion,
  );
  // Dropping stamps leaves properties out; `markCanonicalPart` refuses the one
  // case where the copy differs in another way.
  if (isCanonicalImage(event)) markCanonicalPart(canonical);
  const registry =
    event.type === GameEventType.GameCreated
      ? replayRegistryForOpening(canonical)
      : REPLAY_SURFACE_REGISTRY;
  const current = registry.upcast(
    event.type,
    attributed.schemaVersion,
    canonical,
  );
  assertReplayInputProvenance(current.eventType, current.payload);
  return { event, current };
}

/** Bind the writer's exact stored image using the reader-owned source-format/version contract. */
export function acceptReplayStoredImage(
  image: IGameEvent,
  formatId: string,
): IAcceptedReplayEvent {
  const format = LEGACY_SOURCE_FORMATS.find(
    (entry) => entry.formatId === formatId,
  );
  if (!format)
    throw new LegacySourceAttributionError(
      'unknown-source-format',
      formatId,
      0,
      `Unknown legacy source format ${formatId}`,
    );
  const attributed =
    format.binding === 'byte-backed'
      ? bindLegacyByteEvent(
          format.formatId,
          format.formatVersion,
          new TextEncoder().encode(JSON.stringify(image)),
        )
      : bindLegacyObjectEvent(format.formatId, format.formatVersion, image);
  return acceptAttributedReplayEvent(attributed, formatId);
}

/**
 * A host-run battle's event as the replay library stores it: the host's stamps
 * are left off where the library's schema has no field for them. Throws when
 * the event is unreadable for any other reason.
 */
export function replayLibraryImage(event: IGameEvent): IGameEvent {
  const format = 'simulation-report-jsonl';
  try {
    acceptReplayStoredImage(event, format);
    return event;
  } catch {
    const { canonical } = splitHostStamps('match-broadcast', event.payload);
    const image = { ...event, payload: canonical as IGameEvent['payload'] };
    acceptReplayStoredImage(image, format);
    return image;
  }
}
