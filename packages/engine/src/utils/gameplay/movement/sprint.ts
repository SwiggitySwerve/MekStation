/**
 * TacOps sprinting, an optional rule off unless switched on (MegaMek 48fcb2f64
 * OptionsConstants `tacops_sprint`, MoveStep.java:4905-4918). Shooting,
 * melee and spotting after a sprint are barred by their own owners.
 */
import {
  MovementType,
  type IHexCoordinate,
  type IHexGrid,
  type IMovementCapability,
  type IPendingPSR,
  type IUnitGameState,
} from '@/types/gameplay';
import { createSprintingWithBoosterPSR } from '@/utils/gameplay/pilotingSkillRolls';

import { hasWorkingMASC, hasWorkingSupercharger } from './movementBoosterState';
import { getMaxMP, getSprintMPForCapability } from './movementCapability';
import { boosterMPFigures } from './movementEnhancementPlan';
import { TACOPS_SPRINT } from './movementRuleIds';
import {
  terrainAt,
  terrainFeaturesFromTag,
  terrainPilotingModifier,
} from './terrainFeatureQueries';
import { canFall } from './terrainPsrTriggers';

/**
 * Why this unit may not sprint, or null. Only 'Mechs sprint. A destroyed hip
 * holds the sprint at the running MP (Mek.java:1799-1801), and a unit that
 * cannot run cannot sprint (MoveStep.java:2532). A unit that already stood
 * with the Stand Up order rolled without the sprinting +2 of
 * `standingMover`, so it may not sprint this turn.
 */
export function sprintBlockedReason(
  capability: IMovementCapability,
  optionalRules: readonly string[] | undefined,
  stoodWithOwnOrder = false,
): string | null {
  if (!optionalRules?.includes(TACOPS_SPRINT)) {
    return 'Sprinting is an optional rule that is off in this battle';
  }
  if (capability.movementHeatProfile !== 'mek') {
    return "Only a 'Mech may sprint";
  }
  if (stoodWithOwnOrder) {
    return 'This unit used Stand Up this turn: choose Sprint while still prone, which stands and sprints in one order';
  }
  return capability.runMP > capability.walkMP &&
    getSprintMPForCapability(capability) > capability.runMP
    ? null
    : 'This unit cannot sprint: it can move no faster than a run';
}

/**
 * The unit as it rolls to stand at the start of a declared move. A sprint's
 * stand-up roll already takes the sprinting +2 (MovePathHandler.java:1108,
 * 3037).
 */
export function standingMover(
  unit: IUnitGameState,
  movementType: MovementType | undefined,
): IUnitGameState {
  return movementType === MovementType.Sprint
    ? { ...unit, sprintedThisTurn: true }
    : unit;
}

/**
 * The three piloting rolls of a sprint with MASC or a Supercharger armed
 * (MovePathHandler.java:1295-1328, Entity.java:9154-9195): more than twice the
 * walk MP, more than two and a half times it, and any sprint that used a
 * booster. The second is rolled even by a unit that cannot fall. The first two
 * take the ground of the hex the sprint ends in; the third does not.
 */
export function planSprintBoosterPSRs(options: {
  readonly unitId: string;
  readonly unit: IUnitGameState;
  readonly movementType: MovementType;
  readonly mpUsed: number;
  readonly capability: IMovementCapability | undefined;
  readonly heatPenalty: number;
  readonly stepIndex: number;
  readonly grid: IHexGrid;
  readonly destination: IHexCoordinate;
}): readonly IPendingPSR[] {
  const { capability, heatPenalty, mpUsed, unit, unitId } = options;
  if (options.movementType !== MovementType.Sprint || !capability) return [];
  const armed =
    (unit.activeMASC === true && hasWorkingMASC(unit)) ||
    (unit.activeSupercharger === true && hasWorkingSupercharger(unit));
  if (!armed) return [];

  const walkMP = getMaxMP(capability, MovementType.Walk, heatPenalty);
  const falls = canFall(unit, {
    movementMode: capability.movementMode,
    unitHeightProfile: capability.unitHeightProfile,
    inMovementPhase: true,
  });
  const ground = terrainPilotingModifier(
    terrainFeaturesFromTag(terrainAt(options.grid, options.destination)),
    unit.abilities,
  );
  const roll = (
    due: boolean,
    reason: string,
    additionalModifier = ground,
  ): readonly IPendingPSR[] =>
    due
      ? [
          {
            ...createSprintingWithBoosterPSR(unitId, reason, options.stepIndex),
            additionalModifier,
          },
        ]
      : [];
  return [
    ...roll(
      falls && mpUsed > walkMP * 2,
      'Sprinting with MASC or Supercharger',
    ),
    ...roll(
      mpUsed > Math.ceil(walkMP * 2.5),
      'Sprinting with MASC and Supercharger',
    ),
    ...roll(
      falls && mpUsed > boosterMPFigures(capability, heatPenalty).runNoBoost,
      'Booster used in a sprint',
      // MovePathHandler.java:1325-1327 adds no terrain.
      0,
    ),
  ];
}
