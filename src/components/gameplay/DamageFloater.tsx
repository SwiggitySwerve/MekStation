/**
 * Damage Number Floater
 *
 * SVG overlay that renders rising damage-number glyphs (e.g. `-12`)
 * above a unit's token whenever a `DamageApplied` event fires for it.
 * Lives inside the same `<svg>` as the hex map so the floaters move
 * with the map's pan / zoom.
 *
 * Per `add-damage-feedback-ui` task 8 + task 9.4:
 * - Each floater rises ~30 SVG units while fading from opacity 1 → 0
 *   over 1200ms (so the player can read the number).
 * - Multi-hit attacks (cluster weapons) stack with a 50ms stagger so
 *   the numbers fan upward instead of overlapping.
 * - A dark stroke keeps red armor and orange structure damage readable
 *   against both terrain and bright movement bands.
 * - `pointer-events="none"` so the floater never blocks token clicks.
 *
 * The component owns a small ref-based queue: each new entry pushed
 * via `damageQueue` becomes a floater, drained one-per-50ms.
 */

import React, {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';

import { usePrefersReducedMotion } from '@/hooks/useReducedMotion';

import { usePastEvents } from './effects/pastEvents';
import {
  ScreenSizedOverlay,
  useOverlayTabletopProjection,
} from './HexMapDisplay/Overlays.tabletopAnchor';
import {
  damageColor,
  PublishTagFeedback,
  useTagFeedback,
} from './tabletop/TagFeedback';

export interface DamageFloaterEntry {
  /** Unique id for React key reconciliation */
  readonly id: string;
  /** Damage amount (rendered as `-${amount}`) */
  readonly amount: number;
  /**
   * Variant: 'armor' (red) vs 'structure' (orange) so the player can distinguish at a glance which kind
   * of damage just landed.
   */
  readonly variant?: 'armor' | 'structure';
  /** Record-sheet location code (`CT`, `LA`, ...) shown after the number. */
  readonly location?: string;
}

export interface DamageFloaterProps {
  readonly unitId?: string;
  readonly killed?: boolean;
  readonly shutdown?: boolean;
  readonly unconscious?: boolean;
  /**
   * Ordered list of damage entries to animate. New entries are
   * detected by id (set difference) and animated; entries that
   * already animated, or were past when this mounted, are not replayed.
   */
  entries: readonly DamageFloaterEntry[];
  /** The unit carries a name tag above it, so start below the unit instead. */
  nameTagAbove?: boolean;
}

/**
 * In a replay, the id of the event at the playhead. Only that event's damage
 * floats, so jumping through the recording never replays the earlier hits.
 * Null in a live battle, where every new hit floats.
 */
export const DamagePlayheadContext = createContext<string | null>(null);

/**
 * Total floater lifespan in milliseconds. Slightly longer than the
 * spec's 800ms (task 8.1) to give the player room to read large
 * numbers during a busy turn.
 */
const FLOAT_MS = 1200;

/**
 * Vertical rise distance in SVG units. Locked at 30 per task 8.1
 * (~40 in the spec, but 30 reads better at the standard hex zoom).
 */
const RISE_PX = 30;

/** Baseline where a number starts, relative to the token's centre. */
const START_Y = -30;
const START_Y_BELOW = 46;

/**
 * Stagger between queued floaters in milliseconds. Locked at 50ms
 * per task 7.1 + 8.2.
 */
const STAGGER_MS = 50;

/** Numbers on screen together take separate lines, then a second column. */
const LINE_PX = 15;
const LINES_PER_COLUMN = 4;
const COLUMN_PX = 52;

// Computer turns resolve a whole volley in one render. Keep simultaneous
// totals on their own unit, with the individual hits in the battle record.
export const ComputerDamageContext = createContext(false);

export function useDamageMode(): {
  readonly playhead: string | null;
  readonly watching: boolean;
} {
  const computer = useContext(ComputerDamageContext);
  const playhead = useContext(DamagePlayheadContext);
  return { playhead, watching: computer || playhead !== null };
}

function damageLabel(hit: DamageFloaterEntry): string {
  return hit.location ? `-${hit.amount} ${hit.location}` : `-${hit.amount}`;
}

function totalDamage(active: readonly ActiveFloater[]): DamageFloaterEntry {
  const first = active[0].entry;
  return {
    id: first.id,
    amount: active.reduce((sum, { entry }) => sum + entry.amount, 0),
    variant: active.some(({ entry }) => entry.variant === 'structure')
      ? 'structure'
      : 'armor',
    location: active.every(({ entry }) => entry.location === first.location)
      ? first.location
      : undefined,
  };
}

interface ActiveFloater {
  readonly entry: DamageFloaterEntry;
  /** Place in the stack; a number keeps it until it fades. */
  readonly slot: number;
}

export function DamageFloater({
  entries,
  nameTagAbove = false,
  unitId,
  killed = false,
  shutdown = false,
  unconscious = false,
}: DamageFloaterProps): React.ReactElement | null {
  // SMIL ignores prefers-reduced-motion, so the rise/fade is gated here; the
  // number still shows, static, for the same dwell.
  const reducedMotion = usePrefersReducedMotion();
  const { playhead, watching } = useDamageMode();
  const tagged = useContext(PublishTagFeedback) !== null;
  const combine = watching || tagged;
  const [floaters, setFloaters] = useState<readonly ActiveFloater[]>([]);
  const isPast = usePastEvents();
  // Null until the first run, which takes over the hits already drawn. So does
  // the first run after the map opened its log again.
  const seen = useRef<{
    readonly ids: ReadonlySet<string>;
    readonly isPast: typeof isPast;
  } | null>(null);
  const timers = useRef(new Set<ReturnType<typeof setTimeout>>());

  useEffect(() => {
    const later = (run: () => void, ms: number): void => {
      const timer = setTimeout(() => {
        timers.current.delete(timer);
        run();
      }, ms);
      timers.current.add(timer);
    };
    const eligible =
      playhead === null
        ? entries
        : entries.filter((entry) => entry.id === playhead);
    const before = seen.current?.isPast === isPast ? seen.current.ids : null;
    const fresh = eligible.filter(({ id }) =>
      before ? !before.has(id) : !isPast(id),
    );
    // Forget hits the playhead moved off, so reaching them again shows them.
    seen.current = { ids: new Set(eligible.map(({ id }) => id)), isPast };

    if (combine) {
      // Retain individual ids until expiry, so a rewind can subtract exactly
      // the undone hits. A replay only ever displays the event at its cursor.
      const ids = seen.current.ids;
      const batch = fresh.map((entry) => ({ entry, slot: 0 }));
      setFloaters((current) => {
        const kept = current.filter(({ entry }) => ids.has(entry.id));
        if (!fresh.length && kept.length === current.length) return current;
        return [...kept, ...batch];
      });
      if (fresh.length)
        later(
          () =>
            setFloaters((current) =>
              current.filter((floater) => !batch.includes(floater)),
            ),
          FLOAT_MS,
        );
      return;
    }
    fresh.forEach((entry, index) =>
      later(() => {
        setFloaters((current) => {
          const others = current.filter(
            (floater) => floater.entry.id !== entry.id,
          );
          return [...others, { entry, slot: freeSlot(others) }];
        });
        later(
          () =>
            setFloaters((current) =>
              current.filter((floater) => floater.entry !== entry),
            ),
          FLOAT_MS,
        );
      }, index * STAGGER_MS),
    );
  }, [entries, isPast, playhead, combine]);

  useEffect(
    () => () => {
      timers.current.forEach(clearTimeout);
      timers.current.clear();
      seen.current = null;
    },
    [],
  );

  // A rewind can undo a hit whose number is still up.
  const remaining = floaters.filter(
    ({ entry }) =>
      (playhead === null || entry.id === playhead) &&
      entries.some((hit) => hit.id === entry.id),
  );
  const total =
    combine && remaining.length ? totalDamage(remaining) : undefined;
  const onPlate = useTagFeedback(unitId, {
    damage: total ? damageLabel(total) : '',
    structure: total?.variant === 'structure',
    killed,
    shutdown,
    unconscious,
  });
  const active = total ? [{ entry: total, slot: 0 }] : remaining;
  if (onPlate || active.length === 0) {
    return null;
  }

  return (
    <DamageReadout>
      {
        <g
          data-testid="damage-floater"
          data-floater-count={active.length}
          pointerEvents="none"
          aria-hidden="true"
        >
          {active.map(({ entry: floater, slot }) => {
            const fill = damageColor(floater.variant === 'structure');
            const { x, y } = stackOffset(slot);
            const startY = nameTagAbove ? START_Y_BELOW + y : START_Y - y;
            return (
              <g
                key={floater.id}
                data-testid="damage-floater-entry"
                data-variant={floater.variant ?? 'armor'}
                data-location={floater.location}
                data-reduced-motion={reducedMotion ? 'true' : undefined}
                pointerEvents="none"
              >
                <text
                  x={x}
                  y={startY}
                  textAnchor="middle"
                  fontSize={14}
                  fontWeight="bold"
                  fill={fill}
                  // Outline for legibility on any tile color (task 9.4): SVG
                  // `filter` is not universally supported for tests.
                  stroke="#181a1d"
                  strokeLinejoin="round"
                  strokeWidth={4}
                  paintOrder="stroke"
                  pointerEvents="none"
                >
                  {damageLabel(floater)}
                  {!reducedMotion && (
                    <>
                      <animate
                        attributeName="y"
                        from={startY}
                        to={startY - RISE_PX}
                        dur={`${FLOAT_MS}ms`}
                        fill="freeze"
                      />
                      <animate
                        attributeName="opacity"
                        from={1}
                        to={0}
                        dur={`${FLOAT_MS}ms`}
                        fill="freeze"
                      />
                    </>
                  )}
                </text>
              </g>
            );
          })}
        </g>
      }
    </DamageReadout>
  );
}

/** Subscribe to the camera only while numbers are on screen. */
function DamageReadout({
  children,
}: React.PropsWithChildren): React.ReactElement {
  const projection = useOverlayTabletopProjection();
  return (
    <ScreenSizedOverlay projection={projection} anchor={{ x: 0, y: 0 }}>
      {() => children}
    </ScreenSizedOverlay>
  );
}

function freeSlot(floaters: readonly ActiveFloater[]): number {
  const taken = new Set(floaters.map((floater) => floater.slot));
  let slot = 0;
  while (taken.has(slot)) slot += 1;
  return slot;
}

/** Columns alternate right and left of the first so the stack stays centred. */
function stackOffset(slot: number): { readonly x: number; readonly y: number } {
  const column = Math.floor(slot / LINES_PER_COLUMN);
  const side = column % 2 === 1 ? 1 : -1;
  return {
    x: Math.ceil(column / 2) * side * COLUMN_PX,
    y: (slot % LINES_PER_COLUMN) * LINE_PX,
  };
}

export default DamageFloater;
