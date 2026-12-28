/**
 * The MP a move had really cost when it stopped part of the way (MegaMek
 * 48fcb2f64 MovePathHandler.java:1868-1900 reads the MP used at the step that
 * failed). The order's cost less the price of what was left undone, so what
 * was paid before the first hex stays counted.
 */
import type {
  IEnvironmentalConditions,
  IHexCoordinate,
  IHexGrid,
  IMovementCapability,
  IMovementDeclaredPayload,
  IMovementStep,
  IUnitGameState,
  MovementType,
} from '@/types/gameplay';

import {
  calculatePathMovementCost,
  getPavementRoadBonusMP,
} from './calculations';
import {
  movementCostContextForCapability,
  pilotMovementFacts,
} from './costContext';
import { getHullDownEntryCost } from './hullDownExit';
import {
  lateralShiftUnitContextForUnit,
  resolveMovementCapabilityWithUnitLegProfile,
} from './lateralShift';
import { movementModeForPath } from './mode';
import { earnsRoadBonus, roadBonusOn } from './roadBonus';

/** What the order was priced with. */
export interface IMovePricing {
  readonly unit: IUnitGameState;
  readonly capability?: IMovementCapability;
  readonly environmentalConditions?: IEnvironmentalConditions;
  readonly optionalRules?: readonly string[];
}

/** The travel mode and terrain rules a unit's order was priced with. */
function pricedWith(
  movementType: MovementType,
  { unit, capability, environmentalConditions, optionalRules }: IMovePricing,
) {
  const effective = capability
    ? (resolveMovementCapabilityWithUnitLegProfile(unit, capability) ??
      capability)
    : undefined;
  const facts = {
    environmentalConditions,
    optionalRules,
    ...pilotMovementFacts(unit),
  };
  const context = effective
    ? movementCostContextForCapability(movementType, effective, {
        ...facts,
        lateralShiftUnit: lateralShiftUnitContextForUnit(unit, effective),
      })
    : { declaredMovementType: movementType, ...facts };
  return { context, mode: movementModeForPath(movementType, effective) };
}

/**
 * The MP a vehicle's walk and run gain while it has kept to pavement and
 * road (MegaMek 48fcb2f64 MoveStep.java:2307-2328).
 */
export function roadBonusAlong(
  path: readonly IHexCoordinate[],
  movementType: MovementType,
  grid: IHexGrid,
  pricing: IMovePricing,
): number {
  const { context, mode } = pricedWith(movementType, pricing);
  return roadBonusOn(grid, path, mode, context);
}

/**
 * Whether a vehicle's cut-short move leaves it without the road bonus for the
 * rest of the turn. Only the turn's first order decides that.
 */
export function losesRoadBonus(
  path: readonly IHexCoordinate[],
  { movementType, afterFall }: IMovementDeclaredPayload,
  turnsFirst: boolean,
  grid: IHexGrid,
  pricing: IMovePricing,
): boolean {
  const { context, mode } = pricedWith(movementType, pricing);
  return (
    !afterFall &&
    getPavementRoadBonusMP(mode, context) > 0 &&
    !earnsRoadBonus(grid, path, turnsFirst)
  );
}

/**
 * MP of the drop or the hull down that ends a move. It comes after the whole
 * route, so a move that stops on the way never paid it
 * (MovePathHandler.java:5089-5128).
 */
function endingPostureMp(
  declared: IMovementDeclaredPayload,
  { unit, capability }: IMovePricing,
): number {
  const drop = declared.steps?.find((step) => step.kind === 'goProne');
  if (!declared.hullDownEntryAttempt || !capability) return drop?.mpCost ?? 0;
  const standing = { ...unit, prone: false, hullDown: false };
  return getHullDownEntryCost(standing, capability);
}

/**
 * MP spent once the step at `stopIndex` is done: each hex left unentered is
 * priced by its terrain, each turn left unmade by what its step charged, and
 * the drop or hull down the move was to end with is taken off.
 */
export function mpSpentBy(
  declared: IMovementDeclaredPayload,
  steps: readonly IMovementStep[],
  stopIndex: number,
  grid: IHexGrid,
  pricing: IMovePricing,
): number {
  const { context, mode } = pricedWith(declared.movementType, pricing);
  let unspent = endingPostureMp(declared, pricing);
  for (const step of steps) {
    if (step.index <= stopIndex) continue;
    if (step.kind === 'forward') {
      unspent += calculatePathMovementCost(
        grid,
        [step.from, step.to],
        mode,
        context,
        { startsMove: false },
      );
    } else if (step.kind === 'turn' || step.kind === 'lateral') {
      unspent += step.mpCost;
    }
  }
  return Math.max(0, declared.mpUsed - unspent);
}
