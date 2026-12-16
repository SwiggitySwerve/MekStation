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

/** Fallback through-route for an isolated road: north (0) and south (3). */
const ISOLATED_ROAD_DIRECTIONS: readonly number[] = [0, 3];

const ROAD = {
  shoulder: { color: '#4f555a', width: 12.5 },
  asphalt: { color: '#6e757a', width: 10 },
  centre: { color: '#d8d0b2', width: 0.9, dash: '3.5 3.5' },
};

const BRIDGE = {
  shadow: { color: '#1b2328', width: 14 },
  rail: { color: '#4f4335', width: 14 },
  deck: { color: '#ae9b7e', width: 10.5 },
  planks: { color: '#8f7d63', width: 10.5, dash: '1.2 3' },
};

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
  const routed = directions.length > 0 ? directions : ISOLATED_ROAD_DIRECTIONS;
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
