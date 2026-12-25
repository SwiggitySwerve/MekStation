/**
 * When a vehicle that turns owes a skid or a sideslip roll, and what it rolls
 * against (MegaMek 48fcb2f64 MovePathHandler.java:3621-3790,
 * Entity.java:9459-9534 and 14083-14122). Rolls nothing.
 */
import {
  type Facing,
  type IHexCoordinate,
  type IHexGrid,
  type IMovementCapability,
  type IMovementDeclaredPayload,
  type IMovementStep,
  type IPendingPSR,
  type IUnitGameState,
  type IVehicleCombatState,
  MovementType,
  PSRTrigger,
} from '@/types/gameplay';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { hexNeighbors } from '@/utils/gameplay/hexMath';
import {
  createControlledSideslipPSR,
  createFlankingAndTurningPSR,
  createSkiddingPSR,
} from '@/utils/gameplay/pilotingSkillRolls';

import type { UnitMovementType } from './types';

import { hasSPA } from '../spaModifiers';
import { vehicleDrivingModifier } from '../vehicleDrivingModifier';
import { oppositeFacing } from './backwardMove';
import { movementModeForPath } from './mode';
import { calculateMovementBeforeSkidModifier } from './skidPsr';
import {
  hasTerrainFeature,
  terrainAt,
  terrainFeaturesFromTag,
  terrainPilotingModifier,
} from './terrainFeatureQueries';
import { type IPlannedMovementTerrainEffect } from './terrainPsrTriggers';
import { isPavementSurfaceFeature } from './terrainRules';

/** One roll a vehicle's move owes, with what a failure needs to know. */
export interface IVehicleControlCheck {
  readonly kind: 'skid' | 'sideslip';
  /** A deliberate lateral step: a failure slips one more hex its way. */
  readonly controlled: boolean;
  /** The step the roll is shown and ordered on. */
  readonly step: IMovementStep;
  /** Where the unit is when it rolls. */
  readonly at: IHexCoordinate;
  /** The hex the move would enter next. */
  readonly next: IHexCoordinate;
  /** The direction a failure slides the unit. */
  readonly direction: Facing;
  /** Hexes entered before this roll. */
  readonly hexesBefore: number;
  /** A flotation hull or full amphibious gear keeps water from wrecking it. */
  readonly amphibious?: boolean;
  readonly psr: IPendingPSR;
}

export interface IVehicleControlInput {
  readonly grid: IHexGrid;
  readonly unitId: string;
  readonly unit: IUnitGameState;
  readonly movementType: MovementType;
  readonly steps: readonly IMovementStep[];
  /** The move backs away with the Power Reverse quirk. */
  readonly powerReverse?: boolean;
  readonly amphibious?: boolean;
}

/** The two gear facts a vehicle's rolls read, from the move and its MP. */
export function vehicleControlGear(
  {
    backward,
    movementType,
  }: Pick<IMovementDeclaredPayload, 'backward' | 'movementType'>,
  capability: IMovementCapability | undefined,
): Pick<IVehicleControlInput, 'powerReverse' | 'amphibious'> {
  const water = capability?.waterCapability;
  return {
    powerReverse:
      backward === true &&
      movementType === MovementType.Run &&
      capability?.powerReverse === true,
    amphibious:
      water?.fullyAmphibious === true || water?.flotationHull === true,
  };
}

const DRIVEN_MODES: Partial<Record<GroundMotionType, UnitMovementType>> = {
  [GroundMotionType.TRACKED]: 'tracked',
  [GroundMotionType.WHEELED]: 'wheeled',
  [GroundMotionType.HOVER]: 'hover',
  [GroundMotionType.VTOL]: 'vtol',
  [GroundMotionType.WIGE]: 'wige',
};

/** A planned check; `control` marks a vehicle's skid or sideslip roll. */
export type IPlannedMovementCheck = IPlannedMovementTerrainEffect & {
  readonly control?: IVehicleControlCheck;
};

/** The vehicle rolls put among a move's other planned checks, in step order. */
export function withVehicleControlChecks(
  input: IVehicleControlInput,
  planned: readonly IPlannedMovementTerrainEffect[],
): readonly IPlannedMovementCheck[] {
  const controls = planVehicleControlChecks(input).map((control) => ({
    effect: { kind: 'psr' as const, psr: control.psr },
    step: control.step,
    control,
  }));
  const vehicle = drivenVehicle(input.unit);
  // Backing over a level is a driving roll like the others.
  const driven = planned.map((entry): IPlannedMovementTerrainEffect => {
    const { effect, step } = entry;
    if (
      !vehicle ||
      !step.from ||
      effect.kind !== 'psr' ||
      effect.psr.reasonCode !== PSRTrigger.BackwardLevelChange
    ) {
      return entry;
    }
    const psr = vehiclePsr({ input, vehicle }, step.from, effect.psr);
    return { step, effect: { kind: 'psr', psr } };
  });
  return [...controls, ...driven].sort((a, b) => a.step.index - b.step.index);
}

/** The vehicle state of a unit that drives or flies; undefined for others. */
export function drivenVehicle(
  unit: IUnitGameState,
):
  | { readonly state: IVehicleCombatState; readonly mode: UnitMovementType }
  | undefined {
  if (unit.combatState?.kind !== 'vehicle') return undefined;
  const { state } = unit.combatState;
  const mode = DRIVEN_MODES[state.motionType];
  return mode ? { state, mode } : undefined;
}

type Entering = Extract<IMovementStep, { kind: 'forward' | 'lateral' }>;
type Turn = Extract<IMovementStep, { kind: 'turn' }>;

/**
 * The rolls in step order. A turn is checked when the unit then leaves the hex
 * with a changed facing, so turning on the spot or turning back rolls nothing.
 */
export function planVehicleControlChecks(
  input: IVehicleControlInput,
): readonly IVehicleControlCheck[] {
  const vehicle = drivenVehicle(input.unit);
  if (!vehicle) return [];
  const checks: IVehicleControlCheck[] = [];
  let hexesBefore = 0;
  let turns: Turn[] = [];
  for (const step of input.steps) {
    if (step.kind === 'turn') turns.push(step);
    if (step.kind !== 'forward' && step.kind !== 'lateral') continue;
    const first = turns[0];
    const last = turns[turns.length - 1];
    const context = { input, vehicle, step, hexesBefore };
    if (first && last && first.fromFacing !== last.toFacing) {
      checks.push(...turnChecks(context, first, last));
    } else if (step.kind === 'lateral') {
      checks.push(...controlledSlipCheck(context));
    }
    turns = [];
    hexesBefore++;
  }
  return checks;
}

interface IStepContext {
  readonly input: IVehicleControlInput;
  readonly vehicle: NonNullable<ReturnType<typeof drivenVehicle>>;
  readonly step: Entering;
  readonly hexesBefore: number;
}

/** A vehicle off the ground: any VTOL or WiGE above its hex. */
function isFlying({ state, mode }: IStepContext['vehicle']): boolean {
  return (mode === 'vtol' || mode === 'wige') && (state.altitude ?? 0) > 0;
}

function isPavement(grid: IHexGrid, hex: IHexCoordinate): boolean {
  return terrainFeaturesFromTag(terrainAt(grid, hex)).some(
    (feature) => feature.level > 0 && isPavementSurfaceFeature(feature),
  );
}

/**
 * The skid roll on ice or pavement, or the sideslip roll of a hovercraft,
 * VTOL or flying WiGE, for a turn made in one hex.
 */
function turnChecks(
  context: IStepContext,
  first: Turn,
  last: Turn,
): readonly IVehicleControlCheck[] {
  const { input, vehicle, step, hexesBefore } = context;
  const { grid, unitId, movementType } = input;
  const running = movementModeForPath(movementType) === 'run';
  const at = last.at;
  const shared = {
    amphibious: input.amphibious,
    controlled: false,
    step: last,
    at,
    next: step.to,
    hexesBefore,
  };
  const heading =
    step.direction === 'backward' || step.direction.endsWith('backwards')
      ? oppositeFacing(first.fromFacing)
      : first.fromFacing;
  const checks: IVehicleControlCheck[] = [];

  const onIce = hasTerrainFeature(
    terrainFeaturesFromTag(terrainAt(grid, at)),
    TerrainType.Ice,
  );
  const paved = isPavement(grid, at);
  // Hovercraft and WiGEs do not feel ice or pavement (Entity.java:9495).
  const drives = vehicle.mode === 'tracked' || vehicle.mode === 'wheeled';
  const skids = drives && (onIce || (running && paved));
  if (skids) {
    const terrain =
      paved && isPavement(grid, step.to) ? 0 : ownTerrainModifier(grid, at);
    checks.push({
      ...shared,
      kind: 'skid',
      direction: heading,
      psr: vehiclePsr(context, at, {
        ...createSkiddingPSR(
          unitId,
          last.index,
          calculateMovementBeforeSkidModifier(hexesBefore) + terrain,
        ),
        reason: onIce ? 'Turning on ice' : 'Reckless driving on pavement',
      }),
    });
  }

  const slips = vehicle.mode === 'hover' || isFlying(vehicle);
  if (slips && running && hexesBefore > 0) {
    checks.push({
      ...shared,
      kind: 'sideslip',
      // A sideslip goes the old facing even when backing (MovePathHandler.java:3757).
      direction: first.fromFacing,
      psr: vehiclePsr(
        context,
        at,
        createFlankingAndTurningPSR(unitId, last.index),
      ),
    });
  }
  return checks;
}

/** A lateral step of a hovercraft or flyer (Entity.java:14110-14118). */
function controlledSlipCheck(
  context: IStepContext,
): readonly IVehicleControlCheck[] {
  const { input, vehicle, step, hexesBefore } = context;
  if (vehicle.mode !== 'hover' && !isFlying(vehicle)) return [];
  if (
    hasSPA(input.unit.abilities ?? [], 'maneuvering_ace') &&
    movementModeForPath(input.movementType) === 'walk'
  ) {
    return [];
  }
  const direction = hexNeighbors(step.from).findIndex(
    ({ q, r }) => q === step.to.q && r === step.to.r,
  );
  if (direction < 0) return [];
  return [
    {
      kind: 'sideslip',
      controlled: true,
      amphibious: input.amphibious,
      step,
      at: step.from,
      next: step.to,
      direction: direction as Facing,
      hexesBefore,
      psr: vehiclePsr(
        context,
        step.from,
        createControlledSideslipPSR(input.unitId, step.index),
      ),
    },
  ];
}

/** The ground's own modifier; a vehicle takes 2 for swamp (Terrain.java:342-348). */
function ownTerrainModifier(grid: IHexGrid, at: IHexCoordinate): number {
  const features = terrainFeaturesFromTag(terrainAt(grid, at));
  return (
    terrainPilotingModifier(features) +
    (hasTerrainFeature(features, TerrainType.Swamp) ? 1 : 0)
  );
}

/**
 * Add what a vehicle's driving roll takes to the roll's own modifier: hits and
 * VDNI (`vehicleDrivingModifier`), thin snow under wheels and Power Reverse
 * (Entity.java:8966). The roll adds quirks, other abilities and weather.
 */
function vehiclePsr(
  { input, vehicle }: Pick<IStepContext, 'input' | 'vehicle'>,
  at: IHexCoordinate,
  psr: IPendingPSR,
): IPendingPSR {
  const crewAndMotive = vehicleDrivingModifier({
    unit: input.unit,
    vehicle: vehicle.state,
  });
  const thinSnow =
    vehicle.mode === 'wheeled' &&
    terrainFeaturesFromTag(terrainAt(input.grid, at)).some(
      ({ type, level }) => type === TerrainType.Snow && level === 1,
    );
  return {
    ...psr,
    additionalModifier:
      psr.additionalModifier +
      crewAndMotive +
      (thinSnow ? 1 : 0) +
      (input.powerReverse === true ? 1 : 0),
  };
}
