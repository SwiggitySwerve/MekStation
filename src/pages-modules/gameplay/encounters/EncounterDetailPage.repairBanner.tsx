/**
 * Encounter Detail Page — Broken-Reference Repair Banner
 *
 * Renders above the existing form when either side of the encounter has
 * a broken force reference (a forceId is stored on the row but the
 * hydrated `playerForce`/`opponentForce` came back null because the
 * referenced force was deleted).
 *
 * Per affected slot:
 *  - One banner row that says which side lost its force.
 *  - One "Clear Missing X Force" button that routes through the
 *    relevant clear-action on `useEncounterStore`:
 *      * Player slot   → `clearPlayerForce(id)` → DELETE
 *                        `/api/encounters/[id]/player-force`
 *      * Opponent slot → `clearOpponentForce(id)` (existing).
 *  - After a successful click, the banner reloads the encounter list
 *    so the cleared row's banner disappears (the hydrated encounter no
 *    longer reports either side as missing).
 */

import { useState } from 'react';

import { Button, Notice } from '@/components/ui';
import { useEncounterSelector } from '@/stores/useEncounterStore';

export interface EncounterRepairBannerProps {
  readonly encounterId: string;
  /** Stored player forceId — non-null when the slot is broken. */
  readonly missingPlayerForceId: string | null;
  /** Stored opponent forceId — non-null when the slot is broken. */
  readonly missingOpponentForceId: string | null;
}

/** The warning and clear button for one side whose force was deleted. */
function MissingForceRow({
  side,
  onClear,
}: {
  readonly side: 'player' | 'opponent';
  readonly onClear: () => Promise<unknown>;
}): React.ReactElement {
  // "In flight" flag so the operator can't double-click the button while the
  // DELETE is mid-air. Each row has its own, because clearing one side does
  // not block clearing the other.
  const [isClearing, setIsClearing] = useState(false);

  const handleClear = async () => {
    setIsClearing(true);
    try {
      // The store action calls `loadEncounters()` on success, which
      // refreshes the cached encounter — the side's force flips back to
      // undefined and the banner condition no longer matches, so the row
      // unmounts on next render.
      await onClear();
    } finally {
      setIsClearing(false);
    }
  };

  return (
    <div
      className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between"
      data-testid={`repair-banner-${side}`}
    >
      <p className="text-sm">The {side} force of this encounter was deleted.</p>
      <Button
        onClick={handleClear}
        disabled={isClearing}
        data-testid={`clear-missing-${side}-force-btn`}
      >
        {isClearing
          ? 'Clearing...'
          : `Clear Missing ${side === 'player' ? 'Player' : 'Opponent'} Force`}
      </Button>
    </div>
  );
}

export function EncounterRepairBanner({
  encounterId,
  missingPlayerForceId,
  missingOpponentForceId,
}: EncounterRepairBannerProps): React.ReactElement | null {
  const clearPlayerForce = useEncounterSelector(
    (state) => state.clearPlayerForce,
  );
  const clearOpponentForce = useEncounterSelector(
    (state) => state.clearOpponentForce,
  );

  // Render nothing when both sides are clean — keeps the banner from
  // claiming vertical space on the detail page in the common case.
  if (!missingPlayerForceId && !missingOpponentForceId) {
    return null;
  }

  return (
    <Notice
      tone="warning"
      title="Force Missing"
      className="mb-6"
      data-testid="encounter-repair-banner"
    >
      <div className="flex flex-col gap-3">
        {missingPlayerForceId && (
          <MissingForceRow
            side="player"
            onClear={() => clearPlayerForce(encounterId)}
          />
        )}

        {missingOpponentForceId && (
          <MissingForceRow
            side="opponent"
            onClear={() => clearOpponentForce(encounterId)}
          />
        )}
      </div>
    </Notice>
  );
}
