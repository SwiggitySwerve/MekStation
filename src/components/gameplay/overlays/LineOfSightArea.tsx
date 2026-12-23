/**
 * Passive, direct sight while planning. A sight line is a necessary
 * condition for ordinary direct fire. The combat projection still owns
 * range, arcs, indirect attacks and target eligibility.
 * @spec openspec/changes/immersive-mobile-battle/specs/tactical-map-interface/spec.md
 */
import React, { useId, useMemo } from 'react';

import type { IHexCoordinate } from '@/types/gameplay';

import { MAP_SIGHT_PAINT } from '@/constants/mapOverlays';
import { coordToKey, hexDistance, hexEquals } from '@/utils/gameplay/hexMath';
import { losOptionsForEndpoints } from '@/utils/gameplay/lineOfSight.occupied';
import { classifyLOS } from '@/utils/overlays/losClassifier';

import type { IMapLosContext } from '../HexMapDisplay/HexMapDisplay.hoverLos';

import {
  overlayHexCenter,
  useOverlayTabletopProjection,
} from '../HexMapDisplay/Overlays.tabletopAnchor';
import { hexPath } from '../HexMapDisplay/renderHelpers';
import { useMapFillStrengths } from '../HexMapDisplay/useMapFillStrengths';
import { areaBoundary } from './areaBoundary';

interface ISightAreaProps {
  readonly hexes: readonly IHexCoordinate[];
  readonly origin: IHexCoordinate;
  readonly sight: IMapLosContext;
}

function sightCells({ hexes, origin, sight }: ISightAreaProps) {
  const { context, observerId, targets, units } = sight;
  const blocked = new Set<string>();
  const visible = [];
  const empty = losOptionsForEndpoints(context, observerId, undefined, units);
  for (const hex of hexes) {
    if (hexEquals(hex, origin)) continue;
    const key = coordToKey(hex);
    const target = targets.get(key);
    const losOptions =
      target === undefined
        ? empty
        : losOptionsForEndpoints(context, observerId, target, units);
    const { state } = classifyLOS(origin, hex, context.grid, { losOptions });
    if (state === 'blocked') blocked.add(key);
    else visible.push({ key, hex, state, distance: hexDistance(origin, hex) });
  }
  return { visible, blocked };
}

export const LineOfSightArea = React.memo(function LineOfSightArea({
  hexes,
  origin,
  sight,
}: ISightAreaProps): React.ReactElement {
  const pattern = useId();

  const projection = useOverlayTabletopProjection();
  const strength = useMapFillStrengths().sight;
  const { visible, blocked } = useMemo(
    () => sightCells({ hexes, origin, sight }),
    [hexes, origin, sight],
  );
  const boundary = useMemo(
    () =>
      areaBoundary(
        visible.map((c) => c.hex),
        blocked,
        projection,
      ),
    [visible, blocked, projection],
  );
  const from = coordToKey(origin);
  return (
    <g
      key={from}
      data-testid="los-area"
      data-origin={from}
      pointerEvents="none"
      role="group"
      aria-label={`Line of sight from ${from}. Yellow is clear, dotted yellow is partial. Untinted hexes are blocked.`}
    >
      <defs>
        <pattern
          id={pattern}
          width="10"
          height="10"
          patternUnits="userSpaceOnUse"
        >
          <rect
            width="10"
            height="10"
            fill={MAP_SIGHT_PAINT.fill}
            opacity={strength * (2 / 3)}
          />
          <circle
            cx="5"
            cy="5"
            r="1.6"
            fill={MAP_SIGHT_PAINT.dot}
            opacity=".78"
          />
        </pattern>
      </defs>

      {visible.map(({ key, hex, state, distance }) => {
        const center = overlayHexCenter(projection, hex);
        const clear = state === 'clear';
        return (
          <path
            key={key}
            data-testid={`sight-hex-${key}`}
            data-sight={state}
            d={hexPath(center.x, center.y)}
            role="img"
            aria-label={`${state} sight at ${key}`}
            fill={clear ? MAP_SIGHT_PAINT.fill : `url(#${pattern})`}
            fillOpacity={clear ? strength : 1}
            data-map-key={clear ? 'sight-clear' : 'sight-partial'}
            style={{ animationDelay: `${Math.min(260, distance * 26)}ms` }}
          />
        );
      })}
      {boundary && (
        <path
          d={boundary}
          stroke={MAP_SIGHT_PAINT.fill}
          fill="none"
          strokeWidth={2}
          vectorEffect="non-scaling-stroke"
          strokeLinecap="round"
        />
      )}
    </g>
  );
});
