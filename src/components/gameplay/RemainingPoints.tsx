import React, { useEffect, useRef, useState } from 'react';

import { getStatusColor, pointsLost } from './recordSheet.helpers';
import { SHEET_NUMBER } from './RecordSheetPanels.styles';
import styles from './RemainingPoints.module.css';

const FLASH_MS = 400;

export function remainingPointsLabel(current: number, max: number): string {
  return pointsLost(current, max) ? `${current}/${max}` : String(current);
}

interface RemainingPointsProps {
  readonly current: number;
  readonly max: number;
  /** Damage events so far. Each increase flashes the number once. */
  readonly flashCount?: number;
  /** Wait before a flash, so structure can flash after armor. */
  readonly flashDelayMs?: number;
  /** The overview keeps fractions in the cell's spoken name and tooltip. */
  readonly overview?: 'reading' | 'lost';
}

/**
 * Armor, structure or troopers left, as a number. Damage reads "24/32" in its
 * status colour; an undamaged value stands alone, so the two differ without
 * colour too.
 */
export function RemainingPoints({
  current,
  max,
  flashCount = 0,
  flashDelayMs = 0,
  overview,
}: RemainingPointsProps): React.ReactElement {
  const lastSeenCount = useRef(flashCount);
  const [isFlashing, setIsFlashing] = useState(false);
  useEffect(() => {
    const hit = flashCount > lastSeenCount.current;
    lastSeenCount.current = flashCount;
    if (!hit) return undefined;
    const start = setTimeout(() => setIsFlashing(true), flashDelayMs);
    const end = setTimeout(() => setIsFlashing(false), flashDelayMs + FLASH_MS);
    return () => {
      clearTimeout(start);
      clearTimeout(end);
      setIsFlashing(false);
    };
  }, [flashCount, flashDelayMs]);

  const damaged = pointsLost(current, max);
  return (
    <span
      className={`relative ${overview ? 'tabular-nums' : SHEET_NUMBER} ${getStatusColor(current, max)}`}
      data-flashing={isFlashing || undefined}
    >
      {overview && damaged ? (
        <>
          {current}
          {overview === 'reading' && current > 0 && (
            <span className={styles.bar} aria-hidden="true" data-points-left="">
              <span style={{ width: `${(100 * current) / max}%` }} />
            </span>
          )}
        </>
      ) : (
        remainingPointsLabel(current, max)
      )}
      {isFlashing && (
        <span
          aria-hidden="true"
          className="bg-tactical-danger/60 rounded-tag pointer-events-none absolute -inset-x-1 inset-y-0"
          style={{
            // The hatching marks the hit for players who cannot see the red.
            maskImage:
              'repeating-linear-gradient(45deg, #000 0 4px, #0009 4px 8px)',
          }}
        />
      )}
    </span>
  );
}
