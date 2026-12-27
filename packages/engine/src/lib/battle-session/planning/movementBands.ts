import {
  MovementType,
  type IHexCoordinate,
  type IMovementRangeHex,
  type IUnitGameState,
} from '@/types/gameplay';
import {
  coordToKey,
  hexDistance,
  hexNeighbors,
} from '@/utils/gameplay/hexMath';
import { calculateTMM } from '@/utils/gameplay/toHit/movementModifiers';
import { buildWeaponAttackTargetToHitState } from '@/utils/gameplay/toHit/stateHydration';

export type MovementBandMode = 'walk' | 'run' | 'jump';
export type MovementBandEdgeKind = 'walk' | 'run' | 'evasion';

export interface IMovementBandEdge {
  readonly neighbor: IHexCoordinate;
  readonly kind: MovementBandEdgeKind;
}

export interface IMovementBandCell {
  readonly hex: IHexCoordinate;
  readonly mode: MovementBandMode;
  /** The displayed tile price, absent on the synthetic origin. */
  readonly movement?: IMovementRangeHex;
  readonly evasion: number;
  readonly edges: readonly IMovementBandEdge[];
}

const MODE_RANK: Readonly<Record<MovementBandMode, number>> = {
  walk: 0,
  run: 1,
  jump: 2,
};

const MODE_MOVEMENT: Readonly<Record<MovementBandMode, MovementType>> = {
  walk: MovementType.Walk,
  run: MovementType.Run,
  jump: MovementType.Jump,
};

function bandModeFor(type: MovementType): MovementBandMode | null {
  switch (type) {
    case MovementType.Walk:
      return 'walk';
    case MovementType.Run:
    case MovementType.Sprint:
    case MovementType.Evade:
      return 'run';
    case MovementType.Jump:
      return 'jump';
    default:
      return null;
  }
}

function lowerMode(
  a: MovementBandMode | null,
  b: MovementBandMode | null,
): MovementBandMode | null {
  if (!a) return b;
  if (!b) return a;
  return MODE_RANK[b] < MODE_RANK[a] ? b : a;
}

/**
 * The least demanding legal mode that reaches this hex. Overlapping options
 * count, so a hex the merged run overlay lists as Run but can also walk
 * belongs to the walk band. Blocked options never count.
 */
export function resolveMovementBandMode(
  info: Pick<
    IMovementRangeHex,
    'movementType' | 'reachable' | 'movementModeOptions'
  >,
): MovementBandMode | null {
  let mode = info.reachable ? bandModeFor(info.movementType) : null;
  for (const option of info.movementModeOptions ?? []) {
    if (option.reachable)
      mode = lowerMode(mode, bandModeFor(option.movementType));
  }
  return mode;
}

const isGround = (mode: MovementBandMode | undefined): boolean =>
  mode === 'walk' || mode === 'run';

/**
 * Boundary segments between achievable hexes, each emitted by exactly one
 * owner: walk edges by the walk cell, run edges by the ground cell on the
 * inside of the outer run perimeter, and evasion edges by the cell on the
 * lower displacement bracket. Evasion brackets come from the to-hit rule
 * (`toHit/movementModifiers.ts#calculateTMM`) by displacement from the origin,
 * with what the mover itself adds (a VTOL in flight), and are only drawn
 * between two reachable ground cells. A jump-only landing
 * keeps its own bonus in the route forecast.
 */
export function buildMovementBands(
  range: readonly IMovementRangeHex[],
  origin: IHexCoordinate,
  mover?: IUnitGameState,
): readonly IMovementBandCell[] {
  const modes = new Map<
    string,
    {
      hex: IHexCoordinate;
      mode: MovementBandMode;
      movement?: IMovementRangeHex;
    }
  >();
  for (const info of range) {
    const mode = resolveMovementBandMode(info);
    if (!mode) continue;
    const key = coordToKey(info.hex);
    const current = modes.get(key);
    modes.set(key, {
      hex: current?.hex ?? info.hex,
      movement: info.reachable ? info : current?.movement,
      mode: lowerMode(current?.mode ?? null, mode)!,
    });
  }
  if (!modes.size) return [];

  // The unit stands in its start hex, which belongs to its innermost band.
  let innermost: MovementBandMode = 'jump';
  let hasRun = false;
  for (const { mode } of modes.values()) {
    innermost = lowerMode(innermost, mode)!;
    hasRun ||= mode === 'run';
  }
  const originKey = coordToKey(origin);
  modes.delete(originKey);
  const all: typeof modes = new Map([
    [originKey, { hex: origin, mode: innermost }],
    ...modes,
  ]);

  const target = mover && buildWeaponAttackTargetToHitState(mover, false);
  const evasionAt = (hex: IHexCoordinate, type: MovementType): number => {
    const { movement } = all.get(coordToKey(hex)) ?? {};
    const distance = hexDistance(origin, hex);
    return calculateTMM(
      distance === 0 ? MovementType.Stationary : type,
      distance,
      // A WiGE that flies too short a way is on the ground when it is shot at.
      target && movement?.automaticLandingRequired
        ? { ...target, isAirborne: false }
        : target,
    ).value;
  };
  const bracket = (hex: IHexCoordinate): number =>
    evasionAt(hex, MovementType.Walk);

  return Array.from(all.values(), ({ hex, mode, movement }) => {
    const edges: IMovementBandEdge[] = [];
    const own = bracket(hex);
    for (const neighbor of hexNeighbors(hex)) {
      const other = all.get(coordToKey(neighbor))?.mode;
      if (mode === 'walk' && other !== 'walk')
        edges.push({ neighbor, kind: 'walk' });
      if (hasRun && isGround(mode) && !isGround(other))
        edges.push({ neighbor, kind: 'run' });
      if (isGround(mode) && isGround(other) && bracket(neighbor) > own)
        edges.push({ neighbor, kind: 'evasion' });
    }
    return {
      hex,
      mode,
      movement,
      evasion: evasionAt(hex, MODE_MOVEMENT[mode]),
      edges,
    };
  });
}
