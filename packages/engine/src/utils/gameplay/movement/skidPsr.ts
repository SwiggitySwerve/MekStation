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
 * Only a turn that the unit then leaves the hex with skids (`isMoveAndTurn`,
 * Entity.java:9512,9524-9527); a turn that ends the move rolls nothing. The
 * check is shown and ordered on the turn step itself.
 *
 * Turns made before the first hex entered after standing up never skid
 * (`Entity.java:9479`; `GetUpStep.java:63` sets `hasJustStood`,
 * `MoveStep.java:1002` copies it through turns, `MoveStep.java:575` clears it
 * on the next hex entered).
 *
 * Producers 1-3 check every such turn step. Producer 4 (`sequencedTurnSkids`)
 * follows MegaMek more closely:
 * - The consecutive turn steps made in one hex take one check, on the last of
 *   them. `MovePathHandler.java:5164-5167` updates `prevFacing` only when the
 *   unit changes hex, so `checkSkid` sees one facing change per hex left.
 *   Turns that movement separates keep a check each.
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
    !leavesHexAfter(context.steps, context.step) ||
    movementModeForPath(context.movementType) !== 'run' ||
    !isSkidTerrain(
      terrainFeaturesFromTag(terrainAt(context.grid, context.step.at)),
      sequenced,
    ) ||
    (context.startsAfterStanding === true &&
      countHexesMovedBeforeStep(context.steps, context.step.index) === 0) ||
    (sequenced && continuesTurnInSameHex(context.steps, context.step))
  ) {
    return [];
  }
  const features = terrainFeaturesFromTag(
    terrainAt(context.grid, context.step.at),
  );
  const next = context.steps.find(
    (step) => step.index > context.step.index && isHexEnteringStep(step),
  );
  // From one paved hex to the next the ground does not count (checkSkid,
  // Entity.java:9486-9492).
  const paved =
    isPaved(features) &&
    isPaved(terrainFeaturesFromTag(terrainAt(context.grid, next?.to)));
  return [
    {
      ...createSkiddingPSR(
        context.unitId,
        context.step.index,
        calculateMovementBeforeSkidModifier(
          countHexesMovedBeforeStep(context.steps, context.step.index),
        ),
      ),
      ...(paved ? { noGround: true } : {}),
    },
  ];
}

export function isPaved(features: readonly ITerrainFeature[]): boolean {
  return features.some(
    (feature) => feature.level > 0 && isPavementSurfaceFeature(feature),
  );
}

function isHexEnteringStep(step: TerrainBearingMovementStep): boolean {
  return (
    step.kind === 'forward' || step.kind === 'lateral' || step.kind === 'jump'
  );
}

/** A later step takes the unit out of the hex the step is made in. */
function leavesHexAfter(
  steps: readonly TerrainBearingMovementStep[],
  step: TerrainBearingMovementStep,
): boolean {
  return steps.some(
    (candidate) => candidate.index > step.index && isHexEnteringStep(candidate),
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
    (sequenced && isPaved(terrainFeatures))
  );
}
