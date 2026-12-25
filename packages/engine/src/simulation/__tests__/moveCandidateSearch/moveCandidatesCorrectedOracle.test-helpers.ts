import type {
  Facing,
  IHexCoordinate,
  IHexGrid,
  IMovementCapability,
  IUnitPosition,
  MovementMotiveMode,
  MovementTravelMode,
} from '@/types/gameplay';
import type { IMovementCostContext } from '@/utils/gameplay/movement';

import { AXIAL_DIRECTION_DELTAS, MovementType } from '@/types/gameplay';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { getHexMovementCost } from '@/utils/gameplay/movement/calculations';
import { terrainFeaturesFromString } from '@/utils/gameplay/terrainEncoding';

import type { IMove } from '../../ai/types';

/**
 * Independent MegaMek-grounded test oracle for `moveCandidateSearchEquivalence`.
 *
 * Deliberately imports NO production pathfinding, search, mode, context-merge,
 * or pricing orchestrators (`MoveAI.movement.ts`, `TurnAwareGroundSearch`,
 * `createPathSearchSpace`, `floodSearchSpace`, `findPathInSearchSpace`,
 * `findPath`, `prepareGroundPathMpCost`, `calculateGroundPathMpCost`,
 * `movementModeForPath`, `movementCostContextForCapability`,
 * `movementCostContextForStep`, or `calculateMovementHeat`).
 *
 * Uses single-hex `getHexMovementCost` for the multi-feature terrain table,
 * guarded independently against both R1 defects (`mode.ts:12` walk-downgrade
 * and `terrainRules.ts:68-69` Sprint/Evade running-water gap) and R2
 * (`effectiveStepIsFirst` clobber of explicit `isFirstStep: false`).
 *
 * Pinned MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`
 * (`goalPins.megamek` in `config/reference-policy/derivation.json`):
 * - L2 (Per-motive terrain legality & hex costs):
 *   `megamek/src/megamek/common/Hex.java:677-683`,
 *   `megamek/src/megamek/common/units/Terrain.java:404-465`,
 *   `megamek/src/megamek/common/units/Tank.java:780,831-934`,
 *   `megamek/src/megamek/common/moves/MoveStep.java:650-655,1745,3410`
 * - L3 (Capability cost context — amphibious/water/profile/height):
 *   `megamek/src/megamek/common/moves/MoveStep.java:3414-3465`
 * - L4 (Non-Mech turn-aware `(coord, facing)` shortest path by MP used):
 *   `megamek/src/megamek/common/pathfinder/MovePathFinder.java:55`,
 *   `megamek/src/megamek/common/pathfinder/ShortestPathFinder.java:100-106`,
 *   `megamek/src/megamek/common/pathfinder/comparators/MovePathMPCostComparator.java:46-49`,
 *   `megamek/src/megamek/common/moves/TurnStep.java:76-79`
 * - R1 (Compendium `movementMode: 'walk'` preserves Run/Sprint/Evade for
 *   Nightwalker low-light prohibition & water running prohibition):
 *   `megamek/src/megamek/common/moves/MoveStep.java:3332,4089-4103`,
 *   `megamek/src/megamek/common/options/SpaCatalog.java:118`,
 *   `megamek/src/megamek/common/rules/totalwarfare/TWRulesMovement.java:70-83`
 * - R2 (Explicit `isFirstStep === false` preserved on step 1):
 *   `megamek/src/megamek/common/moves/MoveStep.java:938-943,4089-4103`
 */

export interface IMoveCandidateComparisonInput {
  readonly grid: IHexGrid;
  readonly position: IUnitPosition;
  readonly movementType: MovementType;
  readonly capability: IMovementCapability;
  readonly context: IMovementCostContext | undefined;
}

export interface ICorrectedOracleResult {
  /** Full ordered candidate list under pinned MegaMek rules. */
  readonly moves: readonly IMove[];
  /**
   * True iff this input lies strictly in the unchanged baseline domain
   * (Stationary, Jump, or standing biped `movementMode: undefined | 'walk'`
   * with no capability-level terrain/water/turn overrides), where
   * `getValidMoveCandidates` MUST remain byte-identical to frozen
   * `moveCandidatesAtBase` (`bc5090609`).
   */
  readonly isUnchangedDomain: boolean;
  /**
   * True iff a non-Mech motive mode or capability context altered the ground
   * entry-only candidate list compared to frozen `moveCandidatesAtBase`.
   */
  readonly motiveOrContextChanged: boolean;
  /**
   * True iff non-Mech turn-aware `(coord, facing)` shortest-path routing
   * lowered MP or unlocked a candidate compared to entry-only routing under
   * the same motive mode and context.
   */
  readonly turnAwareImproved: boolean;
}

const WATER_RUN_EXEMPT_MODES: ReadonlySet<MovementTravelMode> = new Set([
  'hover',
  'naval',
  'hydrofoil',
  'submarine',
  'umu',
  'vtol',
  'wige',
]);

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

function isRunningDeclaration(movementType: MovementType | undefined): boolean {
  return (
    movementType === MovementType.Run ||
    movementType === MovementType.Sprint ||
    movementType === MovementType.Evade
  );
}

/**
 * Independent pinned-MegaMek resolution of `MovementTravelMode` (R1-safe):
 * non-`'walk'` motive modes are preserved; `'walk'` and `undefined` map
 * `Run`/`Sprint`/`Evade` to `'run'` and `Walk`/`Stationary` to `'walk'`.
 */
export function resolveIndependentGroundMode(
  movementType: MovementType,
  capability: IMovementCapability,
): MovementTravelMode {
  if (movementType === MovementType.Jump) return 'jump';
  if (
    capability.movementMode !== undefined &&
    capability.movementMode !== 'walk'
  ) {
    return capability.movementMode;
  }
  return isRunningDeclaration(movementType) ? 'run' : 'walk';
}

/**
 * Independent capability + caller cost-context merge (without importing
 * production `resolveAIMovementCostContext` or
 * `movementCostContextForCapability`).
 */
export function resolveIndependentCostContext(
  movementType: MovementType,
  capability: IMovementCapability,
  callerContext: IMovementCostContext | undefined,
): IMovementCostContext {
  const fromCapability: IMovementCostContext = {
    declaredMovementType: movementType,
    ...(callerContext?.isFirstStep !== undefined
      ? { isFirstStep: callerContext.isFirstStep }
      : {}),
    ...(capability.movementTerrainProfile
      ? { movementTerrainProfile: capability.movementTerrainProfile }
      : {}),
    ...(capability.pavementRoadBonusProfile
      ? { pavementRoadBonusProfile: capability.pavementRoadBonusProfile }
      : {}),
    ...(callerContext?.environmentalConditions !== undefined
      ? { environmentalConditions: callerContext.environmentalConditions }
      : {}),
    ...(callerContext?.optionalRules !== undefined
      ? { optionalRules: callerContext.optionalRules }
      : {}),
    ...(callerContext?.pilotAbilities !== undefined
      ? { pilotAbilities: callerContext.pilotAbilities }
      : {}),
    ...(capability.unitHeight !== undefined
      ? { unitHeight: capability.unitHeight }
      : {}),
    waterCapability: capability.waterCapability,
  };

  if (!callerContext) return fromCapability;
  return {
    ...fromCapability,
    ...callerContext,
    ...(callerContext.waterCapability === undefined &&
    fromCapability.waterCapability !== undefined
      ? { waterCapability: fromCapability.waterCapability }
      : {}),
  };
}

/**
 * Structural unchanged-domain predicate (no hand-labeled whitelist).
 *
 * `MoveAI.movement.ts` keeps Stationary, Jump, and standing bipeds
 * (`movementMode: undefined | 'walk'` without capability-level terrain,
 * water, height, or free-turn overrides) on the exact frozen `bc5090609`
 * candidate contract.
 */
export function isUnchangedCandidateDomain(
  c: IMoveCandidateComparisonInput,
): boolean {
  if (
    c.movementType === MovementType.Stationary ||
    c.movementType === MovementType.Jump
  ) {
    return true;
  }
  const isStandingBipedMode =
    c.capability.movementMode === undefined ||
    c.capability.movementMode === 'walk';
  return (
    isStandingBipedMode &&
    c.capability.movementTerrainProfile === undefined &&
    c.capability.pavementRoadBonusProfile === undefined &&
    c.capability.unitHeight === undefined &&
    c.capability.waterCapability === undefined &&
    c.capability.turnsAreFree !== true
  );
}

function hasSPAId(
  abilities: readonly string[] | undefined,
  canonical: string,
  kebab: string,
): boolean {
  if (!abilities) return false;
  return abilities.some((id) => id === canonical || id === kebab);
}

function lowLightPenalty(context: IMovementCostContext): number {
  const light = context.environmentalConditions?.light;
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

function isPavementSurfaceHex(terrainText: string): boolean {
  const features = terrainFeaturesFromString(terrainText);
  return features.some(
    (f) =>
      f.type === TerrainType.Bridge ||
      f.type === TerrainType.Pavement ||
      (f.type === TerrainType.Road && f.level !== 3 && f.level !== 4),
  );
}

function hasUnfrozenWater(terrainText: string): boolean {
  const features = terrainFeaturesFromString(terrainText);
  let hasWater = false;
  let waterLevel = 0;
  let hasIce = false;
  for (const f of features) {
    if (f.type === TerrainType.Water) {
      hasWater = true;
      waterLevel = Math.max(waterLevel, f.level);
    }
    if (f.type === TerrainType.Ice) {
      hasIce = true;
    }
  }
  return hasWater && waterLevel > 0 && !hasIce;
}

/**
 * Independent single-step cost using pinned MegaMek R1/R2 guards on top of
 * `getHexMovementCost`'s terrain-feature table:
 * - R2 (`MoveStep.java:938-943`): `effectiveFirstStep = isOriginStep && context.isFirstStep !== false`.
 * - R1 Nightwalker (`MoveStep.java:3332`, `SpaCatalog.java:118`): low-light
 *   + `tm_nightwalker` + `groundMode === 'run'` is prohibited.
 * - R1 Water running (`MoveStep.java:4089-4103`, `TWRulesMovement.java:70-83`):
 *   `Run`/`Sprint`/`Evade` or `groundMode === 'run'` into unfrozen non-paved
 *   Depth-1+ water on step 2+ (`!effectiveFirstStep`) is prohibited for all
 *   modes outside `WATER_RUN_EXEMPT_MODES` unless `fullyAmphibious` or Frogman.
 */
function independentGuardedStepCost(
  grid: IHexGrid,
  from: IHexCoordinate,
  to: IHexCoordinate,
  groundMode: MovementTravelMode,
  context: IMovementCostContext,
  isOriginStep: boolean,
): number {
  const toHex = grid.hexes.get(coordKey(to));
  if (!toHex) return Infinity;

  // R2: explicit `isFirstStep: false` must never be promoted to `true`.
  const effectiveFirstStep = isOriginStep && context.isFirstStep !== false;

  // R1 (Nightwalker): running/sprinting/evading under low-light prohibited.
  if (
    groundMode === 'run' &&
    lowLightPenalty(context) > 0 &&
    hasSPAId(
      context.pilotAbilities,
      'tm_nightwalker',
      'terrain-master-nightwalker',
    )
  ) {
    return Infinity;
  }

  // R1 (Running/Sprinting/Evading into water on step 2+):
  // MegaMek 48fcb2f64 MoveStep.java:4089-4103, TWRulesMovement.java:70-83.
  const isRunningWater =
    groundMode === 'run' || isRunningDeclaration(context.declaredMovementType);
  if (
    isRunningWater &&
    !effectiveFirstStep &&
    !WATER_RUN_EXEMPT_MODES.has(groundMode) &&
    !context.waterCapability?.fullyAmphibious &&
    !context.waterCapability?.frogmanSpecialist &&
    !hasSPAId(context.pilotAbilities, 'tm_frogman', 'terrain-master-frogman') &&
    !isPavementSurfaceHex(toHex.terrain) &&
    hasUnfrozenWater(toHex.terrain)
  ) {
    return Infinity;
  }

  const stepContext: IMovementCostContext =
    context.isFirstStep === effectiveFirstStep
      ? context
      : { ...context, isFirstStep: effectiveFirstStep };

  const cost = getHexMovementCost(grid, to, groundMode, from, stepContext);
  return Number.isFinite(cost) ? cost : Infinity;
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
 * Independent entry-only A* matching `(f, seq)` tie-break in
 * `AXIAL_DIRECTION_DELTAS` neighbor order, used both for standing bipeds
 * (unchanged domain) and to quantify L4 (turn-aware improvement over
 * entry-only routing on non-Mech modes).
 */
function independentEntryOnlySearch(
  grid: IHexGrid,
  start: IHexCoordinate,
  end: IHexCoordinate,
  maxMP: number,
  groundMode: MovementTravelMode,
  context: IMovementCostContext,
  stepCostCache: Map<string, number>,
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

    for (let dir = 0; dir < AXIAL_DIRECTION_DELTAS.length; dir++) {
      const delta = AXIAL_DIRECTION_DELTAS[dir];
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

      const cost = cachedStepCost(
        stepCostCache,
        grid,
        current.coord,
        current.key,
        dir,
        neighbor,
        groundMode,
        context,
        isOriginStep,
      );
      if (!Number.isFinite(cost)) continue;

      const tentativeG = current.g + cost;
      if (tentativeG > maxMP) continue;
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

function cachedStepCost(
  cache: Map<string, number>,
  grid: IHexGrid,
  from: IHexCoordinate,
  fromKey: string,
  dir: number,
  to: IHexCoordinate,
  groundMode: MovementTravelMode,
  context: IMovementCostContext,
  isOriginStep: boolean,
): number {
  const key = `${fromKey}|${dir}|${isOriginStep ? '1' : '0'}`;
  const cached = cache.get(key);
  if (cached !== undefined) return cached;
  const computed = independentGuardedStepCost(
    grid,
    from,
    to,
    groundMode,
    context,
    isOriginStep,
  );
  cache.set(key, computed);
  return computed;
}

/**
 * Independent bucket-by-MP Dijkstra over `(coord, facing)` states for exact
 * minimum turn-aware ground MP (MegaMek `48fcb2f64`: `MovePathFinder.java:55`,
 * `ShortestPathFinder.java:100-106`, `MovePathMPCostComparator.java:46-49`,
 * `TurnStep.java:76-79`).
 *
 * Uses integer MP buckets `0..maxMP` instead of a priority queue so the
 * implementation is structurally independent of `TurnAwareGroundSearch`.
 */
function bucketDijkstraMinCostByState(
  grid: IHexGrid,
  start: IHexCoordinate,
  fromFacing: Facing,
  maxMP: number,
  groundMode: MovementTravelMode,
  context: IMovementCostContext,
  stepCostCache: Map<string, number>,
): ReadonlyMap<string, number> {
  const startKey = coordKey(start);
  const settled = new Map<string, number>();
  const best = new Map<string, number>();
  const buckets: {
    readonly coord: IHexCoordinate;
    readonly key: string;
    readonly facing: Facing;
    readonly isOrigin: boolean;
    readonly stateKey: string;
  }[][] = Array.from({ length: maxMP + 1 }, () => []);

  const originStateKey = `${startKey}|origin`;
  best.set(originStateKey, 0);
  buckets[0].push({
    coord: start,
    key: startKey,
    facing: fromFacing,
    isOrigin: true,
    stateKey: originStateKey,
  });

  for (let mp = 0; mp <= maxMP; mp++) {
    const bucket = buckets[mp];
    for (let i = 0; i < bucket.length; i++) {
      const state = bucket[i];
      if (settled.has(state.stateKey)) continue;
      if (best.get(state.stateKey) !== mp) continue;
      settled.set(state.stateKey, mp);

      for (let dir = 0; dir < AXIAL_DIRECTION_DELTAS.length; dir++) {
        const delta = AXIAL_DIRECTION_DELTAS[dir];
        const next: IHexCoordinate = {
          q: state.coord.q + delta.q,
          r: state.coord.r + delta.r,
        };
        if (next.q === start.q && next.r === start.r) continue;
        const nextKey = coordKey(next);
        const nextHex = grid.hexes.get(nextKey);
        if (!nextHex || nextHex.occupantId !== null) continue;

        const stepCost = cachedStepCost(
          stepCostCache,
          grid,
          state.coord,
          state.key,
          dir,
          next,
          groundMode,
          context,
          state.isOrigin,
        );
        if (!Number.isFinite(stepCost)) continue;

        const turnCost = facingDeltaCost(state.facing, dir as Facing);
        const nextMp = mp + stepCost + turnCost;
        if (nextMp > maxMP) continue;
        if (!Number.isInteger(nextMp)) {
          throw new Error(
            `Expected integer MP in bucket Dijkstra, got ${nextMp}`,
          );
        }

        const nextStateKey = `${nextKey}|${dir}`;
        if (settled.has(nextStateKey)) continue;
        const prevBest = best.get(nextStateKey);
        if (prevBest !== undefined && prevBest <= nextMp) continue;
        best.set(nextStateKey, nextMp);
        buckets[nextMp].push({
          coord: next,
          key: nextKey,
          facing: dir as Facing,
          isOrigin: false,
          stateKey: nextStateKey,
        });
      }
    }
  }

  return settled;
}

function minTurnAwareCostTo(
  settledStates: ReadonlyMap<string, number>,
  destination: IHexCoordinate,
  toFacing: Facing,
  maxMP: number,
): number {
  const destKey = coordKey(destination);
  let bestCost = Infinity;
  for (let arriveFacing = 0; arriveFacing < 6; arriveFacing++) {
    const arriveCost = settledStates.get(`${destKey}|${arriveFacing}`);
    if (arriveCost === undefined) continue;
    const total =
      arriveCost + facingDeltaCost(arriveFacing as Facing, toFacing);
    if (total < bestCost) {
      bestCost = total;
    }
  }
  return bestCost <= maxMP ? bestCost : Infinity;
}

function priceEntryOnlyPath(
  grid: IHexGrid,
  path: readonly IHexCoordinate[],
  fromFacing: Facing,
  toFacing: Facing,
  groundMode: MovementTravelMode,
  context: IMovementCostContext,
  stepCostCache: Map<string, number>,
): number {
  let total = 0;
  let currentFacing = fromFacing;
  for (let i = 1; i < path.length; i++) {
    const from = path[i - 1];
    const to = path[i];
    const dir = directionBetween(from, to);
    const step = cachedStepCost(
      stepCostCache,
      grid,
      from,
      coordKey(from),
      dir,
      to,
      groundMode,
      context,
      i === 1,
    );
    if (!Number.isFinite(step)) return Infinity;
    total += step + facingDeltaCost(currentFacing, dir);
    currentFacing = dir;
  }
  return total + facingDeltaCost(currentFacing, toFacing);
}

function independentMovementHeat(
  movementType: MovementType,
  hexesMoved: number,
  capability: IMovementCapability,
): number {
  const mode: MovementMotiveMode | undefined = capability.movementMode;
  const profile = capability.movementHeatProfile;

  if (
    (mode === 'biped_swim' || mode === 'quad_swim') &&
    profile !== 'none' &&
    movementType !== MovementType.Stationary
  ) {
    return 1;
  }

  const generatesHeat =
    profile === 'none'
      ? false
      : profile === 'mek'
        ? true
        : mode === undefined || mode === 'walk';
  if (!generatesHeat) return 0;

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
      const bonus =
        typeof capability.partialWingJumpBonus === 'number' &&
        Number.isFinite(capability.partialWingJumpBonus)
          ? Math.max(0, Math.floor(capability.partialWingJumpBonus))
          : 0;
      return Math.max(hexesMoved - bonus, 3);
    }
  }
}

function moveSignature(moves: readonly IMove[]): string {
  return moves
    .map(
      (m) =>
        `${m.destination.q},${m.destination.r}:${m.facing}:${m.movementType}:${m.mpCost}:${m.heatGenerated}`,
    )
    .join(';');
}

/**
 * Compute the full ordered candidate list independently from pinned MegaMek
 * rules and attribute which rule axes (unchanged baseline, L2/L3 motive or
 * context, L4 non-Mech turn-aware shortest path) apply.
 */
export function evaluateCorrectedMoveCandidatesOracle(
  c: IMoveCandidateComparisonInput,
  frozenBaseMoves?: readonly IMove[],
): ICorrectedOracleResult {
  const { grid, position, movementType, capability, context } = c;
  const maxMP = maxMpForMode(capability, movementType);
  const unchanged = isUnchangedCandidateDomain(c);
  const isGround =
    movementType !== MovementType.Jump &&
    movementType !== MovementType.Stationary;
  const usesNonMechMode =
    capability.movementMode !== undefined && capability.movementMode !== 'walk';

  const groundMode = isGround
    ? resolveIndependentGroundMode(movementType, capability)
    : null;
  const effectiveContext = isGround
    ? resolveIndependentCostContext(movementType, capability, context)
    : context;

  const stepCostCache = new Map<string, number>();
  const turnAwareStates =
    isGround && groundMode !== null && effectiveContext && usesNonMechMode
      ? bucketDijkstraMinCostByState(
          grid,
          position.coord,
          position.facing,
          maxMP,
          groundMode,
          effectiveContext,
          stepCostCache,
        )
      : null;

  const moves: IMove[] = [];
  const entryOnlyMoves: IMove[] = [];
  let turnAwareImproved = false;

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

      let entryPath: readonly IHexCoordinate[] | null = null;
      if (isGround && distance > 0 && groundMode !== null && effectiveContext) {
        entryPath = independentEntryOnlySearch(
          grid,
          position.coord,
          destination,
          maxMP,
          groundMode,
          effectiveContext,
          stepCostCache,
        );
        if (!entryPath) continue;
      }

      const heatGenerated = independentMovementHeat(
        movementType,
        distance,
        capability,
      );

      for (let facing = 0; facing < 6; facing++) {
        const typedFacing = facing as Facing;
        const entryOnlyCost =
          distance === 0
            ? facingDeltaCost(position.facing, typedFacing)
            : movementType === MovementType.Jump
              ? distance
              : entryPath && groundMode !== null && effectiveContext
                ? priceEntryOnlyPath(
                    grid,
                    entryPath,
                    position.facing,
                    typedFacing,
                    groundMode,
                    effectiveContext,
                    stepCostCache,
                  )
                : Infinity;

        if (entryOnlyCost <= maxMP) {
          entryOnlyMoves.push({
            destination,
            facing: typedFacing,
            movementType,
            mpCost: entryOnlyCost,
            heatGenerated,
          });
        }

        let finalCost = entryOnlyCost;
        if (distance > 0 && turnAwareStates) {
          const turnAwareCost = minTurnAwareCostTo(
            turnAwareStates,
            destination,
            typedFacing,
            maxMP,
          );
          if (turnAwareCost < finalCost) {
            finalCost = turnAwareCost;
            turnAwareImproved = true;
          }
        }

        if (finalCost > maxMP) continue;
        moves.push({
          destination,
          facing: typedFacing,
          movementType,
          mpCost: finalCost,
          heatGenerated,
        });
      }
    }
  }

  const motiveOrContextChanged =
    frozenBaseMoves !== undefined &&
    moveSignature(entryOnlyMoves) !== moveSignature(frozenBaseMoves);

  return {
    moves,
    isUnchangedDomain: unchanged,
    motiveOrContextChanged,
    turnAwareImproved,
  };
}
