import React, { useEffect, useRef, useState } from 'react';

/**
 * Compact pip rail that renders per-location armor and internal structure as
 * individual dots, so the player can read damage at a glance ("3 of 8 armor
 * pips filled") without parsing numbers. Uses the tactical sheet's ink-steel
 * palette — cyan = armor, pale = structure, faint = empty, coral = destroyed —
 * at a dense 7×7 px size suitable for inline rendering inside
 * `LocationStatusRow`. Non-interactive by design.
 *
 * Rail caps the rendered pip count at 30 to protect the layout and shows an
 * ellipsis past it. If a location is destroyed every pip renders as coral.
 */
const ARMOR_PIP_RAIL_CAP = 30;

export interface ArmorPipRailProps {
  readonly label: string;
  readonly current: number;
  readonly max: number;
  readonly destroyed: boolean;
  readonly kind: 'armor' | 'structure';
  readonly testId: string;
  /**
   * Monotonic damage counter for this rail. When it increments, the rail plays
   * a 400ms red flash with diagonal hatching. The flash is delayed by
   * `flashDelayMs` so `LocationStatusRow` can sequence the armor rail →
   * structure rail animations.
   */
  readonly flashCount?: number;
  /** Delay (ms) before the flash starts. Used for sequencing. */
  readonly flashDelayMs?: number;
}

export function ArmorPipRail({
  label,
  current,
  max,
  destroyed,
  kind,
  testId,
  flashCount = 0,
  flashDelayMs = 0,
}: ArmorPipRailProps): React.ReactElement | null {
  // Track flashCount transitions — each increment triggers the 400ms red flash
  // overlay, optionally delayed by `flashDelayMs` so the parent can sequence
  // armor → structure. Dedupe against the last seen counter so re-renders with
  // the same value don't retrigger the pulse.
  const lastSeenCount = useRef(flashCount);
  const [isFlashing, setIsFlashing] = useState(false);
  useEffect(() => {
    if (flashCount > lastSeenCount.current) {
      lastSeenCount.current = flashCount;
      const startTimer = setTimeout(() => {
        setIsFlashing(true);
        const endTimer = setTimeout(() => setIsFlashing(false), 400);
        // capture end timer for cleanup via closure-local ref
        lastEndTimer.current = endTimer;
      }, flashDelayMs);
      return () => {
        clearTimeout(startTimer);
        if (lastEndTimer.current) clearTimeout(lastEndTimer.current);
      };
    }
    lastSeenCount.current = flashCount;
    return undefined;
  }, [flashCount, flashDelayMs]);
  const lastEndTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  if (max === 0) return null;
  const shown = Math.min(max, ARMOR_PIP_RAIL_CAP);
  const overflow = max > ARMOR_PIP_RAIL_CAP;
  const pips: React.ReactElement[] = [];
  // Structure pips use a square, armor pips use a circle so the two
  // rails stay visually distinguishable even at the compact size.
  const shapeClass = kind === 'armor' ? 'rounded-full' : 'rounded-sm';

  for (let i = 0; i < shown; i++) {
    const filled = i < current;
    const destroyedPip = destroyed;
    let bg = 'bg-tactical-text/[0.12]';
    if (destroyedPip) {
      bg = 'bg-tactical-danger';
    } else if (filled) {
      bg =
        kind === 'armor' ? 'bg-tactical-allied' : 'bg-tactical-text-secondary';
    }
    pips.push(
      <span
        key={i}
        aria-hidden="true"
        data-testid={`${testId}-pip-${i}`}
        data-filled={filled && !destroyedPip}
        data-destroyed={destroyedPip}
        className={`inline-block h-[7px] w-[7px] ${shapeClass} ${bg}`}
      />,
    );
  }

  return (
    <div
      className="relative flex items-center gap-1"
      data-testid={testId}
      data-flashing={isFlashing || undefined}
      aria-label={`${label}: ${current} of ${max}${destroyed ? ' (location destroyed)' : ''}`}
    >
      <span className="text-tactical-text-muted w-6 shrink-0 text-[9px] tracking-wide uppercase">
        {label}
      </span>
      <span className="relative flex flex-wrap items-center gap-[2px]">
        {pips}
        {isFlashing && (
          <span
            aria-hidden="true"
            data-testid={`${testId}-flash`}
            className="pointer-events-none absolute inset-0 rounded-sm"
            style={{
              // Diagonal hatch over the 60% red, so the flash does not rely
              // on colour alone.
              backgroundColor: 'rgba(239, 68, 68, 0.6)',
              backgroundImage:
                'repeating-linear-gradient(45deg, rgba(0,0,0,0.18) 0 4px, transparent 4px 8px)',
              opacity: 1,
              transition: 'opacity 400ms ease-out',
            }}
          />
        )}
      </span>
      {overflow && (
        <span className="text-text-theme-secondary text-[10px]">…</span>
      )}
    </div>
  );
}
