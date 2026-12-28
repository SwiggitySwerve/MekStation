import React, { useEffect, useRef, useState } from 'react';

import { getStatusColor } from './recordSheet.helpers';
import { SHEET_NUMBER, SHEET_TONE } from './RecordSheetPanels.styles';

const FLASH_MS = 400;

interface RemainingPointsProps {
  readonly current: number;
  readonly max: number;
  /** Damage events so far. Each increase flashes the number once. */
  readonly flashCount?: number;
  /** Wait before a flash, so structure can flash after armor. */
  readonly flashDelayMs?: number;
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

  const damaged = current < max;
  return (
    <span
      className={`relative ${SHEET_NUMBER} ${damaged ? getStatusColor(current, max) : SHEET_TONE.text}`}
      data-flashing={isFlashing || undefined}
    >
      {damaged ? `${current}/${max}` : current}
      {isFlashing && (
        <span
          aria-hidden="true"
          className="rounded-tag pointer-events-none absolute -inset-x-1 inset-y-0"
          style={{
            // The hatching marks the hit for players who cannot see the red.
            backgroundColor: 'rgba(239, 68, 68, 0.6)',
            backgroundImage:
              'repeating-linear-gradient(45deg, rgba(0,0,0,0.18) 0 4px, transparent 4px 8px)',
          }}
        />
      )}
    </span>
  );
}
