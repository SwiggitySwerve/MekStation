/**
 * Mirror Match Session — client-side mirror of a server-authoritative
 * networked match.
 *
 * Per `complete-multiplayer-game-surface` D2: the networked game surface
 * drives the tactical map from a client mirror `IGameSession` built
 * solely by applying the server's broadcast `IGameEvent` stream. The
 * mirror is **read-only** to the UI — no local engine resolution ever
 * runs against it (D3). This module is the small set of pure helpers
 * the React layer uses to build and advance that mirror.
 *
 * Unlike a P2P guest, which is fed by y-webrtc and builds its session
 * from a config snapshot the host ships separately, this mirror is
 * fed by the WebSocket `Event` stream where the very first event
 * (`GameCreated`) already carries the `IGameConfig` + `IGameUnit[]`
 * snapshot — so the mirror is rebuilt directly from the event log via
 * the same `hydrateGameSessionFromEvents` reducer the replay viewer
 * uses. One reducer, one source of truth (D2 / DP1).
 *
 * Fog tolerance (D5): the server omits or partially-redacts events for
 * a fog-on match. `hydrateGameSessionFromEvents` + `appendEvent` walk
 * whatever events arrived in `sequence` order and never assume a
 * contiguous range, so an omitted event simply leaves the affected unit
 * at its last-known state — exactly the "last seen" contract. Redacted
 * payloads (`{ unitId }` stubs) pass through `deriveState` untouched.
 */

import {
  gateReplaySurfaceHistory,
  type IReplaySurfaceBlockedEvent,
  type IReplaySurfaceReport,
} from '@/lib/events/replay/ReplaySurfaceGate';
import {
  GameEventType,
  isGameEvent,
  type IGameCreatedPayload,
  type IGameEvent,
  type IGameSession,
} from '@/types/gameplay/GameSessionInterfaces';
import {
  battleRuleEnabled,
  invalidBattleEventIndex,
} from '@/utils/gameplay/battleOpening';
import { hydrateGameSessionFromEvents } from '@/utils/gameplay/gameSessionCore';
import { itemAt } from '@/utils/indexed';

import {
  fogMirrorSession,
  readFogStream,
  type IFogViewStream,
} from './fogMirrorSession';

// =============================================================================
// Event coercion
// =============================================================================

/**
 * Coerce a raw broadcast payload into an `IGameEvent` if it structurally
 * qualifies, otherwise `null`. The WebSocket layer types `event` as
 * `unknown` (the wire schema keeps the engine event shape opaque), so
 * the mirror builder validates each candidate before applying it.
 *
 * Lifecycle envelopes (`LobbyUpdated`, `MatchPaused`, ...) carry a
 * `kind` discriminant and NO `sequence`/`type` engine fields, so
 * `isGameEvent` rejects them — they never enter the mirror.
 */
export function asGameEvent(raw: unknown): IGameEvent | null {
  return isGameEvent(raw) ? raw : null;
}

/**
 * Filter + sort an arbitrary list of broadcast payloads into the ordered
 * `IGameEvent[]` the mirror builder consumes. Non-events are dropped;
 * the remainder is sorted ascending by `sequence` so a replay burst
 * that arrived interleaved with live events still applies in canonical
 * order (D2 / scenario "Join replay rebuilds the board").
 *
 * Duplicate sequences (a replayed event the client also saw live during
 * a reconnect race) are de-duplicated — the first occurrence wins.
 */
export function orderGameEvents(raw: readonly unknown[]): IGameEvent[] {
  const seen = new Set<number>();
  const events: IGameEvent[] = [];
  for (const candidate of raw) {
    const event = asGameEvent(candidate);
    if (!event) continue;
    if (seen.has(event.sequence)) continue;
    seen.add(event.sequence);
    events.push(event);
  }
  events.sort((left, right) => left.sequence - right.sequence);
  return events;
}

// =============================================================================
// Mirror builder
// =============================================================================

/**
 * Build the client mirror `IGameSession` from the accumulated server
 * event stream. Returns `null` until the seed `GameCreated` event has
 * arrived — the surface renders a "loading match…" state in that window
 * (D2 / task 3.3).
 *
 * The build is a pure, idempotent re-derivation: callers pass the full
 * ordered event log every time and get back a fresh immutable session.
 * This keeps the mirror trivially correct under replay-then-live
 * interleaving and reconnect — there is no incremental cursor to drift.
 *
 * @param rawEvents the accumulated broadcast payloads (replay + live),
 *                  in any order; non-events are tolerated and skipped.
 */
export function buildMirrorSession(
  rawEvents: readonly unknown[],
): IGameSession | null {
  const gated = buildMirrorSessionGated(rawEvents);
  return 'session' in gated ? gated.session : null;
}

export type MirrorSessionGateResult =
  | { readonly kind: 'pending' }
  | {
      readonly kind: 'blocked';
      readonly streamId: string;
      readonly blockedEvents: readonly IReplaySurfaceBlockedEvent[];
    }
  | {
      readonly kind: 'session';
      readonly session: IGameSession;
      readonly events: readonly IGameEvent[];
      readonly report: IReplaySurfaceReport;
    }
  | {
      /** A fogged battle: what this player knows, not a history to replay. */
      readonly kind: 'view';
      readonly session: IGameSession;
      readonly events: readonly IGameEvent[];
    };

/** A battle that arrives as a view is shown as the server composed it. */
function fogMirrorResult(stream: IFogViewStream): MirrorSessionGateResult {
  const session = fogMirrorSession(stream);
  return session
    ? { kind: 'view', session, events: session.events }
    : { kind: 'pending' };
}

/**
 * Live catch-up through the registered replay pipeline (replay-safety
 * PR 19B): the ordered broadcast/replay stream is gated as
 * `match-broadcast` object-backed history - legacy attribution over
 * each event's JSON image, composed baseline schemas, provenance,
 * census projection - BEFORE the mirror hydrates. A blocked gate
 * publishes NO partial mirror (the surface keeps its non-session
 * state and receives the typed evidence); an accepted gate hydrates
 * the GATED envelopes, and the report carries the same identity septet
 * cold recovery reports for the same history. Fog omissions are fine -
 * the gate validates each PRESENT event; it demands no contiguity.
 */
export function buildMirrorSessionGated(
  rawEvents: readonly unknown[],
): MirrorSessionGateResult {
  const ordered = orderGameEvents(rawEvents);
  const [seed] = ordered;
  if (!seed) return { kind: 'pending' };
  const fogged = readFogStream(ordered);
  if (fogged?.kind === 'view') return fogMirrorResult(fogged);
  if (fogged) return buildMirrorSessionGated(fogged.record);
  // The seed event MUST be `GameCreated` for `hydrateGameSessionFromEvents`
  // to recover the config + unit roster. A fog-on stream can omit
  // mid-match events but never the public `GameCreated` seed, so the
  // mirror always has a roster to render.
  if (seed.type !== GameEventType.GameCreated) return { kind: 'pending' };
  const streamId = seed.gameId;
  const gated = gateReplaySurfaceHistory(ordered, {
    surfaceId: 'live-catch-up',
    streamId,
    formatId: 'match-broadcast',
    formatVersion: 1,
  });
  if (gated.kind === 'blocked')
    return {
      kind: 'blocked',
      streamId,
      blockedEvents: gated.blockedEvents,
    };
  const opening = itemAt(gated.events, 0).payload as IGameCreatedPayload;
  const recorded = battleRuleEnabled(opening, 'recordedHouseRules');
  if (recorded) {
    const index = invalidBattleEventIndex(streamId, gated.events, true);
    if (index !== -1) {
      const event = itemAt(gated.events, index);
      return {
        kind: 'blocked',
        streamId,
        blockedEvents: [
          {
            index,
            sequence: event.sequence,
            eventType: event.type,
            reason: 'invalid-payload',
            evidenceDigest: null,
            message: 'The event does not belong to this battle sequence.',
          },
        ],
      };
    }
  }
  const filtered =
    recorded && gated.events.some((event, index) => event.sequence !== index);
  return {
    kind: 'session',
    session: hydrateGameSessionFromEvents(streamId, gated.events, {
      mirror: true,
      ...(filtered && { display: true }),
    }),
    events: gated.events,
    report: gated.report,
  };
}

/**
 * The set of `IGameEvent`s the mirror has applied, derived from the same
 * accumulated stream. Exposed so the surface can feed `HexMapDisplay`
 * the exact event list the mirror was built from (animations, effects,
 * and the event-log panel all key off it). Returns `[]` before the seed
 * event arrives.
 */
export function mirrorEvents(rawEvents: readonly unknown[]): IGameEvent[] {
  return orderGameEvents(rawEvents);
}
