/**
 * The pre-serialization viewer projector.
 *
 * `gm-authority-redaction` requires that the object handed to
 * `JSON.stringify` ALREADY excludes non-viewer authority metadata - not
 * that the client is trusted to ignore it. `ViewerPublicationBoundary`
 * settles WHETHER a viewer may receive an event; this settles WHAT the
 * event may contain once they may.
 *
 * Event values go through `projectEventForViewer`, called from ONE
 * place: the boundary's per-event decision, which every frame that
 * REACHES the boundary funnels through before `safeSend` serializes -
 * live broadcast, SessionJoin baseline, guarded replay. Replay
 * envelopes (ReplayStart/End bounds) go through the sibling functions
 * in this module from the same boundary. Applying either per surface
 * let those surfaces disagree, measurably: redacting only the live path
 * left a mid-match joiner's replayed events carrying a field the
 * continuously connected client had already lost.
 *
 * Outbound paths that never reach the boundary are unchanged by this
 * slice: `sendReplay`'s no-playerId branch has no viewer to project for
 * (test callers only today), and `answerReconnectRequest` in
 * `p2p/gameSessionChannel` streams raw store rows with no viewer at all.
 *
 * PURE, like the rest of this directory: no IO, no clock, no store.
 */

import type { IGameEvent } from '@/types/gameplay';
import type { IReplayEnd, IReplayStart } from '@/types/multiplayer/Protocol';

import { withoutHiddenMinefields } from '@/lib/battle-session/hiddenMinefields';

import type {
  IAuthorizedViewer,
  ViewerRole,
} from '../authorization/AuthorizedViewer';

import { isAuthorizedViewer } from '../authorization/AuthorizedViewer';
import {
  notAViewer,
  projectionFailed,
  ViewerProjectionError,
} from './ViewerProjectionTypes';

/**
 * Event fields that are server-only and reach NO viewer.
 *
 * `visibility` is the fog classifier's own concealment class, read by
 * `fogOfWar.ts` before this projector runs and by the helper that
 * stamps it. Nothing on the receiving side reads it.
 *
 * WHAT `visibility` IS WORTH, HONESTLY: it closes no information
 * channel. `visibility` is a pure function of `type`, which the
 * projector deliberately keeps - `classifyGameEventVisibility`
 * (`@/utils/gameplay/gameEventVisibility`) is a lookup on `type` alone
 * and both of its writers agree with it - so a recipient recomputes the
 * removed value exactly. What the removal buys is the MECHANISM: one
 * declared list, applied once, pinned at the wire.
 *
 * `sequence` is the member that DOES carry information. Under fog the
 * holes in a player's slice of it counted concealed events
 * (`fogStreams`). Player payloads SHALL NOT expose
 * hidden authority identifiers or gaps that reveal concealed events
 * (`Authority and Viewer Sequences Are Separate`). Removal is
 * per-viewer at this projector, not at the event source: GM/authority
 * projection streams keep the field; player projections do not.
 */
export const AUTHORITY_ONLY_EVENT_FIELDS = [
  'visibility',
  'sequence',
  'privateRecordRef',
] as const;

const AUTHORITY_ONLY_EVENT_FIELD_SET: ReadonlySet<string> = new Set(
  AUTHORITY_ONLY_EVENT_FIELDS,
);

/** The event value this viewer may be sent. */
export interface IViewerEventProjected {
  readonly kind: 'project';
  readonly event: unknown;
}

/** Typed fail-closed refusal. Never carries a payload fragment. */
export interface IViewerEventProjectionFailure {
  readonly kind: 'failure';
  readonly error: ViewerProjectionError;
}

export type ViewerEventProjection =
  | IViewerEventProjected
  | IViewerEventProjectionFailure;

/**
 * Server-internal field projection for a known viewer class. The
 * audience digest has durable audience identities but no socket admission
 * context to brand; it reuses this exact field policy rather than
 * maintaining a second authority-field allowlist.
 */
export function projectEventForViewerClass(
  event: unknown,
  role: ViewerRole,
): ViewerEventProjection {
  if (typeof event !== 'object' || event === null || Array.isArray(event)) {
    return { kind: 'failure', error: projectionFailed() };
  }
  const privateRefProjection = removePrivateRecordRefs(event, role);
  // The GM is shown hidden mines, as it is shown sealed orders.
  const open =
    role === 'gm'
      ? privateRefProjection.value
      : withoutOrderId(
          withoutHiddenMinefields(privateRefProjection.value as IGameEvent),
        );
  const record = open as Record<string, unknown>;
  const carries = Object.keys(record).some((key) =>
    shouldRemoveAuthorityFieldForRole(role, key),
  );
  if (!carries && open === event) {
    return { kind: 'project', event };
  }
  const projected: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(record)) {
    if (shouldRemoveAuthorityFieldForRole(role, key)) continue;
    projected[key] = value;
  }
  return { kind: 'project', event: projected };
}

/**
 * The first event of an order carries the order's id. Where that one is hidden
 * the next has none, and a lock without an id would tell of a sealed order. The
 * sender gets a receipt of their own (`IntentAck`).
 */
function withoutOrderId(event: IGameEvent): IGameEvent {
  const { payload } = event;
  if (typeof payload !== 'object' || payload === null) return event;
  if (!('intentId' in payload)) return event;
  const { intentId: _order, ...told } = payload;
  return { ...event, payload: told as IGameEvent['payload'] };
}

/** One recursive projection for the opaque private-record identifier. */
function removePrivateRecordRefs(
  value: unknown,
  role: ViewerRole,
): { readonly value: unknown; readonly changed: boolean } {
  if (role === 'gm' || typeof value !== 'object' || value === null) {
    return { value, changed: false };
  }
  if (Array.isArray(value)) {
    const projected: unknown[] = [];
    let changed = false;
    for (const item of value) {
      const next = removePrivateRecordRefs(item, role);
      projected.push(next.value);
      if (next.changed) changed = true;
    }
    return changed ? { value: projected, changed: true } : { value, changed };
  }

  const projected: Record<string, unknown> = {};
  let changed = false;
  for (const [key, nested] of Object.entries(value)) {
    if (key === 'privateRecordRef') {
      changed = true;
      continue;
    }
    const next = removePrivateRecordRefs(nested, role);
    projected[key] = next.value;
    if (next.changed) changed = true;
  }
  return changed ? { value: projected, changed: true } : { value, changed };
}

/**
 * Project one event value for one branded viewer.
 *
 * Returns the ORIGINAL object when it carries no authority-only field;
 * callers read that identity to decide whether the surrounding envelope
 * or replay chunk needs rebuilding at all. Fails closed on a value that
 * is not a branded viewer and on an event that is not a plain object -
 * the caller sends nothing, there is no raw fallback.
 */
export function projectEventForViewer(
  viewer: IAuthorizedViewer,
  event: unknown,
): ViewerEventProjection {
  if (!isAuthorizedViewer(viewer)) {
    return { kind: 'failure', error: notAViewer() };
  }
  return projectEventForViewerClass(event, viewer.role);
}

/**
 * Authority-only fields leave PLAYER projection frames. GM viewers
 * keep `sequence` because they are the authority surface; the
 * boundary already branches on `viewer.role === 'gm'` for gm-only
 * facts, and this is the same discrimination for field removal.
 *
 * Enforces `Authority and Viewer Sequences Are Separate`: player
 * payloads SHALL NOT expose hidden authority identifiers.
 */
function shouldRemoveAuthorityFieldForRole(
  role: ViewerRole,
  key: string,
): boolean {
  if (!AUTHORITY_ONLY_EVENT_FIELD_SET.has(key)) return false;
  if ((key === 'sequence' || key === 'privateRecordRef') && role === 'gm') {
    return false;
  }
  return true;
}

/**
 * Project ReplayStart for one branded viewer.
 *
 * Same discrimination as `sequence` on events: GM/authority projections
 * keep `fromSeq`; player projections omit it. `totalEvents` is the
 * count of items this viewer is about to receive. `fromDeliverySequence`
 * is left in place when already stamped; send-time numbering fills it.
 */
export function projectReplayStartForViewer(
  viewer: IAuthorizedViewer,
  start: IReplayStart,
  totalEvents: number,
): IReplayStart {
  if (viewer.role === 'gm') {
    if (start.totalEvents === totalEvents) return start;
    return { ...start, totalEvents };
  }
  if (start.fromSeq === undefined && start.totalEvents === totalEvents) {
    return start;
  }
  const projected: IReplayStart = {
    kind: 'ReplayStart',
    matchId: start.matchId,
    ts: start.ts,
    totalEvents,
  };
  return typeof start.fromDeliverySequence === 'number'
    ? { ...projected, fromDeliverySequence: start.fromDeliverySequence }
    : projected;
}

/**
 * Project ReplayEnd for one branded viewer.
 *
 * GM/authority projections keep `toSeq`, retargeted at the last visible
 * authority sequence when the bundle shrank. Player projections omit
 * `toSeq`. `toDeliverySequence` is left in place when already stamped.
 */
export function projectReplayEndForViewer(
  viewer: IAuthorizedViewer,
  end: IReplayEnd,
  lastVisibleSequence: number | null,
): IReplayEnd {
  if (viewer.role === 'gm') {
    if (lastVisibleSequence === null || end.toSeq === lastVisibleSequence) {
      return end;
    }
    return { ...end, toSeq: lastVisibleSequence };
  }
  if (end.toSeq === undefined) return end;
  const projected: IReplayEnd = {
    kind: 'ReplayEnd',
    matchId: end.matchId,
    ts: end.ts,
  };
  return typeof end.toDeliverySequence === 'number'
    ? { ...projected, toDeliverySequence: end.toDeliverySequence }
    : projected;
}
