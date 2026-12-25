import type { IHexCoordinate, IUnitToken } from '@/types/gameplay';
import type {
  IAttackResolvedPayload,
  IPhysicalAttackResolvedPayload,
} from '@/types/gameplay';
import type {
  AttackEffectPayloadHints,
  PhysicalAttackEffectPayload,
} from '@/utils/effects/weaponEffectMap';

import { hexToPixel } from '@/components/gameplay/HexMapDisplay/renderHelpers';

import type { EffectPoint } from './primitives';

interface ClusterVisualHints {
  readonly hitProjectiles?: number;
}

export type AttackLayerPayload = IAttackResolvedPayload &
  AttackEffectPayloadHints &
  ClusterVisualHints;

export type PhysicalLayerPayload = IPhysicalAttackResolvedPayload &
  PhysicalAttackEffectPayload &
  ClusterVisualHints;

export interface AttackGeometry {
  readonly fromHex: IHexCoordinate;
  readonly toHex: IHexCoordinate;
  readonly start: EffectPoint;
  readonly target: EffectPoint;
  readonly overshoot: EffectPoint;
}

/**
 * Local anchor for a hex inside the projection layer. Defaults to the flat
 * centre; the tabletop camera passes its lifted `projection.center`. The
 * parent group applies the camera transform, so this never projects.
 */
export type EffectHexCenter = (hex: IHexCoordinate) => EffectPoint;

export interface ProjectileBreakdown {
  readonly hitCount: number;
  readonly missCount: number;
}

const HEX_DIRECTIONS: readonly IHexCoordinate[] = [
  { q: 1, r: 0 },
  { q: 1, r: -1 },
  { q: 0, r: -1 },
  { q: -1, r: 0 },
  { q: -1, r: 1 },
  { q: 0, r: 1 },
];

export function resolveGeometry(
  payload: AttackLayerPayload | PhysicalLayerPayload,
  tokenById: ReadonlyMap<string, IUnitToken>,
  hexCenter: EffectHexCenter = hexToPixel,
): AttackGeometry | null {
  const fromHex = tokenById.get(payload.attackerId)?.position;
  const toHex = tokenById.get(payload.targetId)?.position;
  if (!fromHex || !toHex) return null;

  const overshootHexCoord = overshootHex(fromHex, toHex);
  return {
    fromHex,
    toHex,
    start: hexCenter(fromHex),
    target: hexCenter(toHex),
    overshoot: hexCenter(overshootHexCoord),
  };
}

function overshootHex(
  from: IHexCoordinate,
  to: IHexCoordinate,
): IHexCoordinate {
  if (from.q === to.q && from.r === to.r) return to;
  const start = hexToPixel(from);
  const target = hexToPixel(to);
  const dx = target.x - start.x;
  const dy = target.y - start.y;
  let bestDirection = HEX_DIRECTIONS[0];
  let bestDot = Number.NEGATIVE_INFINITY;

  for (const direction of HEX_DIRECTIONS) {
    const point = hexToPixel(direction);
    const dot = point.x * dx + point.y * dy;
    if (dot > bestDot) {
      bestDot = dot;
      bestDirection = direction;
    }
  }

  return {
    q: to.q + bestDirection.q,
    r: to.r + bestDirection.r,
  };
}

export function projectileBreakdown(
  payload: AttackLayerPayload | PhysicalLayerPayload,
  projectileCount: number,
): ProjectileBreakdown {
  if (!payload.hit) return { hitCount: 0, missCount: projectileCount };

  const explicit = payload.hitProjectiles;
  const hitCount =
    explicit !== undefined && Number.isFinite(explicit)
      ? Math.max(0, Math.min(projectileCount, Math.floor(explicit)))
      : projectileCount;

  return {
    hitCount,
    missCount: Math.max(0, projectileCount - hitCount),
  };
}
