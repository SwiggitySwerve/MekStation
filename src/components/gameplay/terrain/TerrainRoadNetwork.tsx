/**
 * Terrain Road Network
 *
 * Draws a road (or bridge deck) on a hex as segments from the hex centre
 * to the edge midpoint toward every neighbouring road, bridge or
 * pavement hex, so roads read as continuous across the board. A road
 * with no linked neighbour draws straight through north-south.
 *
 * Drawn in board coordinates (the same space as `hexToPixel`).
 */

import React from 'react';

import type { IHexCoordinate } from '@/types/gameplay';

import { hexNeighbors } from '@/utils/gameplay/hexMath';

import { hexToPixel } from '../HexMapDisplay/renderHelpers';
import { BRIDGE, ROAD, routedDirections } from './TerrainRoadNetwork.model';

interface Segment {
  readonly direction: number;
  readonly x2: number;
  readonly y2: number;
}

function segmentsFor(
  hex: IHexCoordinate,
  center: { x: number; y: number },
  directions: readonly number[],
): readonly Segment[] {
  const neighbors = hexNeighbors(hex);
  return directions.map((direction) => {
    const neighbor = hexToPixel(neighbors[direction]);
    return {
      direction,
      x2: (center.x + neighbor.x) / 2,
      y2: (center.y + neighbor.y) / 2,
    };
  });
}

interface StrokeSpec {
  readonly color: string;
  readonly width: number;
  readonly dash?: string;
}

function SegmentPass({
  center,
  segments,
  stroke,
  offset = 0,
  opacity,
  testIdPrefix,
}: {
  readonly center: { x: number; y: number };
  readonly segments: readonly Segment[];
  readonly stroke: StrokeSpec;
  readonly offset?: number;
  readonly opacity?: number;
  /** When set, each segment line carries `<prefix><direction>`. */
  readonly testIdPrefix?: string;
}): React.ReactElement {
  return (
    <g
      stroke={stroke.color}
      strokeWidth={stroke.width}
      strokeDasharray={stroke.dash}
      strokeLinecap="butt"
      opacity={opacity}
      transform={offset ? `translate(${offset} ${offset * 1.2})` : undefined}
    >
      {segments.map((segment) => (
        <line
          key={segment.direction}
          x1={center.x}
          y1={center.y}
          x2={segment.x2}
          y2={segment.y2}
          data-testid={
            testIdPrefix ? `${testIdPrefix}${segment.direction}` : undefined
          }
        />
      ))}
      {!stroke.dash && (
        <circle
          cx={center.x}
          cy={center.y}
          r={stroke.width / 2}
          fill={stroke.color}
          stroke="none"
        />
      )}
    </g>
  );
}

export function TerrainRoadNetwork({
  hex,
  x,
  y,
  directions,
  bridge,
}: {
  readonly hex: IHexCoordinate;
  readonly x: number;
  readonly y: number;
  readonly directions: readonly number[];
  readonly bridge: boolean;
}): React.ReactElement {
  const center = { x, y };
  const routed = routedDirections(directions);
  const segments = segmentsFor(hex, center, routed);
  const testIdPrefix = `terrain-road-segment-${hex.q}-${hex.r}-`;
  return (
    <g
      pointerEvents="none"
      data-testid={`terrain-road-${hex.q}-${hex.r}`}
      data-road-kind={bridge ? 'bridge' : 'road'}
      data-road-directions={routed.join(',')}
    >
      {bridge ? (
        <>
          <SegmentPass
            center={center}
            segments={segments}
            stroke={BRIDGE.shadow}
            offset={3}
            opacity={0.35}
          />
          <SegmentPass
            center={center}
            segments={segments}
            stroke={BRIDGE.rail}
            testIdPrefix={testIdPrefix}
          />
          <SegmentPass
            center={center}
            segments={segments}
            stroke={BRIDGE.deck}
          />
          <SegmentPass
            center={center}
            segments={segments}
            stroke={BRIDGE.planks}
          />
        </>
      ) : (
        <>
          <SegmentPass
            center={center}
            segments={segments}
            stroke={ROAD.shoulder}
            testIdPrefix={testIdPrefix}
          />
          <SegmentPass
            center={center}
            segments={segments}
            stroke={ROAD.asphalt}
          />
          <SegmentPass
            center={center}
            segments={segments}
            stroke={ROAD.centre}
            opacity={0.85}
          />
        </>
      )}
    </g>
  );
}
