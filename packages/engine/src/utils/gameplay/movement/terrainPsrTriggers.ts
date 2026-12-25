import {
  MovementType,
  PSRTrigger,
  type IGameEvent,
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
  createBackwardLevelPSR,
  createEnteringWaterPSR,
  createIceLandingPSR,
  createIcePSR,
  createRubblePSR,
  createSwampBogDownPSR,
} from '@/utils/gameplay/pilotingSkillRolls';
import {
  isLamUnitType,
  isBattleMechLikeUnitType,
  normalizedKey,
} from '@/utils/unit/mekUnitTypeTokens';

import { levelsBetween } from './backwardMove';
import { wallOf, type IWallMover } from './buildingWalls';
import { fallDropBetween } from './fallDrop';
import { strainsIce } from './iceStep';
import {
  isQuadVeeVehicleFallBlocked,
  normalizedConversionMode,
  type IQuadVeeFallBlockOptions,
} from './runtimeConversionMode';
import { planSkiddingPSRs } from './skidPsr';
import {
  hasOverloadedBuildingFeature,
  hasTerrainFeature,
  terrainAt,
  terrainFeaturesFromTag,
  terrainLevelFromFeatures,
  waterDepthFromFeatures,
} from './terrainFeatureQueries';
import { isFreeWaterEntry, WATER_ENTRY_EXEMPT_MODES } from './waterEntryRoll';

export type TerrainBearingMovementStep = {
  readonly kind: string;
  readonly index: number;
  readonly at?: IHexCoordinate;
  readonly from?: IHexCoordinate;
  readonly to?: IHexCoordinate;
  readonly terrainEntered?: string;
  /** 'backward' or '…-backwards' for a step taken backwards. */
  readonly direction?: string;
};

/** The unit facts the terrain triggers read, captured before the move. */
export interface ITerrainPsrMover extends IWallMover {
  readonly isStuck?: boolean;
  readonly prone?: boolean;
  readonly conversionMode?: MovementConversionMode | number;
  readonly pendingConversionStepCount?: number;
  readonly pendingConversionMpCost?: number;
  /** How the unit moved this turn; a forced move into water reads it. */
  readonly movementThisTurn?: MovementType;
}

type ICanFallOptions = IQuadVeeFallBlockOptions;

/**
 * One effect of moving through terrain, in step order. A `psr` is queued for
 * later resolution; `stuck` marks a BattleMech that jumped into bog-down
 * terrain, which sticks without a roll; `wall` a building's wall that a
 * ProtoMech breaks through without a roll; `roof` one that gives way under a
 * jump, without a roll too; `ice` some over water that may break under the unit,
 * with the roll a landing on it needs.
 */
export type MovementTerrainEffect =
  | { readonly kind: 'psr'; readonly psr: IPendingPSR }
  | { readonly kind: 'wall' }
  | { readonly kind: 'ice'; readonly landing?: IPendingPSR }
  | {
      readonly kind: 'roof';
      readonly reason: string;
      readonly reasonCode: PSRTrigger.BuildingCollapse;
    }
  | {
      readonly kind: 'stuck';
      readonly reason: string;
      readonly reasonCode: PSRTrigger.SwampBogDown;
    };

export const JUMPED_INTO_BOG_DOWN_REASON = 'Jumped into bog-down terrain';
const ROOF_GAVE_WAY_REASON = 'Building collapse';

/** One planned terrain effect with the movement step that raised it. */
export interface IPlannedMovementTerrainEffect {
  readonly effect: MovementTerrainEffect;
  readonly step: TerrainBearingMovementStep;
}

/** Inputs to the movement terrain planner. */
export interface IMovementTerrainPlanOptions {
  readonly grid: IHexGrid;
  readonly unitId: string;
  readonly unit: ITerrainPsrMover | undefined;
  readonly movementType: MovementType;
  readonly movementMode?: MovementMotiveMode;
  readonly unitHeightProfile?: MovementUnitHeightProfile;
  readonly convertingNow?: boolean;
  /**
   * Producer 4 (sequenced-turn battles) skid rules, documented on
   * `planSkiddingPSRs`: one check per hex turned in, and a paved road or
   * bridge counts as pavement. Producers 1-3 and the standalone runner leave
   * it off and check each turn step on pavement or ice.
   */
  readonly sequencedTurnSkids?: boolean;
  /** The move began by standing up, so its first turns never skid. */
  readonly startsAfterStanding?: boolean;
  readonly steps: readonly TerrainBearingMovementStep[];
  readonly optionalRules?: readonly string[];
  /** The battle's log and the hexes of earlier orders, for building walls. */
  readonly events?: readonly IGameEvent[];
  readonly hexesBefore?: number;
}

type TerrainPsrContext = {
  readonly grid: IHexGrid;
  readonly movementType: MovementType;
  readonly step: TerrainBearingMovementStep;
  /** The step ordinal stamped into `movement-step:<n>`; none for displacement. */
  readonly stepIndex: number | undefined;
  readonly steps: readonly TerrainBearingMovementStep[];
  readonly unitId: string;
  readonly unitType?: string;
  readonly canFall: boolean;
  /** A vehicle that is not a VTOL. */
  readonly drives?: boolean;
  readonly canSkid: boolean;
  readonly movementMode?: MovementMotiveMode;
  readonly enteredFeatures: readonly ITerrainFeature[];
  readonly fromFeatures: readonly ITerrainFeature[];
  readonly sequencedTurnSkids?: boolean;
  readonly startsAfterStanding?: boolean;
  /** The Core water house rule lets this entry pass without a roll. */
  readonly freeWaterEntry?: boolean;
};

/**
 * The single producer of movement terrain PSRs. Both the standalone runner and
 * the interactive session apply these effects; neither re-derives them.
 */
export function planMovementTerrainEffects(
  options: IMovementTerrainPlanOptions,
): readonly MovementTerrainEffect[] {
  return planMovementTerrainEffectSteps(options).map(({ effect }) => effect);
}

/**
 * The same plan as `planMovementTerrainEffects`, with the step that raised
 * each effect, so a pre-lock forecast can place it on the map.
 */
export function planMovementTerrainEffectSteps(
  options: IMovementTerrainPlanOptions,
): readonly IPlannedMovementTerrainEffect[] {
  const { grid, movementMode, movementType, steps, unit, unitId } = options;
  const unitCanFall = canFall(unit, {
    movementMode,
    unitHeightProfile: options.unitHeightProfile,
    inMovementPhase: true,
    convertingNow: options.convertingNow,
  });
  const unitCanSkid =
    isBattleMechLikeUnitType(unit?.unitType) && unit?.prone !== true;
  const effects: IPlannedMovementTerrainEffect[] = [];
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
        effect: {
          kind: 'stuck',
          reason: JUMPED_INTO_BOG_DOWN_REASON,
          reasonCode: PSRTrigger.SwampBogDown,
        },
        step,
      });
      continue;
    }

    for (const psr of terrainPSRsForStep({
      grid,
      movementType,
      step,
      steps,
      unitId,
      unitType: unit?.unitType,
      canFall: unitCanFall,
      drives: unit?.combatState?.kind === 'vehicle' && movementMode !== 'vtol',
      canSkid: unitCanSkid,
      movementMode,
      sequencedTurnSkids: options.sequencedTurnSkids,
      startsAfterStanding: options.startsAfterStanding,
      freeWaterEntry: isFreeWaterEntry(options.optionalRules, movementType),
    })) {
      effects.push({ effect: { kind: 'psr', psr }, step });
    }
    const entered = terrainFeaturesFromTag(
      step.terrainEntered ?? terrainAt(grid, step.to),
    );
    if (strainsIce(step.kind, entered, unit, movementMode)) {
      effects.push({
        effect: {
          kind: 'ice',
          ...(step.kind === 'jump' && unitCanFall
            ? { landing: createIceLandingPSR(unitId, step.index) }
            : {}),
        },
        step,
      });
    }
    if (overloadsRoof(grid, step, unit)) {
      effects.push({
        effect: {
          kind: 'roof',
          reason: ROOF_GAVE_WAY_REASON,
          reasonCode: PSRTrigger.BuildingCollapse,
        },
        step,
      });
    }
    const wall = wallOf({ ...options, step });
    if (wall) {
      const effect: MovementTerrainEffect =
        wall === 'brush' ? { kind: 'wall' } : { kind: 'psr', psr: wall };
      effects.push({ effect, step });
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
    ...backwardLevelPSRs(context),
    ...rubblePSRs(context),
    ...recklessIcePSRs(context),
    ...swampBogDownPSRs(context),
    ...planSkiddingPSRs(context),
  ];
}

/**
 * Terrain PSRs for a unit forced into `to` by a displacement (push, charge,
 * DFA, domino). MegaMek 48fcb2f64 `TWGameManager.doEntityDisplacement`
 * limits the terrain outcomes to the bog-down check (L9824, L10047-L10069)
 * and the water check (L9851-L9866), in that order. There is no rubble, ice or
 * exiting-water roll, and the bog-down check does not look at the hex the unit
 * left and takes no ground. The PSRs carry no `movement-step` stamp.
 */
export function planDisplacementTerrainPSRs(options: {
  readonly grid: IHexGrid;
  readonly unitId: string;
  readonly unit: ITerrainPsrMover | undefined;
  readonly from: IHexCoordinate;
  readonly to: IHexCoordinate;
  readonly movementMode?: MovementMotiveMode;
  readonly optionalRules?: readonly string[];
}): readonly IPendingPSR[] {
  const { from, grid, to, unit, unitId } = options;
  const context: TerrainPsrContext = {
    grid,
    movementType: MovementType.Walk,
    step: { kind: 'forward', index: 0, from, to },
    stepIndex: undefined,
    steps: [],
    unitId,
    unitType: unit?.unitType,
    canFall: canFall(unit, {
      movementMode: options.movementMode,
      inMovementPhase: false,
    }),
    canSkid: false,
    freeWaterEntry: isFreeWaterEntry(
      options.optionalRules,
      unit?.movementThisTurn,
    ),
    enteredFeatures: terrainFeaturesFromTag(terrainAt(grid, to)),
    fromFeatures: [],
  };
  return [
    ...swampBogDownPSRs(context).map(
      (psr): IPendingPSR => ({
        ...psr,
        noGround: true,
      }),
    ),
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
  if (!context.canFall || context.freeWaterEntry) return [];
  if (context.step.kind === 'turn') return [];
  if (!hasTerrainFeature(context.enteredFeatures, TerrainType.Water)) return [];
  if (hasTerrainFeature(context.enteredFeatures, TerrainType.Ice)) return [];
  if (
    context.movementMode !== undefined &&
    WATER_ENTRY_EXEMPT_MODES.has(context.movementMode)
  ) {
    return [];
  }

  return [
    withStepFallDrop(
      context,
      createEnteringWaterPSR(context.unitId, context.stepIndex, {
        waterDepth: waterDepthFromFeatures(context.enteredFeatures),
      }),
    ),
  ];
}

/**
 * A backward step to another level rolls (only the optional rule lets one be
 * taken): a 'Mech to stay up, a vehicle to drive (MovePathHandler.java:
 * 4629-4673); infantry and ProtoMechs roll nothing. MegaMek drops a 'Mech that
 * fails in the lower hex with no height, so no fall drop is attached.
 */
function backwardLevelPSRs(context: TerrainPsrContext): readonly IPendingPSR[] {
  const { grid, step, movementMode } = context;
  if (
    !(context.canFall || context.drives) ||
    !step.direction?.includes('backward') ||
    !step.from ||
    !step.to
  ) {
    return [];
  }
  return levelsBetween(grid, step.from, step.to, movementMode) === 0
    ? []
    : [createBackwardLevelPSR(context.unitId, context.stepIndex)];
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
    withStepFallDrop(
      context,
      createRubblePSR(context.unitId, context.stepIndex, {
        rubbleLevel: terrainLevelFromFeatures(
          context.enteredFeatures,
          TerrainType.Rubble,
        ),
      }),
    ),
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

  return [
    withStepFallDrop(context, createIcePSR(context.unitId, context.stepIndex)),
  ];
}

/**
 * A walking step that fails its check drops the unit between the two hexes. A
 * jump, and a displacement of one level or less, fall where the unit lands
 * (MegaMek 48fcb2f64 MovePathHandler.java:1615, 3814, 3821, 4145 and
 * TWGameManager.java:9851-9866).
 */
function withStepFallDrop(
  context: TerrainPsrContext,
  psr: IPendingPSR,
): IPendingPSR {
  const { kind } = context.step;
  if (
    context.stepIndex === undefined ||
    (kind !== 'forward' && kind !== 'lateral')
  )
    return psr;
  const fallDrop = fallDropBetween(
    context.grid,
    context.step.from,
    context.step.to,
  );
  return fallDrop ? { ...psr, fallDrop } : psr;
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

/**
 * A jump that ends on a roof too weak for the unit (MovePathHandler.java:1650).
 * The load on the ground floor brings nothing down
 * (BuildingCollapseHandler.java:205-215), so walking into a building, or being
 * pushed into one, only breaks its wall.
 */
function overloadsRoof(
  grid: IHexGrid,
  step: TerrainBearingMovementStep,
  unit: ITerrainPsrMover | undefined,
): boolean {
  return (
    step.kind === 'jump' &&
    hasOverloadedBuildingFeature(
      terrainFeaturesFromTag(step.terrainEntered ?? terrainAt(grid, step.to)),
      unit?.tonnage,
    )
  );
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
