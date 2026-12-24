import type { IHexGrid, IPendingPSR, MovementType } from '@/types/gameplay';

import {
  TerrainType,
  type ITerrainFeature,
} from '@/types/gameplay/TerrainTypes';
import { createSkiddingPSR } from '@/utils/gameplay/pilotingSkillRolls';

import type { TerrainBearingMovementStep } from './terrainPsrTriggers';

import { movementModeForPath } from './mode';
import {
  hasTerrainFeature,
  terrainAt,
  terrainFeaturesFromTag,
  terrainPilotingModifier,
} from './terrainFeatureQueries';
import { isPavementSurfaceFeature } from './terrainRules';

/** The facts the running-and-turning skid reads for one movement step. */
interface ISkidStepContext {
  readonly grid: IHexGrid;
  readonly movementType: MovementType;
  readonly step: TerrainBearingMovementStep;
  readonly steps: readonly TerrainBearingMovementStep[];
  readonly unitId: string;
  readonly canSkid: boolean;
  /** Producer 4 skid rules (see `IMovementTerrainPlanOptions`). */
  readonly sequencedTurnSkids?: boolean;
  /** The move began by standing up (see `IMovementTerrainPlanOptions`). */
  readonly startsAfterStanding?: boolean;
}

const movementBeforeSkidModifiers: readonly (readonly [number, number])[] = [
  [24, 6],
  [17, 5],
  [10, 4],
  [7, 2],
  [4, 1],
  [2, 0],
];

/**
 * MegaMek 48fcb2f64 `Entity.checkSkid` (Entity.java:9459-9534) and
 * `MovePathHandler.java:3621-3665` do not gate skidding on `canFall()`: a
 * standing QuadVee running and turning on pavement/ice in tracked/wheeled
 * vehicle mode still takes a skid check (without falling on failure per
 * `TWGameManager.java:9369`). Non-Mek vehicle terrain outcomes remain
 * unrepresented (`isBattleMechLikeUnitType`).
 *
 * MekStation checks the turn step in the hex it is made in, so a turn that
 * ends the move also rolls. MegaMek rolls on the next step that leaves that
 * hex (`isMoveAndTurn`, Entity.java:9512,9524-9527), so a final-facing turn never skids
 * there. This is the existing MekStation turn-step model.
 *
 * Producers 1-3 check every turn step. Producer 4 (`sequencedTurnSkids`)
 * follows MegaMek more closely:
 * - The consecutive turn steps made in one hex take one check, on the last of
 *   them. `MovePathHandler.java:5164-5167` updates `prevFacing` only when the
 *   unit changes hex, so `checkSkid` sees one facing change per hex left.
 *   Turns that movement separates keep a check each.
 * - Turns made before the first hex entered after standing up never skid
 *   (`Entity.java:9478-9480`; `GetUpStep.java:63` sets `hasJustStood`,
 *   `MoveStep.java:1002` copies it through turns, `MoveStep.java:575` clears
 *   it on the next hex entered).
 * - Pavement, a bridge and a paved road all count as pavement
 *   (`Hex.java:528-545`, `MoveStep.java:1122-1127`).
 */
export function planSkiddingPSRs(
  context: ISkidStepContext,
): readonly IPendingPSR[] {
  const sequenced = context.sequencedTurnSkids === true;
  if (
    !context.canSkid ||
    context.step.kind !== 'turn' ||
    movementModeForPath(context.movementType) !== 'run' ||
    !isSkidTerrain(
      terrainFeaturesFromTag(terrainAt(context.grid, context.step.at)),
      sequenced,
    ) ||
    (sequenced &&
      (continuesTurnInSameHex(context.steps, context.step) ||
        (context.startsAfterStanding === true &&
          countHexesMovedBeforeStep(context.steps, context.step.index) === 0)))
  ) {
    return [];
  }
  const features = terrainFeaturesFromTag(
    terrainAt(context.grid, context.step.at),
  );
  // Ice that is not also a paved surface adds its own +4 (checkSkid,
  // Entity.java:9486-9489).
  const ice =
    hasTerrainFeature(features, TerrainType.Ice) &&
    !features.some(
      (feature) => feature.level > 0 && isPavementSurfaceFeature(feature),
    );
  return [
    createSkiddingPSR(
      context.unitId,
      context.step.index,
      calculateMovementBeforeSkidModifier(
        countHexesMovedBeforeStep(context.steps, context.step.index),
      ) + (ice ? terrainPilotingModifier(features) : 0),
    ),
  ];
}

function isHexEnteringStep(step: TerrainBearingMovementStep): boolean {
  return (
    step.kind === 'forward' || step.kind === 'lateral' || step.kind === 'jump'
  );
}

/**
 * The next step is another turn. A turn changes no hex, so it is in the same
 * hex and carries the check.
 */
function continuesTurnInSameHex(
  steps: readonly TerrainBearingMovementStep[],
  step: TerrainBearingMovementStep,
): boolean {
  return steps.some(
    (candidate) =>
      candidate.index === step.index + 1 && candidate.kind === 'turn',
  );
}

function countHexesMovedBeforeStep(
  steps: readonly TerrainBearingMovementStep[],
  stepIndex: number,
): number {
  return steps.filter(
    (candidate) => candidate.index < stepIndex && isHexEnteringStep(candidate),
  ).length;
}

export function calculateMovementBeforeSkidModifier(distance: number): number {
  return movementBeforeSkidModifiers.find(([min]) => distance > min)?.[1] ?? -1;
}

function isSkidTerrain(
  terrainFeatures: readonly ITerrainFeature[],
  sequenced: boolean,
): boolean {
  return (
    hasTerrainFeature(terrainFeatures, TerrainType.Pavement) ||
    hasTerrainFeature(terrainFeatures, TerrainType.Ice) ||
    (sequenced &&
      terrainFeatures.some(
        (feature) => feature.level > 0 && isPavementSurfaceFeature(feature),
      ))
  );
}
