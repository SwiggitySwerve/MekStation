import type { IHexCoordinate, IUnitToken } from '@/types/gameplay';
import type {
  AttackWeaponEffectPayload,
  PhysicalAttackEffectPayload,
} from '@/utils/effects/weaponEffectMap';

import { hexToPixel } from '@/components/gameplay/HexMapDisplay/renderHelpers';
import { AXIAL_DIRECTION_DELTAS } from '@/types/gameplay';
import { hexAdd } from '@/utils/gameplay/hexMath';

import type { EffectPoint } from './primitives';

interface ClusterVisualHints {
  readonly hitProjectiles?: number;
}

export type AttackLayerPayload = AttackWeaponEffectPayload & ClusterVisualHints;

export type PhysicalLayerPayload = PhysicalAttackEffectPayload &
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

// The first best direction wins a tie, so this scan order decides where some
// misses land: SE, NE, N, NW, SW, S.
const OVERSHOOT_DIRECTIONS = [2, 1, 0, 5, 4, 3].map(
  (index) => AXIAL_DIRECTION_DELTAS[index],
);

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
  let bestDirection = OVERSHOOT_DIRECTIONS[0];
  let bestDot = Number.NEGATIVE_INFINITY;

  for (const direction of OVERSHOOT_DIRECTIONS) {
    const point = hexToPixel(direction);
    const dot = point.x * dx + point.y * dy;
    if (dot > bestDot) {
      bestDot = dot;
      bestDirection = direction;
    }
  }

  return hexAdd(to, bestDirection);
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
