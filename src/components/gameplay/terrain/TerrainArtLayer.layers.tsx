import React from 'react';

import type {
  IHexCoordinate,
  ITerrainFeature,
  TerrainType,
} from '@/types/gameplay';
import type { TerrainVisualKey } from '@/utils/terrain/terrainVisualMap';

import { HEX_SIZE } from '@/constants/hexMap';

import {
  flatFillFor,
  type TerrainArtStack,
  type TerrainSymbolState,
} from './TerrainArtLayer.model';
import {
  type ITerrainRelief,
  featureTextureSymbolId,
  symbolIdForHex,
} from './TerrainCartography.model';

const ART_SIZE = 80;
const ART_HALF = ART_SIZE / 2;
const SECONDARY_ART_OPACITY = 0.75;
/** Inset of the pale inner hex line that pairs with the dark grid line. */
const PRINT_LINE_INSET = 1.4;
const PRINT_LINE_COLOR = '#f2ecda';

/**
 * Dark outer grid rule drawn by `HexCell` over illustrated terrain.
 * Thin and translucent so it reads like a printed map grid.
 */
export const TERRAIN_GRID_STROKE = {
  color: '#2b3127',
  opacity: 0.5,
  width: 0.75,
} as const;

interface TerrainContourSegment {
  readonly edgeIndex: number;
  readonly x1: number;
  readonly y1: number;
  readonly x2: number;
  readonly y2: number;
  readonly color: string;
  readonly width: number;
}

interface TerrainLayerCoordinates {
  readonly hex: IHexCoordinate;
  readonly x: number;
  readonly y: number;
}

interface TerrainFallbackGroupProps {
  readonly hex: IHexCoordinate;
  readonly pathD: string;
  readonly fill: string;
}

interface TerrainBaseLayerProps extends TerrainLayerCoordinates {
  readonly stack: TerrainArtStack;
  readonly symbolState: TerrainSymbolState;
  readonly firstFeature: ITerrainFeature | undefined;
  readonly pathD: string;
}

type TerrainSecondaryLayerProps = TerrainBaseLayerProps;

interface TerrainContourLinesProps {
  readonly hex: IHexCoordinate;
  readonly contours: readonly TerrainContourSegment[];
}

function secondaryOpacity(key: TerrainVisualKey): number {
  return key.includes('woods') || key === 'rubble' ? SECONDARY_ART_OPACITY : 1;
}

export function TerrainFallbackGroup({
  hex,
  pathD,
  fill,
}: TerrainFallbackGroupProps): React.ReactElement {
  return (
    <g data-testid={`terrain-art-${hex.q}-${hex.r}`} data-fallback="true">
      <path d={pathD} fill={fill} data-terrain-fallback="true" />
    </g>
  );
}

export function TerrainBaseLayer({
  hex,
  x,
  y,
  stack,
  symbolState,
  firstFeature,
  pathD,
}: TerrainBaseLayerProps): React.ReactElement | null {
  if (stack.base && !symbolState.useBaseFallback) {
    return (
      <use
        href={`#${symbolIdForHex(stack.base, hex)}`}
        x={x - ART_HALF}
        y={y - ART_HALF}
        width={ART_SIZE}
        height={ART_SIZE}
        data-testid={`terrain-base-${hex.q}-${hex.r}`}
        data-visual-key={stack.base}
      />
    );
  }

  if (!symbolState.useBaseFallback || !firstFeature) return null;
  return (
    <path
      d={pathD}
      fill={flatFillFor(firstFeature) ?? '#f8fafc'}
      data-testid={`terrain-base-fallback-${hex.q}-${hex.r}`}
      data-terrain-fallback="true"
    />
  );
}

export function TerrainSecondaryLayer({
  hex,
  x,
  y,
  stack,
  symbolState,
  firstFeature,
  pathD,
}: TerrainSecondaryLayerProps): React.ReactElement | null {
  if (stack.secondary && !symbolState.useSecondaryFallback) {
    return (
      <use
        href={`#${symbolIdForHex(stack.secondary, hex)}`}
        x={x - ART_HALF}
        y={y - ART_HALF}
        width={ART_SIZE}
        height={ART_SIZE}
        opacity={secondaryOpacity(stack.secondary)}
        data-testid={`terrain-secondary-${hex.q}-${hex.r}`}
        data-visual-key={stack.secondary}
      />
    );
  }

  if (!symbolState.useSecondaryFallback || !firstFeature) return null;
  return (
    <path
      d={pathD}
      fill={flatFillFor(firstFeature) ?? '#78716c'}
      opacity={0.5}
      data-testid={`terrain-secondary-fallback-${hex.q}-${hex.r}`}
      data-terrain-fallback="true"
    />
  );
}

export function TerrainContourLines({
  hex,
  contours,
}: TerrainContourLinesProps): React.ReactElement {
  return (
    <>
      {contours.map((segment) => (
        <line
          key={`contour-${hex.q}-${hex.r}-${segment.edgeIndex}`}
          x1={segment.x1}
          y1={segment.y1}
          x2={segment.x2}
          y2={segment.y2}
          stroke={segment.color}
          strokeWidth={segment.width}
          strokeLinecap="round"
          pointerEvents="none"
          data-testid={`terrain-contour-${hex.q}-${hex.r}-${segment.edgeIndex}`}
          data-contour-delta={segment.width}
        />
      ))}
    </>
  );
}

export function TerrainFeatureTextureLayer({
  hex,
  x,
  y,
  types,
}: TerrainLayerCoordinates & {
  readonly types: readonly TerrainType[];
}): React.ReactElement {
  return (
    <>
      {types.map((type) => (
        <use
          key={type}
          href={`#${featureTextureSymbolId(type)}`}
          x={x - ART_HALF}
          y={y - ART_HALF}
          width={ART_SIZE}
          height={ART_SIZE}
          data-testid={`terrain-feature-${hex.q}-${hex.r}-${type}`}
          data-feature-type={type}
        />
      ))}
    </>
  );
}

export function TerrainReliefWash({
  hex,
  pathD,
  relief,
}: {
  readonly hex: IHexCoordinate;
  readonly pathD: string;
  readonly relief: ITerrainRelief | null;
}): React.ReactElement | null {
  if (!relief) return null;
  return (
    <path
      d={pathD}
      fill={relief.fill}
      opacity={relief.opacity}
      pointerEvents="none"
      data-testid={`terrain-relief-${hex.q}-${hex.r}`}
      data-relief={relief.kind}
    />
  );
}

function insetHexPath(cx: number, cy: number, size: number): string {
  const points: string[] = [];
  for (let i = 0; i < 6; i++) {
    const angle = (Math.PI / 180) * (60 * i);
    points.push(
      `${cx + size * Math.cos(angle)},${cy + size * Math.sin(angle)}`,
    );
  }
  return `M${points.join('L')}Z`;
}

/**
 * Pale inner hex line. Paired with the dark grid line drawn by
 * `HexCell`, it gives the board a printed double-rule edge that stays
 * readable over both light and dark terrain.
 */
export function TerrainPrintEdge({
  x,
  y,
}: {
  readonly x: number;
  readonly y: number;
}): React.ReactElement {
  return (
    <path
      d={insetHexPath(x, y, HEX_SIZE - PRINT_LINE_INSET)}
      fill="none"
      stroke={PRINT_LINE_COLOR}
      strokeOpacity={0.32}
      strokeWidth={0.6}
      pointerEvents="none"
    />
  );
}
