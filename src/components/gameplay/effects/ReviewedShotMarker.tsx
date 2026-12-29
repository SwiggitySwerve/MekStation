import React from 'react';

import { useAnimationQueue } from '@/stores/useAnimationQueue';
import { TokenUnitType, type IUnitToken } from '@/types/gameplay';
import { coordToKey } from '@/utils/gameplay/hexMath';

import type { IShotResult } from '../turnSequence/TurnReadout';

import {
  isTokenVisibleToViewer,
  viewerKnownTokenPosition,
} from '../fogVisibility';
import { useShotPlacement } from '../HexMapDisplay/CoverShotPreview.layout';
import {
  overlayHexCenter,
  ScreenSizedOverlay,
} from '../HexMapDisplay/Overlays.tabletopAnchor';
import {
  TabletopFootprintsContext,
  useTabletopScale,
} from '../HexMapDisplay/TabletopContext';
import { rectsOverlap } from '../tabletop/labelReserve';
import { tabletopLabelModelBounds } from '../tabletop/TabletopLabels.modelBounds';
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
  const { projection, place } = useShotPlacement();
  const scene = React.useContext(TabletopFootprintsContext);
  const scale = useTabletopScale();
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
  // The badge stays screen-sized, but the base and facing arrow grow with
  // the map. Keep the short pointer below the same outline the names avoid.
  const bottom =
    projection &&
    roll &&
    !outcome.coverDamage &&
    !target.isDestroyed &&
    target.unitType === TokenUnitType.Mech
      ? tabletopLabelModelBounds(target, projection.rotationStep).bottom * scale
      : 0;
  const offset = roll ? Math.max(22, Math.ceil(bottom) + 18) : 16;
  const width = roll ? 78 : 20;
  let badge = { x: 0, y: offset };
  // A neighbouring unit's tag can occupy the usual spot below this target.
  // Use the same free space as a shot preview, keeping the roll unchanged.
  if (projection && scene) {
    const center = projection.screen(hex);
    const bounds = {
      x: center.x * scale - width / 2,
      y: center.y * scale + offset - 10,
      width,
      height: 20,
    };
    if (scene.occupied.some((rect) => rectsOverlap(rect, bounds))) {
      badge = place(hex, width, 'roll') ?? badge;
    }
  }
  const pointer = bottom ? 'M0 -10V-16' : roll ? 'M0 -13V-19' : 'M0 -9V-13';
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
            {badge.x !== 0 && (
              <line
                x1={Math.sign(badge.x) * 10}
                y1={0}
                x2={badge.x}
                y2={badge.y}
                strokeWidth={1.5}
              />
            )}
            <g transform={`translate(${badge.x} ${badge.y})`}>
              {badge.x === 0 && (
                <path
                  d={pointer}
                  transform={badge.y < 0 ? 'scale(1 -1)' : undefined}
                  strokeWidth={1.5}
                />
              )}
              <rect
                x={-width / 2}
                y={-10}
                width={width}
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
