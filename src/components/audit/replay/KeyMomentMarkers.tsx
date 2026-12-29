/**
 * KeyMomentMarkers — overlay for `<ReplayTimeline>` that renders colored
 * badges at high-value gameplay events (kills, crits, ammo cookoffs,
 * pilot hits, falls). Click a badge to seek the scrubber to that event.
 *
 * Per `add-replay-timeline-markers` (combat-analytics delta —
 * "Replay Timeline Key-Moment Markers Contract").
 */

import React, { useMemo } from 'react';

import {
  BattleAction,
  BattleDialog,
  BattleHeading,
  BattleSection,
} from '@/components/gameplay/compactBattle/BattleWindow';
import { GameEventType, IGameEvent } from '@/types/gameplay';

import {
  replayMarkerPosition,
  type IReplayMarkerScale,
} from './replayMarkerScale';

// =============================================================================
// Types
// =============================================================================

export interface KeyMomentMarkersProps extends IReplayMarkerScale {
  /** Gameplay event log used to derive key moments. */
  readonly events: readonly IGameEvent[];
  /**
   * Seek callback invoked when the user clicks a badge. Receives the
   * 0–1 relative position of the clicked event.
   */
  readonly onSeek: (progress: number) => void;
}

interface IKeyMoment {
  readonly id: string;
  readonly position: number;
  readonly eventNumber: number;
  readonly type: GameEventType;
  readonly color: string;
  readonly label: string;
}

// =============================================================================
// Badges
// =============================================================================

const CRITICAL_HIT = {
  color: 'text-orange-500 hover:text-orange-400',
  label: 'Critical Hit',
};

/**
 * Badge colour and tooltip name of each key-moment event type. The legacy and
 * resolved critical-hit events share one badge.
 */
const MARKERS: Partial<
  Record<GameEventType, { readonly color: string; readonly label: string }>
> = {
  [GameEventType.UnitDestroyed]: {
    color: 'text-red-500 hover:text-red-400',
    label: 'Unit Destroyed',
  },
  [GameEventType.CriticalHit]: CRITICAL_HIT,
  [GameEventType.CriticalHitResolved]: CRITICAL_HIT,
  [GameEventType.AmmoExplosion]: {
    color: 'text-purple-500 hover:text-purple-400',
    label: 'Ammo Explosion',
  },
  [GameEventType.PilotHit]: {
    color: 'text-yellow-500 hover:text-yellow-400',
    label: 'Pilot Hit',
  },
  [GameEventType.UnitFell]: {
    color: 'text-tactical-text-muted hover:text-tactical-text',
    label: 'Unit Fell',
  },
};

// =============================================================================
// Component
// =============================================================================

/**
 * Render a colored badge per key-moment event. Memoizes the filtered
 * marker list on the event log and timeline scale so re-renders
 * during scrubbing don't re-walk the full event log.
 */
export function KeyMomentMarkers({
  events,
  minSequence,
  maxSequence,
  positions,
  onSeek,
}: KeyMomentMarkersProps): React.ReactElement | null {
  const moments = useMemo<readonly IKeyMoment[]>(() => {
    if (events.length === 0) return [];
    const scale = { minSequence, maxSequence, positions };
    const out: IKeyMoment[] = [];
    for (const [index, event] of events.entries()) {
      const marker = MARKERS[event.type];
      if (!marker) continue;
      out.push({
        id: event.id,
        eventNumber: index + 1,
        position: replayMarkerPosition(event.sequence, scale),
        type: event.type,
        color: marker.color,
        label: `${marker.label} — Turn ${event.turn}`,
      });
    }
    return out;
  }, [events, minSequence, maxSequence, positions]);

  return moments.length ? (
    <MomentTrack moments={moments} onSeek={onSeek} />
  ) : null;
}

// Keep the marks at their recorded positions. Only the touch targets coalesce.
function groupMoments(moments: readonly IKeyMoment[], width: number) {
  const groups: { centre: number; items: IKeyMoment[] }[] = [];
  for (const moment of moments) {
    const centre = Math.max(22, Math.min(width - 22, moment.position * width));
    const last = groups.at(-1);
    if (last && centre - last.centre < 44) last.items.push(moment);
    else groups.push({ centre, items: [moment] });
  }
  return groups;
}

function MomentTrack({
  moments,
  onSeek,
}: {
  readonly moments: readonly IKeyMoment[];
  readonly onSeek: KeyMomentMarkersProps['onSeek'];
}) {
  const track = React.useRef<HTMLDivElement>(null);
  const [width, setWidth] = React.useState(0);
  const [open, setOpen] = React.useState<string | null>(null);
  React.useLayoutEffect(() => {
    const el = track.current;
    if (!el) return;
    const measure = () => setWidth(el.clientWidth);
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const groups = useMemo(
    () => groupMoments(moments, width || 1024),
    [moments, width],
  );
  const close = () => setOpen(null);
  const seek = (moment: IKeyMoment) => {
    close();
    onSeek(moment.position);
  };
  return (
    <div
      ref={track}
      className="pointer-events-none absolute inset-0"
      data-testid="key-moment-markers"
    >
      {moments.map((moment) => (
        <span
          key={moment.id}
          aria-hidden="true"
          className={`absolute bottom-2 h-5 w-1 -translate-x-1/2 rounded-full bg-current ${moment.color}`}
          style={{ left: `${moment.position * 100}%` }}
        />
      ))}
      {groups.map(({ centre, items }) => {
        const first = items[0];
        const grouped = items.length > 1;
        const expanded = grouped && open === first.id;
        const label = grouped ? `${items.length} key moments` : first.label;
        return (
          <React.Fragment key={first.id}>
            <button
              type="button"
              data-testid={
                grouped ? undefined : `key-moment-marker-${first.id}`
              }
              data-event-type={grouped ? undefined : first.type}
              className={`pointer-events-auto absolute top-0 flex size-11 cursor-pointer items-start justify-center p-0! text-xs font-semibold ${grouped ? '' : first.color}`}
              style={{
                left: width ? centre : `${first.position * 100}%`,
                transform: 'translateX(-50%)',
              }}
              title={label}
              aria-label={label}
              aria-expanded={grouped ? expanded : undefined}
              aria-haspopup={grouped ? 'dialog' : undefined}
              onClick={(event) => {
                event.stopPropagation();
                if (grouped) setOpen(first.id);
                else seek(first);
              }}
            >
              {grouped && items.length}
            </button>
            {expanded && (
              <BattleDialog at="playback" label="Key Moments" onCancel={close}>
                <BattleHeading icon="list" label="Key Moments">
                  <BattleAction
                    icon="close"
                    label="Close key moments"
                    onClick={close}
                  />
                </BattleHeading>
                <div data-battle-scroll>
                  {items.map((moment) => (
                    <BattleSection key={moment.id}>
                      <button
                        type="button"
                        className="flex min-h-11 w-full items-center gap-2 text-left text-sm"
                        data-testid={`key-moment-marker-${moment.id}`}
                        data-event-type={moment.type}
                        onClick={() => seek(moment)}
                      >
                        <span
                          aria-hidden="true"
                          className={`size-2 shrink-0 rounded-full bg-current ${moment.color}`}
                        />
                        {moment.label} · Event {moment.eventNumber}
                      </button>
                    </BattleSection>
                  ))}
                </div>
              </BattleDialog>
            )}
          </React.Fragment>
        );
      })}
    </div>
  );
}
