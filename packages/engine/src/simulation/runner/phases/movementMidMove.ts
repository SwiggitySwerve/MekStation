/**
 * The simulator's half of the checks rolled on the way: the same walk as a
 * player's and a computer's move (`walkMovementChecks`), written against the
 * runner's log and applied to its state.
 */
import type { CriticalSlotManifest } from '@/utils/gameplay/criticalHitResolution';
import type { D6Roller } from '@/utils/gameplay/diceTypes';

import {
  type IEnvironmentalConditions,
  type IGameEvent,
  type IGameState,
  type IGameUnit,
  type IHexGrid,
  type IMovementCapability,
  type IMovementDeclaredPayload,
  type IMovementInterruptedPayload,
  type IMovementStep,
  type Facing,
} from '@/types/gameplay';
import { gravityRoll } from '@/utils/gameplay/extremeGravityEvents';
import { walkMovementChecks } from '@/utils/gameplay/gameSessionMidMoveChecks';
import { planExtremeGravityCheck } from '@/utils/gameplay/movement/extremeGravity';
import {
  planMovementTerrainEffectSteps,
  type MovementTerrainEffect,
} from '@/utils/gameplay/movement/terrainPsrTriggers';
import {
  vehicleControlGear,
  withVehicleControlChecks,
} from '@/utils/gameplay/movement/vehicleControlChecks';
import { entryAt } from '@/utils/indexed';

import {
  DEFAULT_GUNNERY,
  DEFAULT_PILOTING,
} from '../SimulationRunnerConstants';
import { applyRunnerCombatLog } from './runnerUnitFall';

interface IRunnerMidMoveOptions {
  readonly currentState: IGameState;
  readonly events: IGameEvent[];
  readonly gameId: string;
  readonly grid: IHexGrid;
  /** The move as recorded in `MovementDeclared`. */
  readonly declared: IMovementDeclaredPayload;
  readonly fromFacing: Facing;
  readonly steps: readonly IMovementStep[];
  readonly capability: IMovementCapability;
  readonly convertingNow?: boolean;
  /** The move began by standing up, so its first turns never skid. */
  readonly startsAfterStanding?: boolean;
  readonly environmentalConditions?: IEnvironmentalConditions;
  readonly optionalRules?: readonly string[];
  readonly d6Roller: D6Roller;
  readonly manifestsByUnit?: Map<string, CriticalSlotManifest>;
}

export interface IRunnerMidMoveResult {
  readonly state: IGameState;
  /** The terrain effects still to be queued. */
  readonly queued: readonly MovementTerrainEffect[];
  readonly ended?: IMovementInterruptedPayload;
}

/** The runner has no roster; its units carry their own skills. */
function rosterFrom(state: IGameState): readonly IGameUnit[] {
  return Object.values(state.units).map((unit) => ({
    id: unit.id,
    name: unit.id,
    side: unit.side,
    unitRef: unit.id,
    pilotRef: unit.id,
    gunnery: unit.gunnery ?? DEFAULT_GUNNERY,
    piloting: unit.piloting ?? DEFAULT_PILOTING,
    unitType: unit.unitType as IGameUnit['unitType'],
    tonnage: unit.tonnage,
  }));
}

/** Plan the move's terrain checks and roll the ones met on the way. */
export function walkRunnerMovementChecks(
  options: IRunnerMidMoveOptions,
): IRunnerMidMoveResult {
  const { declared, fromFacing, steps, grid, d6Roller } = options;
  const { unitId } = declared;
  const unit = entryAt(options.currentState.units, unitId);
  const terrain = planMovementTerrainEffectSteps({
    grid,
    unitId,
    unit,
    movementType: declared.movementType,
    movementMode: options.capability.movementMode,
    unitHeightProfile: options.capability.unitHeightProfile,
    convertingNow: options.convertingNow,
    optionalRules: options.optionalRules,
    startsAfterStanding: options.startsAfterStanding,
    events: options.events,
    steps,
  });
  const planned = withVehicleControlChecks(
    {
      grid,
      unitId,
      unit,
      movementType: declared.movementType,
      steps,
      ...vehicleControlGear(declared, options.capability),
    },
    terrain,
  );
  let queued: readonly MovementTerrainEffect[] = [];
  let ended: IMovementInterruptedPayload | undefined;
  const state = applyRunnerCombatLog(
    options.currentState,
    options,
    // The fall may damage or push any other unit.
    Object.keys(options.currentState.units),
    (log) => {
      const walked = walkMovementChecks(
        {
          ...log,
          createdAt: '',
          updatedAt: '',
          units: rosterFrom(log.currentState),
        },
        {
          declared,
          fromFacing,
          steps,
          grid,
          d6Roller,
          pricing: {
            unit,
            capability: options.capability,
            environmentalConditions: options.environmentalConditions,
            optionalRules: options.optionalRules,
          },
          gravity: gravityRoll(
            unitId,
            planExtremeGravityCheck({
              ...declared,
              unit,
              grid,
              capability: options.capability,
            }),
            d6Roller,
            grid,
          ),
        },
        planned,
      );
      queued = walked.queued.map(({ effect }) => effect);
      ended = walked.ended;
      return walked.session.events.slice(log.events.length);
    },
  );
  return { state, queued, ended };
}
