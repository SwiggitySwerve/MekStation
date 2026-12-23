import type { IHexCoordinate } from '@/types/gameplay/HexGridInterfaces';

import type { ILOSResult } from './lineOfSight.types';

import { cubeToAxial, hexAngle, hexDistance, hexEquals } from './hexMath';

/**
 * Calculate the LOS height at a specific point along the line.
 * Uses linear interpolation between shooter and target heights.
 */
export function interpolateLOSHeight(
  fromHeight: number,
  toHeight: number,
  totalDistance: number,
  currentDistance: number,
): number {
  if (totalDistance === 0) return fromHeight;
  const t = currentDistance / totalDistance;
  return fromHeight + (toHeight - fromHeight) * t;
}

export function terrainBlocksNonDiagramLOS(options: {
  readonly terrainHeight: number;
  readonly currentDistance: number;
  readonly shooterHeight: number;
  readonly targetDistance: number;
  readonly targetHeight: number;
}): boolean {
  const {
    currentDistance,
    shooterHeight,
    terrainHeight,
    targetDistance,
    targetHeight,
  } = options;
  const maxEndpointHeight = Math.max(shooterHeight, targetHeight);

  return (
    terrainHeight > maxEndpointHeight ||
    (currentDistance === 1 && terrainHeight > shooterHeight) ||
    (targetDistance === 1 && terrainHeight > targetHeight)
  );
}

/**
 * Whether a building, fuel tank or grounded DropShip top blocks LOS.
 * TacOps LOS1 compares against the sightline plus MegaMek's one-level unit
 * height correction (`LosEffects.java:1564-1580`); standard TW uses the
 * endpoint rule (`LosEffects.java:1581-1585`).
 */
export function structureBlocksLOS(options: {
  readonly structureTop: number;
  readonly losHeight: number;
  readonly tacOpsLosDiagram: boolean;
  readonly currentDistance: number;
  readonly shooterHeight: number;
  readonly targetDistance: number;
  readonly targetHeight: number;
}): boolean {
  if (options.tacOpsLosDiagram) {
    return options.structureTop >= options.losHeight + 1;
  }
  return terrainBlocksNonDiagramLOS({
    terrainHeight: options.structureTop,
    currentDistance: options.currentDistance,
    shooterHeight: options.shooterHeight,
    targetDistance: options.targetDistance,
    targetHeight: options.targetHeight,
  });
}

export function buildingBlocksNonDiagramLOS(options: {
  readonly buildingHeight: number;
  readonly currentDistance: number;
  readonly shooterHeight: number;
  readonly targetDistance: number;
  readonly targetHeight: number;
}): boolean {
  return terrainBlocksNonDiagramLOS({
    terrainHeight: options.buildingHeight,
    currentDistance: options.currentDistance,
    shooterHeight: options.shooterHeight,
    targetDistance: options.targetDistance,
    targetHeight: options.targetHeight,
  });
}

const LINE_PIXEL_NUDGE = 0.001;
const SQRT_3 = Math.sqrt(3);

function axialToLinePixel(coord: IHexCoordinate): { x: number; y: number } {
  return {
    x: coord.q * SQRT_3,
    y: 2 * coord.r + coord.q,
  };
}

function normalizeZero(value: number): number {
  return Object.is(value, -0) ? 0 : value;
}

/** Keep LOS coordinates identical across a JSON round trip, including rounded -0. */
export function normalizeLosHex({ q, r }: IHexCoordinate): IHexCoordinate {
  return { q: normalizeZero(q), r: normalizeZero(r) };
}

function roundCubeToAxial(cube: {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}): IHexCoordinate {
  let rx = Math.round(cube.x);
  let ry = Math.round(cube.y);
  let rz = Math.round(cube.z);

  const xDiff = Math.abs(rx - cube.x);
  const yDiff = Math.abs(ry - cube.y);
  const zDiff = Math.abs(rz - cube.z);

  if (xDiff > yDiff && xDiff > zDiff) {
    rx = -ry - rz;
  } else if (yDiff > zDiff) {
    ry = -rx - rz;
  } else {
    rz = -rx - ry;
  }

  return normalizeLosHex(cubeToAxial({ x: rx, y: ry, z: rz }));
}

export function hexLineWithPerpendicularNudge(
  from: IHexCoordinate,
  to: IHexCoordinate,
  side: -1 | 1,
): readonly IHexCoordinate[] {
  const distance = hexDistance(from, to);
  if (distance === 0) return [from];

  const fromPixel = axialToLinePixel(from);
  const toPixel = axialToLinePixel(to);
  const dx = toPixel.x - fromPixel.x;
  const dy = toPixel.y - fromPixel.y;
  const length = Math.hypot(dx, dy);
  const normalX = (-dy / length) * LINE_PIXEL_NUDGE * side;
  const normalY = (dx / length) * LINE_PIXEL_NUDGE * side;

  const line: IHexCoordinate[] = [];
  for (let i = 0; i <= distance; i++) {
    if (i === 0) {
      line.push(from);
      continue;
    }
    if (i === distance) {
      line.push(to);
      continue;
    }

    const t = i / distance;
    const x = fromPixel.x + (toPixel.x - fromPixel.x) * t + normalX;
    const y = fromPixel.y + (toPixel.y - fromPixel.y) * t + normalY;
    const q = x / SQRT_3;
    const r = (y - q) / 2;
    line.push(roundCubeToAxial({ x: q, y: -q - r, z: r }));
  }

  return line;
}

export function isDividedLosBearing(
  from: IHexCoordinate,
  to: IHexCoordinate,
): boolean {
  return hexAngle(from, to) % 60 === 30;
}

export function interveningHexesForLine(
  lineHexes: readonly IHexCoordinate[],
  from: IHexCoordinate,
  to: IHexCoordinate,
): readonly IHexCoordinate[] {
  return lineHexes.filter(
    (hex) => !hexEquals(hex, from) && !hexEquals(hex, to),
  );
}

export function losSeverity(result: ILOSResult): number {
  if (!result.hasLOS) return Number.POSITIVE_INFINITY;
  return result.interveningTerrainEffects.reduce(
    (sum, effect) => sum + effect.modifier,
    result.targetPartialCover ? 1 : 0,
  );
}

/**
 * Keep the divided-LOS side with the larger to-hit modifier, partial cover
 * included. A tie goes to the counter-clockwise side (MegaMek's left) only
 * when it gives the attacker cover, otherwise to the clockwise side
 * (`LosEffects.java:1142-1157,1424-1431`; `Coords.java:585-608`).
 */
export function defenderFavorableDividedResult(
  clockwise: ILOSResult,
  counterClockwise: ILOSResult,
): ILOSResult {
  const clockwiseSeverity = losSeverity(clockwise);
  const counterClockwiseSeverity = losSeverity(counterClockwise);
  if (
    counterClockwiseSeverity > clockwiseSeverity ||
    (counterClockwiseSeverity === clockwiseSeverity &&
      counterClockwise.attackerPartialCover === true)
  ) {
    return counterClockwise;
  }
  return clockwise;
}
