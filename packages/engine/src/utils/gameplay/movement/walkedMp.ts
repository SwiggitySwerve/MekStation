/**
 * The MP a move had really cost when it stopped part of the way (MegaMek
 * 48fcb2f64 MovePathHandler.java:1868-1900 reads the MP used at the step that
 * failed). The order's cost less the price of what was left undone, so what
 * was paid before the first hex stays counted.
 */
import type {
  IEnvironmentalConditions,
  IHexGrid,
  IMovementCapability,
  IMovementDeclaredPayload,
  IMovementStep,
  IUnitGameState,
} from '@/types/gameplay';

import { calculatePathMovementCost } from './calculations';
import {
  movementCostContextForCapability,
  pilotMovementFacts,
} from './costContext';
import {
  lateralShiftUnitContextForUnit,
  resolveMovementCapabilityWithUnitLegProfile,
} from './lateralShift';
import { movementModeForPath } from './mode';

/** What the order was priced with. */
export interface IMovePricing {
  readonly unit: IUnitGameState;
  readonly capability?: IMovementCapability;
  readonly environmentalConditions?: IEnvironmentalConditions;
  readonly optionalRules?: readonly string[];
}

/**
 * MP spent once the step at `stopIndex` is done: each hex left unentered is
 * priced by its terrain and each turn left unmade by what its step charged.
 */
export function mpSpentBy(
  declared: IMovementDeclaredPayload,
  steps: readonly IMovementStep[],
  stopIndex: number,
  grid: IHexGrid,
  { unit, capability, environmentalConditions, optionalRules }: IMovePricing,
): number {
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
    ? movementCostContextForCapability(declared.movementType, effective, {
        ...facts,
        lateralShiftUnit: lateralShiftUnitContextForUnit(unit, effective),
      })
    : { declaredMovementType: declared.movementType, ...facts };
  const mode = movementModeForPath(declared.movementType, effective);
  let unspent = 0;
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
