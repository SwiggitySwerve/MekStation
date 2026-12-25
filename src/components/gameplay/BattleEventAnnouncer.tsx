/**
 * BattleEventAnnouncer — tells screen readers about critical hits, explosions,
 * destroyed locations and units, and pilots killed or knocked out. Nothing is
 * drawn: the board already shows them.
 *
 * Only events that arrive after mount are spoken, each once. Events about a
 * unit the viewer cannot see are never spoken. Pass the viewer's redacted
 * event list.
 */

import React, { useEffect, useRef, useState } from 'react';

import type {
  IConsciousnessRolledPayload,
  IGameEvent,
  IPilotHitPayload,
  IUnitDestroyedPayload,
  IUnitToken,
} from '@/types/gameplay';

import { GameEventType } from '@/types/gameplay';

import { isPilotKilled, isPilotUnconscious } from './damageFeedback';
import { retold } from './effects/pastEvents';
import { formatEvent } from './EventLogDisplay.formatters';
import { isTokenVisibleToViewer } from './fogVisibility';
import { deriveLabelNames } from './tabletop/labelNames';

/** Events spoken in one message before the rest are only counted. */
export const MAX_SPOKEN_EVENTS = 5;

/** How important an event is to hear (0 first); `null` is never spoken. */
function spokenRank(event: IGameEvent): number | null {
  switch (event.type) {
    case GameEventType.UnitDestroyed:
      return 0;
    case GameEventType.PilotHit: {
      const payload = event.payload as IPilotHitPayload;
      if (isPilotKilled(payload)) return 1;
      return isPilotUnconscious(payload) ? 4 : null;
    }
    case GameEventType.ConsciousnessRolled:
      return (event.payload as IConsciousnessRolledPayload).awake ? null : 4;
    case GameEventType.AmmoExplosion:
      return 2;
    case GameEventType.LocationDestroyed:
      return 3;
    case GameEventType.CriticalHitResolved:
      return 5;
    default:
      return null;
  }
}

/** The event log's wording, always naming the unit. */
function spokenLine(event: IGameEvent, unitId: string, name: string): string {
  const { text } = formatEvent(event, {}, { [unitId]: name });
  return text.includes(name) ? text : `${name}: ${text}`;
}

/**
 * One message for events that arrived together. Past the limit the most
 * important come first and the rest are counted.
 */
function spokenMessage(
  events: readonly IGameEvent[],
  visibleNow: readonly IUnitToken[],
  visibleBefore: readonly IUnitToken[],
): string {
  const spoken = events.flatMap((event) => {
    const rank = spokenRank(event);
    if (rank === null) return [];
    const { unitId } = event.payload as { readonly unitId: string };
    // A unit destroyed out of sight was still seen if it was on the board
    // until this event.
    const seen =
      event.type === GameEventType.UnitDestroyed
        ? [...visibleNow, ...visibleBefore]
        : visibleNow;
    // Fog cuts a destruction it hides down to the unit id. Such an event is
    // spoken only for a unit the board had positively marked as seen.
    const reduced =
      event.type === GameEventType.UnitDestroyed &&
      (event.payload as Partial<IUnitDestroyedPayload>).cause === undefined;
    const known = seen.some(
      (token) =>
        token.unitId === unitId && (!reduced || token.fogStatus === 'visible'),
    );
    if (!known) return [];
    const byId = new Map(seen.map((token) => [token.unitId, token]));
    const name = deriveLabelNames(Array.from(byId.values())).get(unitId)?.full;
    return name ? [{ rank, line: spokenLine(event, unitId, name) }] : [];
  });
  if (spoken.length === 0) return '';
  if (spoken.length > MAX_SPOKEN_EVENTS) spoken.sort((a, b) => a.rank - b.rank);
  const lines = spoken.slice(0, MAX_SPOKEN_EVENTS).map(({ line }) => line);
  const rest = spoken.length - lines.length;
  if (rest > 0) lines.push(`${rest} more ${rest === 1 ? 'event' : 'events'}`);
  return `${lines.join('. ')}.`;
}

interface IAnnouncerMemory {
  readonly sessionId: string;
  readonly live: boolean;
  readonly heard: Set<string>;
  events: readonly IGameEvent[];
  visible: readonly IUnitToken[];
}

export interface BattleEventAnnouncerProps {
  readonly sessionId: string;
  /** Events the viewer may know about (already redacted for fog). */
  readonly events: readonly IGameEvent[];
  readonly tokens: readonly IUnitToken[];
  /** False while history is still loading; those events are not news. */
  readonly live?: boolean;
}

export function BattleEventAnnouncer({
  sessionId,
  events,
  tokens,
  live = true,
}: BattleEventAnnouncerProps): React.ReactElement {
  const memory = useRef<IAnnouncerMemory | null>(null);
  // `serial` remounts the text so a repeated message is read again.
  const [message, setMessage] = useState({ text: '', serial: 0 });

  useEffect(() => {
    const visible = tokens.filter(isTokenVisibleToViewer);
    const before = memory.current;
    if (!before || before.sessionId !== sessionId || !before.live || !live) {
      memory.current = {
        sessionId,
        live,
        heard: new Set(events.map((event) => event.id)),
        events,
        visible,
      };
      setMessage((current) =>
        current.text ? { text: '', serial: current.serial } : current,
      );
      return;
    }
    retold(before.events, events)?.past.forEach((id) => before.heard.add(id));
    before.events = events;
    const fresh = events.filter((event) => !before.heard.has(event.id));
    fresh.forEach((event) => before.heard.add(event.id));
    const text = spokenMessage(fresh, visible, before.visible);
    before.visible = visible;
    if (text) {
      setMessage((current) => ({ text, serial: current.serial + 1 }));
    }
  }, [sessionId, events, tokens, live]);

  return (
    <div
      className="sr-only"
      aria-live="polite"
      aria-atomic="true"
      data-testid="battle-event-announcer"
    >
      <span key={message.serial}>{message.text}</span>
    </div>
  );
}
