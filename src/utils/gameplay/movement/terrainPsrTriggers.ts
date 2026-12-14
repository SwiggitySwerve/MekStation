import {
  MovementType,
  PSRTrigger,
  type IHexCoordinate,
  type IHexGrid,
  type IPendingPSR,
  type MovementConversionMode,
  type MovementMotiveMode,
  type MovementUnitHeightProfile,
} from '@/types/gameplay';
import {
  TerrainType,
  type ITerrainFeature,
} from '@/types/gameplay/TerrainTypes';
import {
  createBuildingCollapsePSR,
  createEnteringWaterPSR,
  createIcePSR,
  createRubblePSR,
  createSkiddingPSR,
  createSwampBogDownPSR,
} from '@/utils/gameplay/pilotingSkillRolls';
import {
  isLamUnitType,
  isBattleMechLikeUnitType,
  normalizedKey,
} from '@/utils/unit/mekUnitTypeTokens';

import { movementModeForPath } from './mode';
import {
  isQuadVeeVehicleFallBlocked,
  normalizedConversionMode,
  type IQuadVeeFallBlockOptions,
} from './runtimeConversionMode';
import {
  hasOverloadedBuildingFeature,
  hasTerrainFeature,
  terrainAt,
  terrainFeaturesFromTag,
  terrainLevelFromFeatures,
  waterDepthFromFeatures,
} from './terrainFeatureQueries';

export type TerrainBearingMovementStep = {
  readonly kind: string;
  readonly index: number;
  readonly at?: IHexCoordinate;
  readonly from?: IHexCoordinate;
  readonly to?: IHexCoordinate;
  readonly terrainEntered?: string;
};

/** The unit facts the terrain triggers read, captured before the move. */
export interface ITerrainPsrMover {
  readonly unitType?: string;
  readonly tonnage?: number;
  readonly isStuck?: boolean;
  readonly prone?: boolean;
  readonly conversionMode?: MovementConversionMode | number;
  readonly pendingConversionStepCount?: number;
  readonly pendingConversionMpCost?: number;
}

export type ICanFallOptions = IQuadVeeFallBlockOptions;

/**
 * One effect of moving through terrain, in step order. A `psr` is queued for
 * later resolution; `stuck` marks a BattleMech that jumped into bog-down
 * terrain, which sticks without a roll.
 */
export type MovementTerrainEffect =
  | { readonly kind: 'psr'; readonly psr: IPendingPSR }
  | {
      readonly kind: 'stuck';
      readonly reason: string;
      readonly reasonCode: PSRTrigger.SwampBogDown;
    };

export const JUMPED_INTO_BOG_DOWN_REASON = 'Jumped into bog-down terrain';

type TerrainPsrContext = {
  readonly grid: IHexGrid;
  readonly movementType: MovementType;
  readonly step: TerrainBearingMovementStep;
  /** The step ordinal stamped into `movement-step:<n>`; none for displacement. */
  readonly stepIndex: number | undefined;
  readonly steps: readonly TerrainBearingMovementStep[];
  readonly unitId: string;
  readonly unitTonnage?: number;
  readonly unitType?: string;
  readonly canFall: boolean;
  readonly canSkid: boolean;
  readonly movementMode?: MovementMotiveMode;
  readonly enteredFeatures: readonly ITerrainFeature[];
  readonly fromFeatures: readonly ITerrainFeature[];
};

const movementBeforeSkidModifiers: readonly (readonly [number, number])[] = [
  [24, 6],
  [17, 5],
  [10, 4],
  [7, 2],
  [4, 1],
  [2, 0],
];

/**
 * Motive modes that never roll for entering water: MegaMek 48fcb2f64
 * `Entity.checkWaterMove` (L9615-L9641) skips hover, VTOL, naval, hydrofoil,
 * submarine, UMU, biped/quad swim and WiGE movement.
 */
const WATER_ENTRY_EXEMPT_MODES: ReadonlySet<MovementMotiveMode> = new Set([
  'hover',
  'vtol',
  'naval',
  'hydrofoil',
  'submarine',
  'umu',
  'biped_swim',
  'quad_swim',
  'wige',
]);

/**
 * The single producer of movement terrain PSRs. Both the standalone runner and
 * the interactive session apply these effects; neither re-derives them.
 */
export function planMovementTerrainEffects(options: {
  readonly grid: IHexGrid;
  readonly unitId: string;
  readonly unit: ITerrainPsrMover | undefined;
  readonly movementType: MovementType;
  readonly movementMode?: MovementMotiveMode;
  readonly unitHeightProfile?: MovementUnitHeightProfile;
  readonly convertingNow?: boolean;
  readonly steps: readonly TerrainBearingMovementStep[];
}): readonly MovementTerrainEffect[] {
  const { grid, movementMode, movementType, steps, unit, unitId } = options;
  const unitCanFall = canFall(unit, {
    movementMode,
    unitHeightProfile: options.unitHeightProfile,
    inMovementPhase: true,
    convertingNow: options.convertingNow,
  });
  const unitCanSkid =
    isBattleMechLikeUnitType(unit?.unitType) && unit?.prone !== true;
  const effects: MovementTerrainEffect[] = [];
  let stuck = unit?.isStuck === true;

  for (const step of steps) {
    if (
      step.kind !== 'forward' &&
      step.kind !== 'lateral' &&
      step.kind !== 'jump' &&
      step.kind !== 'turn'
    ) {
      continue;
    }

    if (
      unit &&
      !stuck &&
      isJumpIntoSwampBogDown(grid, movementType, step, unit.unitType)
    ) {
      stuck = true;
      effects.push({
        kind: 'stuck',
        reason: JUMPED_INTO_BOG_DOWN_REASON,
        reasonCode: PSRTrigger.SwampBogDown,
      });
      continue;
    }

    for (const psr of terrainPSRsForStep({
      grid,
      movementType,
      step,
      steps,
      unitId,
      unitTonnage: unit?.tonnage,
      unitType: unit?.unitType,
      canFall: unitCanFall,
      canSkid: unitCanSkid,
      movementMode,
    })) {
      effects.push({ kind: 'psr', psr });
    }
  }

  return effects;
}

type TerrainPsrStepInput = Omit<
  TerrainPsrContext,
  'stepIndex' | 'enteredFeatures' | 'fromFeatures'
>;

function terrainPSRsForStep(
  options: TerrainPsrStepInput,
): readonly IPendingPSR[] {
  const context = terrainPsrContext(options);
  return [
    ...waterEntryPSRs(context),
    ...rubblePSRs(context),
    ...recklessIcePSRs(context),
    ...swampBogDownPSRs(context),
    ...buildingCollapsePSRs(context),
    ...skiddingPSRs(context),
  ];
}

/**
 * Terrain PSRs for a unit forced into `to` by a displacement (push, charge,
 * DFA, domino). MegaMek 48fcb2f64 `TWGameManager.doEntityDisplacement`
 * limits the terrain outcomes to building collapse (L9771), the bog-down
 * check (L9824, L10047-L10069) and the water check (L9851-L9866), in that
 * order. There is no rubble, ice or exiting-water roll, and the bog-down check
 * does not look at the hex the unit left. The PSRs carry no `movement-step`
 * stamp.
 */
export function planDisplacementTerrainPSRs(options: {
  readonly grid: IHexGrid;
  readonly unitId: string;
  readonly unit: ITerrainPsrMover | undefined;
  readonly from: IHexCoordinate;
  readonly to: IHexCoordinate;
  readonly movementMode?: MovementMotiveMode;
  readonly unitHeightProfile?: MovementUnitHeightProfile;
}): readonly IPendingPSR[] {
  const { from, grid, to, unit, unitId } = options;
  const context: TerrainPsrContext = {
    grid,
    movementType: MovementType.Walk,
    step: { kind: 'forward', index: 0, from, to },
    stepIndex: undefined,
    steps: [],
    unitId,
    unitTonnage: unit?.tonnage,
    unitType: unit?.unitType,
    canFall: canFall(unit, {
      movementMode: options.movementMode,
      unitHeightProfile: options.unitHeightProfile,
      inMovementPhase: false,
    }),
    canSkid: false,
    enteredFeatures: terrainFeaturesFromTag(terrainAt(grid, to)),
    fromFeatures: [],
  };
  return [
    ...buildingCollapsePSRs(context),
    ...swampBogDownPSRs(context),
    ...waterEntryPSRs(context),
  ];
}

function terrainPsrContext(options: TerrainPsrStepInput): TerrainPsrContext {
  const { grid, step } = options;
  return {
    ...options,
    stepIndex: step.index,
    enteredFeatures: terrainFeaturesFromTag(
      step.terrainEntered ?? terrainAt(grid, step.to),
    ),
    fromFeatures: terrainFeaturesFromTag(terrainAt(grid, step.from)),
  };
}

/**
 * MegaMek 48fcb2f64 `Entity.checkWaterMove` (Entity.java:9615-9639): any step
 * that changes position into a water hex rolls, whatever the hex it left. A
 * jump rolls for its landing hex (`MovePathHandler.java:1615`). A hex that is
 * ice-covered water is walked on, so it is not a water roll.
 */
function waterEntryPSRs(context: TerrainPsrContext): readonly IPendingPSR[] {
  if (!context.canFall || context.step.kind === 'turn') return [];
  if (!hasTerrainFeature(context.enteredFeatures, TerrainType.Water)) return [];
  if (hasTerrainFeature(context.enteredFeatures, TerrainType.Ice)) return [];
  if (
    context.movementMode !== undefined &&
    WATER_ENTRY_EXEMPT_MODES.has(context.movementMode)
  ) {
    return [];
  }

  return [
    createEnteringWaterPSR(context.unitId, context.stepIndex, {
      waterDepth: waterDepthFromFeatures(context.enteredFeatures),
    }),
  ];
}

/**
 * MegaMek 48fcb2f64 `Entity.checkRubbleMove` (Entity.java:9539-9568): entering
 * a rubble hex rolls, +1 for ultra-rubble (level above 5).
 */
function rubblePSRs(context: TerrainPsrContext): readonly IPendingPSR[] {
  if (
    !context.canFall ||
    !hasTerrainFeature(context.enteredFeatures, TerrainType.Rubble)
  ) {
    return [];
  }

  return [
    createRubblePSR(context.unitId, context.stepIndex, {
      rubbleLevel: terrainLevelFromFeatures(
        context.enteredFeatures,
        TerrainType.Rubble,
      ),
    }),
  ];
}

/**
 * Ice follows MegaMek 48fcb2f64 `Entity.checkRecklessMove`
 * (Entity.java:9241-9290): every non-jump step taken in a hex containing ice
 * rolls "moving recklessly" at +0 (L9280-L9281), including a turn made on the
 * ice. The careful-movement exemption (L9250) is not modelled: MekStation has
 * no careful step.
 */
function recklessIcePSRs(context: TerrainPsrContext): readonly IPendingPSR[] {
  if (!context.canFall || context.movementType === MovementType.Jump) return [];
  const { kind } = context.step;
  if (kind !== 'forward' && kind !== 'lateral' && kind !== 'turn') return [];

  const hexFeatures =
    kind === 'turn'
      ? terrainFeaturesFromTag(terrainAt(context.grid, context.step.at))
      : context.enteredFeatures;
  if (!hasTerrainFeature(hexFeatures, TerrainType.Ice)) return [];

  return [createIcePSR(context.unitId, context.stepIndex)];
}

function swampBogDownPSRs(context: TerrainPsrContext): readonly IPendingPSR[] {
  if (!shouldQueueSwampBogDownPSR(context)) return [];

  return [
    createSwampBogDownPSR(context.unitId, context.stepIndex, {
      swampDepth: terrainLevelFromFeatures(
        context.enteredFeatures,
        TerrainType.Swamp,
      ),
    }),
  ];
}

function shouldQueueSwampBogDownPSR(context: TerrainPsrContext): boolean {
  return (
    context.step.kind !== 'turn' &&
    context.movementType !== MovementType.Jump &&
    isBattleMechLikeUnitType(context.unitType) &&
    hasTerrainFeature(context.enteredFeatures, TerrainType.Swamp) &&
    !hasTerrainFeature(context.fromFeatures, TerrainType.Swamp) &&
    !hasTerrainFeature(context.enteredFeatures, TerrainType.Pavement)
  );
}

function buildingCollapsePSRs(
  context: TerrainPsrContext,
): readonly IPendingPSR[] {
  if (context.step.kind === 'turn') return [];
  if (!isBattleMechLikeUnitType(context.unitType)) return [];
  if (
    !hasOverloadedBuildingFeature(context.enteredFeatures, context.unitTonnage)
  )
    return [];

  return [createBuildingCollapsePSR(context.unitId, context.stepIndex)];
}

/**
 * MegaMek 48fcb2f64 `Entity.checkSkid` (Entity.java:9459-9534) and
 * `MovePathHandler.java:3621-3665` do not gate skidding on `canFall()`: a
 * standing QuadVee running and turning on pavement/ice in tracked/wheeled
 * vehicle mode still takes a skid check (without falling on failure per
 * `TWGameManager.java:9369`). Non-Mek vehicle terrain outcomes remain
 * unrepresented (`isBattleMechLikeUnitType`).
 */
function skiddingPSRs(context: TerrainPsrContext): readonly IPendingPSR[] {
  if (
    !context.canSkid ||
    context.step.kind !== 'turn' ||
    movementModeForPath(context.movementType) !== 'run' ||
    !isSkidTerrain(
      terrainFeaturesFromTag(terrainAt(context.grid, context.step.at)),
    )
  ) {
    return [];
  }
  return [
    createSkiddingPSR(
      context.unitId,
      context.step.index,
      calculateMovementBeforeSkidModifier(
        countHexesMovedBeforeStep(context.steps, context.step.index),
      ),
    ),
  ];
}

function isJumpIntoSwampBogDown(
  grid: IHexGrid,
  movementType: MovementType,
  step: TerrainBearingMovementStep,
  unitType: string | undefined,
): boolean {
  if (movementType !== MovementType.Jump || step.kind !== 'jump') return false;
  if (!isBattleMechLikeUnitType(unitType)) return false;
  const enteredFeatures = terrainFeaturesFromTag(
    step.terrainEntered ?? terrainAt(grid, step.to),
  );
  const fromFeatures = terrainFeaturesFromTag(terrainAt(grid, step.from));
  return (
    hasTerrainFeature(enteredFeatures, TerrainType.Swamp) &&
    !hasTerrainFeature(fromFeatures, TerrainType.Swamp) &&
    !hasTerrainFeature(enteredFeatures, TerrainType.Pavement)
  );
}

function countHexesMovedBeforeStep(
  steps: readonly TerrainBearingMovementStep[],
  stepIndex: number,
): number {
  return steps.filter(
    (candidate) =>
      candidate.index < stepIndex &&
      (candidate.kind === 'forward' ||
        candidate.kind === 'lateral' ||
        candidate.kind === 'jump'),
  ).length;
}

function calculateMovementBeforeSkidModifier(distance: number): number {
  return movementBeforeSkidModifiers.find(([min]) => distance > min)?.[1] ?? -1;
}

/**
 * MegaMek 48fcb2f64 `Mek.canFall` (Mek.java:2154-2156), `QuadVee.canFall`
 * (QuadVee.java:401-405), `LandAirMek.canFall` (LandAirMek.java:1105-1107),
 * and `Entity.canFall` (Entity.java:17088-17100):
 * only a standing Mek makes the fall rolls for water, rubble, skid and ice;
 * QuadVees in vehicle mode cannot fall unless actively converting during the
 * Movement phase; LAMs in Fighter mode cannot fall; other entities inherit
 * `Entity.canFall() == false`.
 */
export function canFall(
  unit: ITerrainPsrMover | undefined,
  options?: ICanFallOptions,
): boolean {
  return (
    isBattleMechLikeUnitType(unit?.unitType) &&
    unit?.prone !== true &&
    !isQuadVeeVehicleFallBlocked(unit, options) &&
    !isLamFighterFallBlocked(unit, options)
  );
}

function isLamFighterFallBlocked(
  unit: ITerrainPsrMover | undefined,
  options?: ICanFallOptions,
): boolean {
  if (!unit || unit.conversionMode === undefined) return false;
  const profile =
    options?.unitHeightProfile ??
    (isLamUnitType(normalizedKey(unit.unitType))
      ? { kind: 'lam' as const }
      : undefined);
  return normalizedConversionMode(unit.conversionMode, profile) === 'fighter';
}

export { isBattleMechLikeUnitType };

function isSkidTerrain(terrainFeatures: readonly ITerrainFeature[]): boolean {
  return (
    hasTerrainFeature(terrainFeatures, TerrainType.Pavement) ||
    hasTerrainFeature(terrainFeatures, TerrainType.Ice)
  );
}
