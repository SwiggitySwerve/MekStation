/**
 * Display boundary for a contact the viewer cannot currently see
 * (`isTokenVisibleToViewer` false). The token still carries the unit's real
 * name, type, weight, live position, heading and status; none of it may be
 * drawn or announced. Only the displayed (last known) hex survives, behind a
 * neutral stale-contact symbol.
 *
 * @spec openspec/specs/tactical-map-interface/spec.md
 */
import React from 'react';

import type { Facing, IHexCoordinate, IUnitToken } from '@/types/gameplay';

import { DestroyedCrossOverlay } from './tokenVisuals';
import { renderFogMarker } from './UnitTokenForType.effects';

export function formatUnknownContactAriaLabel({
  token,
  displayPosition,
  isometricVisibilityLabel,
}: {
  readonly token: IUnitToken;
  readonly displayPosition: IHexCoordinate;
  readonly isometricVisibilityLabel: string;
}): string {
  const positionLabel =
    token.fogStatus === 'lastKnown'
      ? 'last known position'
      : 'contact position';
  return [
    'Unknown contact',
    `${positionLabel} ${displayPosition.q},${displayPosition.r}`,
    'not currently visible',
    isometricVisibilityLabel || null,
  ]
    .filter((part): part is string => Boolean(part))
    .join('; ');
}

/**
 * Neutral body: no side colour, silhouette, live facing or status.
 *
 * `destroyed` must come from the reduced event projection (the fog filter
 * delivers `UnitDestroyed` for out-of-sight units), never `token.isDestroyed`.
 * `observedFacing` is the last observed facing from `fogContactFromToken`;
 * null draws no heading wedge.
 */
export function UnknownContactSymbol({
  token,
  destroyed,
  observedFacing,
}: {
  readonly token: IUnitToken;
  readonly destroyed: boolean;
  readonly observedFacing: Facing | null;
}): React.ReactElement {
  return (
    <g data-testid={`unknown-contact-${token.unitId}`}>
      <circle
        r={20}
        fill="#334155"
        fillOpacity={0.35}
        stroke="#94a3b8"
        strokeWidth={1.5}
        strokeDasharray="4 3"
      />
      {observedFacing !== null && (
        <LastObservedWedge unitId={token.unitId} facing={observedFacing} />
      )}
      {renderFogMarker(token)}
      {destroyed && <DestroyedCrossOverlay xRadius={14} strokeWidth={3} />}
    </g>
  );
}

/** Subtle neutral notch on the contact ring, pointing at the observed facing. */
function LastObservedWedge({
  unitId,
  facing,
}: {
  readonly unitId: string;
  readonly facing: Facing;
}): React.ReactElement {
  const degrees = ((Number(facing) % 6) * 60 + 360) % 360;
  return (
    <path
      data-testid={`last-observed-wedge-${unitId}`}
      d="M -5 -18 L 0 -25 L 5 -18 Z"
      fill="#94a3b8"
      fillOpacity={0.55}
      transform={`rotate(${degrees})`}
      pointerEvents="none"
      aria-hidden="true"
    />
  );
}
