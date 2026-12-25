import type {
  IMovementCapability,
  IEnvironmentalConditions,
  MovementPavementRoadBonusProfile,
  MovementTerrainProfile,
  IMovementWaterCapability,
  IUnitGameState,
} from '@/types/gameplay';

import { MovementType } from '@/types/gameplay';
import {
  environmentalSpecialtyOf,
  scaleMovementPoints,
} from '@/utils/gameplay/environmentalModifiers';
import { hasQuirk } from '@/utils/gameplay/quirkModifiers/catalog';
import { hasSPA } from '@/utils/gameplay/spaModifiers/canonicalize';

import {
  vehicleTerrainFacts,
  type IVehicleTerrainFacts,
} from './vehicleTerrain';

/**
 * Explicit typed unit/chassis facts for single-step forward lateral shift
 * legality (`MovePath.java:271-292`, `SideStepStep.java:47-58`). Omitted when
 * a caller has no unit-level facts so legacy callers never fabricate state.
 */
export interface ILateralShiftUnitContext {
  readonly unitType?: string;
  readonly combatStateKind?: 'vehicle' | 'proto' | 'squad' | 'platoon' | 'aero';
  readonly isQuad?: boolean;
  readonly isTripod?: boolean;
  readonly hasBadTripodLeg?: boolean;
  readonly isQuadVeeVehicleMode?: boolean;
  readonly isQuadVeeConverting?: boolean;
}

export interface IMovementCostContext {
  /**
   * The most a swimming squad may have spent when a step touches land. MegaMek
   * 48fcb2f64, MoveStep.java:2404-2408: only a step from water to water has
   * the UMU MP.
   */
  readonly landBudget?: number;
  /** The planned move goes backwards (see `backwardMove.ts`). */
  readonly backward?: true;
  /** That backward move may go up or down one level. */
  readonly backwardLevels?: true;
  /** A flying squad that has landed: ground terrain may stop it. */
  readonly landedInfantry?: true;
  /** The most infantry pays to walk its first hex, whatever is in it. */
  readonly firstHexMaxMP?: number;
  readonly declaredMovementType?: MovementType;
  readonly isFirstStep?: boolean;
  readonly movementTerrainProfile?: MovementTerrainProfile;
  readonly environmentalConditions?: IEnvironmentalConditions;
  readonly pavementRoadBonusProfile?: MovementPavementRoadBonusProfile;
  readonly optionalRules?: readonly string[] | undefined;
  readonly pilotAbilities?: readonly string[] | undefined;
  /** The mover has Animal Mimicry and the legs or quirk it works with. */
  readonly animalMimicGait?: boolean;
  /** What the mover's Environmental Specialist was taken for. */
  readonly environmentalSpecialty?: string;
  /** The mover's searchlight is on. */
  readonly searchlightOn?: true;
  /** Set for a tracked, wheeled or hover vehicle (`vehicleTerrain.ts`). */
  readonly vehicleTerrain?: IVehicleTerrainFacts;
  readonly unitHeight?: number;
  readonly waterCapability?: IMovementWaterCapability;
  /** What a platoon's motion and beast change about terrain. */
  readonly infantryTraits?: IMovementCapability['infantryTraits'];
  readonly lateralShiftUnit?: ILateralShiftUnitContext;
}

/**
 * What the mover's pilot and chassis change about terrain cost. MegaMek
 * 48fcb2f64a1b Terrain.java:470: Animal Mimicry needs four legs, or two and
 * the "animalistic" quirk.
 */
export function pilotMovementFacts(unit: {
  readonly abilities?: readonly string[];
  readonly isQuad?: boolean;
  readonly unitQuirks?: readonly string[];
  readonly designatedEnvironment?: string;
  readonly unitType?: string;
  readonly motionType?: string;
  readonly tonnage?: number;
  readonly terrainGear?: IUnitGameState['terrainGear'];
}): Pick<
  IMovementCostContext,
  | 'pilotAbilities'
  | 'animalMimicGait'
  | 'environmentalSpecialty'
  | 'vehicleTerrain'
> {
  const specialty = environmentalSpecialtyOf(
    unit.abilities ?? [],
    unit.designatedEnvironment,
  );
  const vehicleTerrain = vehicleTerrainFacts(unit);
  return {
    pilotAbilities: unit.abilities,
    ...(hasSPA(unit.abilities ?? [], 'animal_mimic') &&
    (unit.isQuad === true || hasQuirk(unit.unitQuirks ?? [], 'animalistic'))
      ? { animalMimicGait: true }
      : {}),
    ...(specialty ? { environmentalSpecialty: specialty } : {}),
    ...(vehicleTerrain ? { vehicleTerrain } : {}),
  };
}

type MovementStepContextDefaults = Pick<
  IMovementCostContext,
  | 'animalMimicGait'
  | 'environmentalConditions'
  | 'environmentalSpecialty'
  | 'isFirstStep'
  | 'lateralShiftUnit'
  | 'optionalRules'
  | 'pilotAbilities'
  | 'vehicleTerrain'
>;

/**
 * Whether this is a platoon with 0 walking MP, which may still walk one hex
 * (MegaMek 48fcb2f64, ConvInfantry.java:2823-2825, MoveStep.java:2580).
 */
export function isMinimalGroundMover(capability: IMovementCapability): boolean {
  return (
    capability.movementTerrainProfile === 'infantry' &&
    walkMPInConditions(capability) === 0 &&
    (capability.movementMode ?? 'walk') === 'walk'
  );
}

/**
 * Whether heat takes walking MP. It takes none from an aircraft (MegaMek
 * 48fcb2f64 Aero.java:471-520) or from a Land-Air 'Mech out of its 'Mech mode:
 * wheeled as a fighter (LandAirMek.java:408-475), `wige` as an AirMek, whose MP
 * here are those of cruising and flanking, three times the jump MP
 * (LandAirMek.java:368-382). A QuadVee driving as a vehicle makes no heat by
 * moving but is slowed (QuadVee.java:210-227).
 */
function heatSlows({
  movementHeatProfile,
  movementMode,
  unitHeightProfile,
}: IMovementCapability): boolean {
  if (unitHeightProfile?.kind === 'lam') {
    return movementMode !== 'wheeled' && movementMode !== 'wige';
  }
  return (
    movementHeatProfile !== 'none' || unitHeightProfile?.kind === 'quadvee'
  );
}

/** The walking MP the battle's conditions, gravity and heat leave. */
export function walkMPInConditions(
  capability: IMovementCapability,
  heatPenalty = 0,
): number {
  const { walkMP, conditionsMPLost = 0, gravity = 1 } = capability;
  const heatLoss = heatSlows(capability) ? heatPenalty : 0;
  return scaleMovementPoints(
    Math.max(0, walkMP - Math.max(0, heatLoss) - conditionsMPLost),
    gravity,
  );
}

/**
 * The walking MP of a platoon or squad, which may always walk one hex;
 * undefined for any other unit. Artillery platoons pay for turns, and
 * mechanized ones have no infantry terrain profile, so no one of these marks
 * every platoon and squad.
 */
export function infantryWalkMP(
  capability: IMovementCapability,
): number | undefined {
  const infantry =
    capability.turnsAreFree === true ||
    capability.movementTerrainProfile === 'infantry' ||
    capability.pavementRoadBonusProfile === 'tacops_infantry';
  if (!infantry) return undefined;
  return (
    landBudgetFor(MovementType.Walk, capability).landBudget ??
    walkMPInConditions(capability)
  );
}

/**
 * Infantry may always walk one hex it may enter, even when that costs more MP
 * than it has. The step takes all its walking MP, so it goes no further
 * (MegaMek 48fcb2f64, MoveStep.java:2481-2494, 2580, 3295).
 */
function firstHexMaxMP(
  movementType: MovementType,
  capability: IMovementCapability,
): Pick<IMovementCostContext, 'firstHexMaxMP'> {
  const budget = infantryWalkMP(capability);
  if (budget === undefined || movementType !== MovementType.Walk) return {};
  return { firstHexMaxMP: Math.max(1, budget) };
}

/** `landMP`, with what running adds to the swimming MP, in the gravity. */
export function landBudgetFor(
  movementType: MovementType,
  { landMP, walkMP, runMP, gravity }: IMovementCapability,
): Pick<IMovementCostContext, 'landBudget'> {
  if (landMP === undefined || movementType === MovementType.Jump) return {};
  const extra = movementType === MovementType.Walk ? 0 : runMP - walkMP;
  return { landBudget: scaleMovementPoints(landMP + extra, gravity ?? 1) };
}

export function movementCostContextForCapability(
  movementType: MovementType,
  capability: IMovementCapability,
  stepContext: MovementStepContextDefaults = {},
): IMovementCostContext {
  return {
    declaredMovementType: movementType,
    ...(capability.backward ? { backward: true } : {}),
    ...(capability.backwardLevels ? { backwardLevels: true } : {}),
    ...(capability.searchlightOn ? { searchlightOn: true } : {}),
    ...(capability.landed ? { landedInfantry: true } : {}),
    ...firstHexMaxMP(movementType, capability),
    ...landBudgetFor(movementType, capability),
    ...(stepContext.isFirstStep !== undefined
      ? { isFirstStep: stepContext.isFirstStep }
      : {}),
    ...(capability.movementTerrainProfile !== undefined
      ? { movementTerrainProfile: capability.movementTerrainProfile }
      : {}),
    ...(capability.pavementRoadBonusProfile !== undefined
      ? { pavementRoadBonusProfile: capability.pavementRoadBonusProfile }
      : {}),
    ...(stepContext.environmentalConditions !== undefined
      ? { environmentalConditions: stepContext.environmentalConditions }
      : {}),
    ...(stepContext.optionalRules !== undefined
      ? { optionalRules: stepContext.optionalRules }
      : {}),
    ...(stepContext.pilotAbilities !== undefined
      ? { pilotAbilities: stepContext.pilotAbilities }
      : {}),
    ...(stepContext.animalMimicGait !== undefined
      ? { animalMimicGait: stepContext.animalMimicGait }
      : {}),
    ...(stepContext.environmentalSpecialty !== undefined
      ? { environmentalSpecialty: stepContext.environmentalSpecialty }
      : {}),
    ...(stepContext.vehicleTerrain !== undefined
      ? { vehicleTerrain: stepContext.vehicleTerrain }
      : {}),
    ...(stepContext.lateralShiftUnit !== undefined
      ? { lateralShiftUnit: stepContext.lateralShiftUnit }
      : {}),
    ...(capability.unitHeight !== undefined
      ? { unitHeight: capability.unitHeight }
      : {}),
    waterCapability: capability.waterCapability,
    ...(capability.infantryTraits !== undefined
      ? { infantryTraits: capability.infantryTraits }
      : {}),
  };
}

/**
 * Single owner for capability + caller movement cost-context overlay.
 * Reuses `movementCostContextForCapability` for capability defaults and
 * fallback step context, then applies explicitly defined overrides from
 * `movementContext` (preserving meaningful falsy values such as `false`, `0`,
 * empty arrays, and empty objects while ignoring explicit `undefined` keys).
 */
export function resolveMovementCostContextForCapability(
  movementType: MovementType,
  capability: IMovementCapability,
  movementContext?: IMovementCostContext,
  fallbackStepContext?: MovementStepContextDefaults,
): IMovementCostContext {
  const base = movementCostContextForCapability(movementType, capability, {
    environmentalConditions:
      movementContext?.environmentalConditions ??
      fallbackStepContext?.environmentalConditions,
    isFirstStep:
      movementContext?.isFirstStep ?? fallbackStepContext?.isFirstStep,
    optionalRules:
      movementContext?.optionalRules ?? fallbackStepContext?.optionalRules,
    pilotAbilities:
      movementContext?.pilotAbilities ?? fallbackStepContext?.pilotAbilities,
    animalMimicGait:
      movementContext?.animalMimicGait ?? fallbackStepContext?.animalMimicGait,
    environmentalSpecialty:
      movementContext?.environmentalSpecialty ??
      fallbackStepContext?.environmentalSpecialty,
    vehicleTerrain:
      movementContext?.vehicleTerrain ?? fallbackStepContext?.vehicleTerrain,
    lateralShiftUnit:
      movementContext?.lateralShiftUnit ??
      fallbackStepContext?.lateralShiftUnit,
  });
  if (!movementContext) {
    return base;
  }
  return {
    ...base,
    ...(movementContext.declaredMovementType !== undefined
      ? { declaredMovementType: movementContext.declaredMovementType }
      : {}),
    ...(movementContext.movementTerrainProfile !== undefined
      ? { movementTerrainProfile: movementContext.movementTerrainProfile }
      : {}),
    ...(movementContext.pavementRoadBonusProfile !== undefined
      ? {
          pavementRoadBonusProfile: movementContext.pavementRoadBonusProfile,
        }
      : {}),
    ...(movementContext.unitHeight !== undefined
      ? { unitHeight: movementContext.unitHeight }
      : {}),
    ...(movementContext.waterCapability !== undefined
      ? { waterCapability: movementContext.waterCapability }
      : {}),
    ...(movementContext.infantryTraits !== undefined
      ? { infantryTraits: movementContext.infantryTraits }
      : {}),
  };
}

/**
 * Effective first-step flag for a movement step (MegaMek 48fcb2f64
 * `MoveStep.java:938-943` `evaluateFirstStep`). An explicit later-step
 * caller context (`context.isFirstStep === false`) remains `false` even on
 * the first step of a suffix path; otherwise `stepIsFirst` decides.
 */
export function effectiveStepIsFirst(
  context: IMovementCostContext | undefined,
  stepIsFirst: boolean,
): boolean {
  return stepIsFirst && context?.isFirstStep !== false;
}

export function movementCostContextForStep(
  context: IMovementCostContext,
  isFirstStep: boolean,
): IMovementCostContext {
  const effectiveFirstStep = effectiveStepIsFirst(context, isFirstStep);
  if (context.isFirstStep === effectiveFirstStep) return context;
  return { ...context, isFirstStep: effectiveFirstStep };
}
