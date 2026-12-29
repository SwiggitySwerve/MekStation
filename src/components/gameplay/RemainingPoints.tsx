import React, { useEffect, useRef, useState } from 'react';

import { getStatusColor, pointsLost } from './recordSheet.helpers';
import { SHEET_NUMBER, SHEET_TONE } from './RecordSheetPanels.styles';

const FLASH_MS = 400;

interface RemainingPointsProps {
  readonly current: number;
  readonly max: number;
  /** Damage events so far. Each increase flashes the number once. */
  readonly flashCount?: number;
  /** Wait before a flash, so structure can flash after armor. */
  readonly flashDelayMs?: number;
  /** The battle matrix can move a maximum below the reading or offscreen. */
  readonly overview?: boolean;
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
  overview = false,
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
      className={`relative ${overview ? 'tabular-nums' : SHEET_NUMBER} ${damaged ? getStatusColor(current, max) : SHEET_TONE.text}`}
      data-flashing={isFlashing || undefined}
    >
      {overview && damaged ? (
        <>
          {current}
          <span data-point-maximum="">/{max}</span>
          {max > 0 && (
            <span aria-hidden="true" data-points-left="">
              <span style={{ width: `${(100 * current) / max}%` }} />
            </span>
          )}
        </>
      ) : damaged ? (
        `${current}/${max}`
      ) : (
        current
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
