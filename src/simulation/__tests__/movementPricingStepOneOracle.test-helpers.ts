import type {
  Facing,
  IHexCoordinate,
  IHexGrid,
  IMovementCapability,
  IUnitPosition,
} from '@/types/gameplay';
import type { IMovementCostContext } from '@/utils/gameplay/movement';

import { AXIAL_DIRECTION_DELTAS, MovementType } from '@/types/gameplay';

import type { IMove } from '../ai/types';

/**
 * Independent MegaMek-grounded test oracle for `movementPricingEquivalence`.
 *
 * Deliberately imports NO production pathfinding, pricing, turn, mode, or heat
 * functions (`findPath`, `prepareGroundPathMpCost`, `calculateGroundPathMpCost`,
 * `getHexMovementCost`, `movementModeForPath`, `calculateMovementHeat`, or
 * `MoveAI.movement.ts`).
 *
 * Pinned MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`
 * (`goalPins.megamek` in `config/reference-policy/derivation.json`):
 * - First-step determination (`prev == null` sets `firstStep`; prior step
 *   represented by explicit `context.isFirstStep === false` keeps it false):
 *   `megamek/src/megamek/common/moves/MoveStep.java:938-943`
 * - Running/sprinting into Depth-1+ water is legal on step 1 and illegal on
 *   step 2+ for non-exempt modes:
 *   `megamek/src/megamek/common/moves/MoveStep.java:4089-4103`,
 *   `megamek/src/megamek/common/rules/totalwarfare/TWRulesMovement.java:70-83`
 * - Terrain and water-depth MP surcharges:
 *   `megamek/src/megamek/common/Hex.java:677-683`,
 *   `megamek/src/megamek/common/units/Terrain.java:404-465`,
 *   `megamek/src/megamek/common/moves/MoveStep.java:3410-3465`
 * - Ground turning MP (1 MP per hexside turned for standing BattleMechs):
 *   `megamek/src/megamek/common/moves/TurnStep.java:76-79`
 * - Low-light movement penalty (+2 MP in night for non-Nightwalker):
 *   `megamek/src/megamek/common/moves/MoveStep.java:3332`
 */

export interface IIndependentPricingOptions {
  /**
   * When true, reproduces the frozen `28625ed54` `referenceGroundPathMpCost`
   * defect (passing `context?.isFirstStep` verbatim without promoting step 1
   * `undefined` -> `true`). Used to prove that 100% of the difference between
   * frozen `referenceMoveCandidates` and the MegaMek-correct oracle is solely
   * the step-1 `isFirstStep` rule (`MoveStep.java:938-943,4089-4103`).
   */
  readonly emulateFrozenFirstStepBug?: boolean;
}

export interface IPricingDomainAnalysis {
  /**
   * True iff this `(grid, position, movementType, capability, context)` tuple
   * belongs to the legitimately corrected L1 domain: `context?.isFirstStep` is
   * `undefined`, `movementType` is a ground running mode, and at least one
   * candidate within `maxMP` enters Depth-1+ water on step 1 (newly legal
   * under `MoveStep.java:938-943,4089-4103`, rejected by frozen `28625ed54`).
   */
  readonly isStepOneWaterRunDomain: boolean;
  /** Full ordered candidate list under pinned MegaMek rules. */
  readonly expectedMoves: readonly IMove[];
  /**
   * Full ordered candidate list under the frozen `28625ed54` `isFirstStep`
   * behavior (must match `referenceMoveCandidates` byte-for-byte on every
   * input, proving zero unattributed rule drift).
   */
  readonly legacyFirstStepMoves: readonly IMove[];
  /** Moves in `expectedMoves` newly enabled by step-1 water entry. */
  readonly addedStepOneWaterMoves: readonly IMove[];
}

function coordKey(coord: IHexCoordinate): string {
  return `${coord.q},${coord.r}`;
}

function axialDistance(a: IHexCoordinate, b: IHexCoordinate): number {
  const dq = Math.abs(a.q - b.q);
  const dr = Math.abs(a.r - b.r);
  const ds = Math.abs(a.q + a.r - b.q - b.r);
  return Math.max(dq, dr, ds);
}

function facingDeltaCost(from: Facing, to: Facing): number {
  const diff = Math.abs(from - to);
  return Math.min(diff, 6 - diff);
}

function directionBetween(from: IHexCoordinate, to: IHexCoordinate): Facing {
  const dq = to.q - from.q;
  const dr = to.r - from.r;
  for (let i = 0; i < AXIAL_DIRECTION_DELTAS.length; i++) {
    const delta = AXIAL_DIRECTION_DELTAS[i];
    if (delta.q === dq && delta.r === dr) {
      return i as Facing;
    }
  }
  throw new Error(
    `Non-adjacent step (${from.q},${from.r}) -> (${to.q},${to.r})`,
  );
}

function maxMpForMode(
  capability: IMovementCapability,
  movementType: MovementType,
): number {
  switch (movementType) {
    case MovementType.Stationary:
      return 0;
    case MovementType.Walk:
      return capability.walkMP;
    case MovementType.Run:
    case MovementType.Evade:
      return capability.runMP;
    case MovementType.Sprint:
      return capability.sprintMP ?? capability.walkMP * 2;
    case MovementType.Jump:
      return capability.jumpMP;
  }
}

function isGroundRunningMode(movementType: MovementType): boolean {
  return (
    movementType === MovementType.Run ||
    movementType === MovementType.Sprint ||
    movementType === MovementType.Evade
  );
}

function hasMountaineerSPA(abilities: readonly string[] | undefined): boolean {
  if (!abilities) return false;
  return abilities.some(
    (id) => id === 'tm_mountaineer' || id === 'terrain-master-mountaineer',
  );
}

function hasNightwalkerSPA(abilities: readonly string[] | undefined): boolean {
  if (!abilities) return false;
  return abilities.some(
    (id) => id === 'tm_nightwalker' || id === 'terrain-master-nightwalker',
  );
}

function lowLightPenalty(context: IMovementCostContext | undefined): number {
  const light = context?.environmentalConditions?.light;
  switch (light) {
    case undefined:
    case 'daylight':
      return 0;
    case 'dawn':
    case 'dusk':
    case 'full_moon':
    case 'glare':
      return 1;
    case 'night':
    case 'moonless':
    case 'solar_flare':
      return 2;
    case 'pitch_black':
      return 3;
  }
}

function parseWaterDepth(terrain: string): number {
  if (terrain === 'water') return 1;
  if (terrain.startsWith('[')) {
    const features = JSON.parse(terrain) as readonly {
      readonly type: string;
      readonly level: number;
    }[];
    let maxDepth = 0;
    for (const f of features) {
      if (f.type === 'water' && f.level > maxDepth) {
        maxDepth = f.level;
      }
    }
    return maxDepth;
  }
  return 0;
}

/**
 * Independent single-step entry MP for standing BattleMech / Infantry ground
 * movement on the pricing-equivalence terrain set. Throws on unsupported
 * terrain rather than silently mispricing.
 */
export function independentStepEntryMpCost(
  grid: IHexGrid,
  fromCoord: IHexCoordinate,
  toCoord: IHexCoordinate,
  movementType: MovementType,
  context: IMovementCostContext | undefined,
  effectiveIsFirstStep: boolean,
): number {
  const fromHex = grid.hexes.get(coordKey(fromCoord));
  const toHex = grid.hexes.get(coordKey(toCoord));
  if (!fromHex || !toHex) return Infinity;

  const running =
    isGroundRunningMode(movementType) ||
    context?.declaredMovementType === MovementType.Run ||
    context?.declaredMovementType === MovementType.Sprint ||
    context?.declaredMovementType === MovementType.Evade;

  const lightCost = lowLightPenalty(context);
  const nightwalker = hasNightwalkerSPA(context?.pilotAbilities);
  if (lightCost > 0 && nightwalker && isGroundRunningMode(movementType)) {
    return Infinity;
  }

  let terrainCost = lightCost > 0 && !nightwalker ? lightCost : 0;
  let hasWoods = false;
  const mountaineer = hasMountaineerSPA(context?.pilotAbilities);
  const waterDepth = parseWaterDepth(toHex.terrain);

  if (waterDepth > 0) {
    // MegaMek 48fcb2f64 MoveStep.java:4089-4103, TWRulesMovement.java:70-83:
    // running/sprinting into water is illegal unless first step or amphibious.
    if (
      running &&
      !effectiveIsFirstStep &&
      !context?.waterCapability?.fullyAmphibious
    ) {
      return Infinity;
    }
    terrainCost += waterDepth === 1 ? 1 : 3;
  } else {
    switch (toHex.terrain) {
      case 'clear':
        break;
      case 'light_woods':
        terrainCost += 1;
        hasWoods = true;
        break;
      case 'heavy_woods':
        terrainCost += 2;
        hasWoods = true;
        break;
      case 'rough':
        terrainCost += mountaineer ? 0 : 1;
        break;
      default:
        throw new Error(
          `Unsupported terrain in movementPricingStepOneOracle: ${toHex.terrain}`,
        );
    }
  }

  const isInfantry = context?.movementTerrainProfile === 'infantry';
  const elevationDelta = Math.abs(toHex.elevation - fromHex.elevation);
  const maxElevationDelta = isInfantry ? 1 : 2;
  if (elevationDelta > maxElevationDelta) return Infinity;

  let elevationCost = elevationDelta * (isInfantry ? 2 : 1);
  if (elevationDelta > 0 && mountaineer) {
    elevationCost = Math.max(0, elevationCost - 1);
  }

  const infantryWoodsDiscount = isInfantry && hasWoods ? 1 : 0;
  return Math.max(1, 1 + terrainCost + elevationCost - infantryWoodsDiscount);
}

interface IAStarNode {
  readonly key: string;
  readonly coord: IHexCoordinate;
  readonly g: number;
  readonly f: number;
  readonly parent: string | null;
  readonly seq: number;
}

/**
 * Independent entry-cost A* over the grid using `AXIAL_DIRECTION_DELTAS`
 * neighbor order and `(f, seq)` tie-breaking, honoring pinned `MoveStep.java:938-943`
 * (`effectiveIsFirstStep = isOrigin && context?.isFirstStep !== false`).
 */
function independentEntryOnlyPath(
  grid: IHexGrid,
  start: IHexCoordinate,
  end: IHexCoordinate,
  movementType: MovementType,
  context: IMovementCostContext | undefined,
): readonly IHexCoordinate[] | null {
  if (start.q === end.q && start.r === end.r) return [start];

  const open = new Map<string, IAStarNode>();
  const closed = new Map<string, IAStarNode>();
  let nextSeq = 0;

  const startKey = coordKey(start);
  open.set(startKey, {
    key: startKey,
    coord: start,
    g: 0,
    f: axialDistance(start, end),
    parent: null,
    seq: nextSeq++,
  });

  while (open.size > 0) {
    let current: IAStarNode | null = null;
    for (const candidate of open.values()) {
      if (
        !current ||
        candidate.f < current.f ||
        (candidate.f === current.f && candidate.seq < current.seq)
      ) {
        current = candidate;
      }
    }
    if (!current || !(current.f < Infinity)) break;

    open.delete(current.key);
    closed.set(current.key, current);

    if (current.coord.q === end.q && current.coord.r === end.r) {
      const path: IHexCoordinate[] = [];
      let cursor: string | null = current.key;
      while (cursor !== null) {
        const node = closed.get(cursor);
        if (!node) break;
        path.unshift(node.coord);
        cursor = node.parent;
      }
      return path;
    }

    const isOriginStep = current.parent === null;
    const stepIsFirst = isOriginStep && context?.isFirstStep !== false;

    for (const delta of AXIAL_DIRECTION_DELTAS) {
      const neighbor: IHexCoordinate = {
        q: current.coord.q + delta.q,
        r: current.coord.r + delta.r,
      };
      const neighborKey = coordKey(neighbor);
      if (closed.has(neighborKey)) continue;

      const hex = grid.hexes.get(neighborKey);
      if (!hex) continue;
      if (
        hex.occupantId !== null &&
        !(neighbor.q === end.q && neighbor.r === end.r)
      ) {
        continue;
      }

      const stepCost = independentStepEntryMpCost(
        grid,
        current.coord,
        neighbor,
        movementType,
        context,
        stepIsFirst,
      );
      if (!Number.isFinite(stepCost)) continue;

      const tentativeG = current.g + stepCost;
      const existing = open.get(neighborKey);
      if (!existing || tentativeG < existing.g) {
        open.set(neighborKey, {
          key: neighborKey,
          coord: neighbor,
          g: tentativeG,
          f: tentativeG + axialDistance(neighbor, end),
          parent: current.key,
          seq: existing ? existing.seq : nextSeq++,
        });
      }
    }
  }

  return null;
}

function independentGroundPathCost(
  grid: IHexGrid,
  path: readonly IHexCoordinate[],
  movementType: MovementType,
  fromFacing: Facing,
  toFacing: Facing,
  context: IMovementCostContext | undefined,
  emulateFrozenFirstStepBug: boolean,
): number {
  let total = 0;
  let currentFacing = fromFacing;
  for (let i = 1; i < path.length; i++) {
    const stepIsFirst = emulateFrozenFirstStepBug
      ? context?.isFirstStep === true
      : i === 1 && context?.isFirstStep !== false;
    const entry = independentStepEntryMpCost(
      grid,
      path[i - 1],
      path[i],
      movementType,
      context,
      stepIsFirst,
    );
    if (!Number.isFinite(entry)) return Infinity;
    const stepDir = directionBetween(path[i - 1], path[i]);
    total += entry + facingDeltaCost(currentFacing, stepDir);
    currentFacing = stepDir;
  }
  total += facingDeltaCost(currentFacing, toFacing);
  return total;
}

function independentMovementHeat(
  movementType: MovementType,
  hexesMoved: number,
  capability: IMovementCapability,
): number {
  if (capability.movementHeatProfile === 'none') return 0;
  switch (movementType) {
    case MovementType.Stationary:
      return 0;
    case MovementType.Walk:
      return 1;
    case MovementType.Run:
      return 2;
    case MovementType.Sprint:
      return 3;
    case MovementType.Evade:
      return 4;
    case MovementType.Jump: {
      const wingBonus =
        typeof capability.partialWingJumpBonus === 'number' &&
        Number.isFinite(capability.partialWingJumpBonus)
          ? Math.max(0, Math.floor(capability.partialWingJumpBonus))
          : 0;
      return Math.max(hexesMoved - wingBonus, 3);
    }
  }
}

/**
 * Compute the full ordered candidate list independently from MegaMek's pinned
 * movement, step-1 water, turning, and heat rules.
 */
export function independentMovementPricingCandidates(
  grid: IHexGrid,
  position: IUnitPosition,
  movementType: MovementType,
  capability: IMovementCapability,
  movementContext?: IMovementCostContext,
  options: IIndependentPricingOptions = {},
): readonly IMove[] {
  const maxMP = maxMpForMode(capability, movementType);
  const moves: IMove[] = [];
  const emulateFrozen = options.emulateFrozenFirstStepBug === true;

  for (let dq = -maxMP; dq <= maxMP; dq++) {
    for (let dr = -maxMP; dr <= maxMP; dr++) {
      const destination: IHexCoordinate = {
        q: position.coord.q + dq,
        r: position.coord.r + dr,
      };
      const destHex = grid.hexes.get(coordKey(destination));
      if (!destHex) continue;
      const distance = axialDistance(position.coord, destination);
      if (distance > 0 && destHex.occupantId !== null) continue;

      const path =
        movementType !== MovementType.Jump && distance > 0
          ? independentEntryOnlyPath(
              grid,
              position.coord,
              destination,
              movementType,
              movementContext,
            )
          : null;
      if (movementType !== MovementType.Jump && distance > 0 && !path) {
        continue;
      }

      for (let facing = 0; facing < 6; facing++) {
        const typedFacing = facing as Facing;
        const mpCost =
          distance === 0
            ? facingDeltaCost(position.facing, typedFacing)
            : movementType === MovementType.Jump
              ? distance
              : path
                ? independentGroundPathCost(
                    grid,
                    path,
                    movementType,
                    position.facing,
                    typedFacing,
                    movementContext,
                    emulateFrozen,
                  )
                : Infinity;
        if (mpCost > maxMP) continue;
        moves.push({
          destination,
          facing: typedFacing,
          movementType,
          mpCost,
          heatGenerated: independentMovementHeat(
            movementType,
            distance,
            capability,
          ),
        });
      }
    }
  }

  return moves;
}

function moveKey(move: IMove): string {
  return `${move.destination.q},${move.destination.r}|${move.facing}|${move.movementType}|${move.mpCost}|${move.heatGenerated}`;
}

/**
 * Structurally classify a pricing comparison without any case-name whitelist.
 *
 * A `(grid, position, movementType, capability, context)` input belongs to the
 * L1 corrected domain iff `context?.isFirstStep === undefined`, `movementType`
 * is a running mode, and switching step-1 `isFirstStep` from the frozen
 * `28625ed54` omission to MegaMek's `MoveStep.java:938-943` rule adds one or
 * more step-1 water-entry candidates within `maxMP`.
 */
export function analyzePricingDomain(
  grid: IHexGrid,
  position: IUnitPosition,
  movementType: MovementType,
  capability: IMovementCapability,
  movementContext?: IMovementCostContext,
): IPricingDomainAnalysis {
  const expectedMoves = independentMovementPricingCandidates(
    grid,
    position,
    movementType,
    capability,
    movementContext,
  );
  const legacyFirstStepMoves = independentMovementPricingCandidates(
    grid,
    position,
    movementType,
    capability,
    movementContext,
    { emulateFrozenFirstStepBug: true },
  );

  const legacyKeys = new Set(legacyFirstStepMoves.map(moveKey));
  const addedStepOneWaterMoves = expectedMoves.filter(
    (move) => !legacyKeys.has(moveKey(move)),
  );

  const isStepOneWaterRunDomain =
    movementContext?.isFirstStep === undefined &&
    isGroundRunningMode(movementType) &&
    addedStepOneWaterMoves.length > 0;

  return {
    isStepOneWaterRunDomain,
    expectedMoves,
    legacyFirstStepMoves,
    addedStepOneWaterMoves,
  };
}
