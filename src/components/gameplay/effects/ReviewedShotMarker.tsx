/** @spec openspec/changes/immersive-mobile-battle/specs/tactical-map-interface/spec.md */
import React from 'react';

import type { IUnitToken } from '@/types/gameplay';

import { useAnimationQueue } from '@/stores/useAnimationQueue';
import { coordToKey } from '@/utils/gameplay/hexMath';

import type { IShotResult } from '../turnSequence/TurnReadout';

import {
  isTokenVisibleToViewer,
  viewerKnownTokenPosition,
} from '../fogVisibility';
import {
  overlayHexCenter,
  ScreenSizedOverlay,
  useOverlayTabletopProjection,
} from '../HexMapDisplay/Overlays.tabletopAnchor';
import { ShotOutcomeKind } from '../turnSequence/shotOutcome';

interface IReviewedShotMarkerProps {
  readonly result: IShotResult;
  readonly tokens: readonly IUnitToken[];
  readonly mapId: string;
}

/** The text review owns the announcement. A mark points at the currently
 * visible target, or at the exact piece of cover recorded as damaged.
 * No origin, trajectory or hit location is inferred from a miss. */
export function ReviewedShotMarker({
  result,
  tokens,
  mapId,
}: IReviewedShotMarkerProps): React.ReactElement | null {
  const projection = useOverlayTabletopProjection();
  const playing = useAnimationQueue((s) =>
    s.active.some(
      (a) =>
        a.kind === 'effect' &&
        a.mapId === mapId &&
        a.eventSequence === result.sequence,
    ),
  );
  const { shot, outcome } = result;
  const target = tokens.find((t) => t.unitId === shot.targetId);
  if (playing || !target || !isTokenVisibleToViewer(target)) return null;
  const hex = outcome.coverDamage?.hex ?? viewerKnownTokenPosition(target);
  if (!hex) return null;
  const absorbed = outcome.kind === ShotOutcomeKind.CoverAbsorbed;
  const ink = absorbed
    ? 'var(--tactical-warning)'
    : shot.hit
      ? 'var(--tactical-text-strong)'
      : 'var(--tactical-primary)';
  const roll =
    outcome.margin === undefined ? null : `${shot.roll} / ${shot.toHitNumber}+`;
  return (
    <g
      data-testid="reviewed-shot-marker"
      data-outcome={outcome.kind}
      data-hex={coordToKey(hex)}
      data-sequence={result.sequence}
      aria-hidden="true"
      pointerEvents="none"
    >
      <ScreenSizedOverlay
        projection={projection}
        anchor={overlayHexCenter(projection, hex)}
      >
        {({ x, y }) => (
          <g
            transform={`translate(${x} ${y})`}
            stroke={ink}
            fill="var(--tactical-surface)"
          >
            <g transform={roll ? 'translate(0 22)' : 'translate(0 16)'}>
              <path d={roll ? 'M0 -13V-19' : 'M0 -9V-13'} strokeWidth={1.5} />
              <rect
                x={roll ? -39 : -10}
                y={-10}
                width={roll ? 78 : 20}
                height={20}
                rx={10}
                fillOpacity={0.95}
              />
              <path
                transform={roll ? 'translate(-27 0)' : undefined}
                d={
                  absorbed
                    ? 'M0 -5 4 -3V0Q4 3 0 5Q-4 3 -4 0V-3Z'
                    : shot.hit
                      ? 'M-4 0H4M0 -4V4'
                      : 'M-3 -3L3 3M-3 3L3 -3'
                }
                strokeWidth={1.8}
                strokeLinecap="round"
                fill="none"
              />
              {roll && (
                <text
                  x={8}
                  dominantBaseline="central"
                  textAnchor="middle"
                  fontSize={12}
                  fontWeight={700}
                  stroke="none"
                  fill={ink}
                >
                  {roll}
                </text>
              )}
            </g>
          </g>
        )}
      </ScreenSizedOverlay>
    </g>
  );
}
