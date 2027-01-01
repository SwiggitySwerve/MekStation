import type { IMovementEvent } from '@/simulation/ai/AIPlayerEvents';
import type { IAIUnitState, IWeapon } from '@/simulation/ai/types';
import type {
  GameSide,
  IGameSession,
  IUnitGameState,
} from '@/types/gameplay/GameSessionInterfaces';
import type { ICombatLog } from '@/types/gameplay/GameSessionStateTypes';
import type {
  Facing,
  IHexCoordinate,
  IHexGrid,
  IMovementCapability,
} from '@/types/gameplay/HexGridInterfaces';

import { missionGoalFor } from '@/simulation/ai/AIMissionGoal';
import { openingOf } from '@/simulation/ai/AIUnitProjection';
import { boardAsPlanned } from '@/simulation/ai/AIWays';
import { requestAIMovement, type IAIPlayer } from '@/simulation/ai/IAIPlayer';
import { MovementType } from '@/types/gameplay/HexGridInterfaces';
import { boardOfBattle } from '@/utils/gameplay/boardShape';
import { pendingAltitudeControlMovementCost } from '@/utils/gameplay/movement/altitudeControlAccounting';
import {
  backwardCapability,
  backwardMover,
  oppositeFacing,
} from '@/utils/gameplay/movement/backwardMove';
import {
  buildCommittedMovementContext,
  committedMovementDeclaredReserveOptions,
  committedMovementPlanReservedCost,
  type ICommittedMovementContext,
  type IMovementDeclaredReserveOptions,
} from '@/utils/gameplay/movement/commitValidationContext';
import { pendingConversionMovementCost } from '@/utils/gameplay/movement/conversionAccounting';
import { movementCostContextForCapability } from '@/utils/gameplay/movement/costContext';
import { pilotMovementFacts } from '@/utils/gameplay/movement/costContext';
import {
  buildMovementEventPath,
  maxMovementCostForCapability,
} from '@/utils/gameplay/movement/eventPath';
import { groundTurnRulesForUnit } from '@/utils/gameplay/movement/groundTurnRules';
import { lateralShiftUnitContextForUnit } from '@/utils/gameplay/movement/lateralShift';
import { gridWithUnitOccupants } from '@/utils/gameplay/movement/occupancy';
import {
  hasPendingStandaloneStandUp,
  jumpPostureBlockedReason,
} from '@/utils/gameplay/movement/standaloneStandUp';
import {
  planMovement,
  type IPlannedMovement,
} from '@/utils/gameplay/movement/validation';
import { viewerKnownSessionUnits } from '@/utils/gameplay/viewerVisibility';

import { sparedBy } from './aiHonor';
import { followBattle, hexToSearch } from './aiSearch';
import { toAIUnitState } from './GameEngine.helpers';
import { canUnitBeTargeted } from './GameEngine.phaseGuards';

export interface IAIMovementTurn {
  readonly session: IGameSession;
  readonly grid: IHexGrid;
  readonly unitId: string;
  readonly unit: IUnitGameState;
  readonly capability: IMovementCapability;
  readonly botPlayer: IAIPlayer;
  readonly weaponsByUnit: ReadonlyMap<string, readonly IWeapon[]>;
  readonly gunneryByUnit: ReadonlyMap<string, number>;
  readonly movementByUnit?: ReadonlyMap<string, IMovementCapability>;
}

const NO_WEAPONS: readonly IWeapon[] = [];

/**
 * The last view made of each enemy, and what it was made from. A battle asks
 * for the same one many times over; a unit state is never changed in place, so
 * a changed unit is a new object and gets a new view.
 */
const lastViews = new WeakMap<
  IUnitGameState,
  {
    readonly weapons: readonly IWeapon[];
    readonly gunnery: number;
    readonly roster: IGameSession['units'];
    readonly view: IAIUnitState;
  }
>();

/**
 * The enemies of `side` still on the field that it can see. Under fog of war
 * this is what a player on that side sees on the map, so the computer never
 * acts on a hidden unit.
 */
export function visibleOpponents(
  session: IGameSession,
  grid: IHexGrid,
  side: GameSide,
  weaponsByUnit: ReadonlyMap<string, readonly IWeapon[]>,
  gunneryByUnit: ReadonlyMap<string, number>,
  known = viewerKnownSessionUnits(session, grid, side),
): IAIUnitState[] {
  const sides = new Map(session.units.map((unit) => [unit.id, unit.side]));
  const opening = openingOf(session.units);
  return Object.values(known)
    .filter((unit) => {
      const unitSide = unit.side ?? sides.get(unit.id);
      return (
        canUnitBeTargeted(unit) && unitSide !== undefined && unitSide !== side
      );
    })
    .map((unit) => {
      const weapons = weaponsByUnit.get(unit.id) ?? NO_WEAPONS;
      const gunnery = unit.gunnery ?? gunneryByUnit.get(unit.id) ?? 4;
      const last = lastViews.get(unit);
      if (
        last?.weapons === weapons &&
        last.gunnery === gunnery &&
        last.roster === session.units
      ) {
        return last.view;
      }
      const view = toAIUnitState(unit, weapons, gunnery, {
        opening,
        mission: session.currentState.mission,
      });
      lastViews.set(unit, { weapons, gunnery, roster: session.units, view });
      return view;
    });
}

export function chooseAIMovement(
  input: IAIMovementTurn,
): IMovementEvent | null {
  const {
    session,
    unitId,
    unit,
    weaponsByUnit,
    gunneryByUnit,
    movementByUnit,
    botPlayer,
    capability,
  } = input;
  const side =
    unit.side ?? session.units.find((entry) => entry.id === unitId)?.side;
  if (side === undefined) return null;
  const known = viewerKnownSessionUnits(session, input.grid, side);
  const missionGoal = missionGoalFor(
    session.currentState,
    known,
    unit,
    boardOfBattle(session.config),
  );
  const spared = sparedBy(session, side);
  const enemies = visibleOpponents(
    session,
    input.grid,
    side,
    weaponsByUnit,
    gunneryByUnit,
    known,
  ).filter((enemy) => !spared.has(enemy.unitId));
  const search = followBattle(session, unit);
  const searchHex =
    search && enemies.length === 0
      ? hexToSearch(search, session, input.grid, side, unit, spared)
      : undefined;
  const aiUnit = {
    ...toAIUnitState(
      unit,
      weaponsByUnit.get(unitId) ?? [],
      unit.gunnery ?? gunneryByUnit.get(unitId) ?? 4,
      { hasJustStood: hasPendingStandaloneStandUp(session, unitId) },
    ),
    ...(missionGoal ? { missionGoal } : {}),
    ...(searchHex ? { searchHex } : {}),
  };
  // A hidden unit must not show itself by the hexes it blocks either. The
  // move is still checked against the real board before it is committed.
  const grid =
    session.config.fogOfWar === true
      ? gridWithUnitOccupants(
          input.grid,
          known,
          unit,
          movementByUnit,
          session.currentState,
        )
      : input.grid;
  return requestAIMovement(
    botPlayer,
    aiUnit,
    grid,
    capability,
    enemies,
    session.config,
  );
}

interface IAIMovementProposal {
  readonly session: ICombatLog;
  readonly grid: IHexGrid;
  readonly unitId: string;
  readonly unit: IUnitGameState;
  readonly moveEvent: IMovementEvent;
  readonly capability: IMovementCapability;
}

/** The proposal as it is planned (see `backwardMove.ts` and `AIWays.ts`). */
function plannedProposal(proposal: IAIMovementProposal): IAIMovementProposal {
  const { capability, moveEvent, unit } = proposal;
  const input = {
    ...proposal,
    grid: boardAsPlanned(proposal.grid, unit.position, moveEvent.payload),
  };
  if (!moveEvent.payload.backward) return input;
  const { backward: _, ...payload } = moveEvent.payload;
  return {
    ...input,
    unit: backwardMover(unit),
    capability: backwardCapability(
      capability,
      input.session.config.optionalRules,
    ),
    moveEvent: {
      ...moveEvent,
      payload: {
        ...payload,
        facing: oppositeFacing(payload.facing as Facing),
      },
    },
  };
}

function resolveAIProposalCommittedContext(
  input: IAIMovementProposal,
  hasJustStood: boolean,
): ICommittedMovementContext {
  return buildCommittedMovementContext({
    unit: input.unit,
    capability: input.capability,
    movementType: input.moveEvent.payload.movementType,
    hasJustStood,
    environmentalConditions: input.session.config.environmentalConditions,
  })!;
}

function proposalCostContext(
  { session, unit, moveEvent }: IAIMovementProposal,
  effectiveCapability: IMovementCapability,
) {
  return movementCostContextForCapability(
    moveEvent.payload.movementType,
    effectiveCapability,
    {
      ...pilotMovementFacts(unit),
      environmentalConditions: session.config.environmentalConditions,
      optionalRules: session.config.optionalRules,
      lateralShiftUnit: lateralShiftUnitContextForUnit(
        unit,
        effectiveCapability,
      ),
    },
  );
}

export function declaredAIMovementReserveOptions(
  unit: Pick<
    IUnitGameState,
    | 'pendingConversionStepCount'
    | 'pendingConversionMpCost'
    | 'pendingAltitudeControlStepCount'
    | 'pendingAltitudeControlMpCost'
  >,
): IMovementDeclaredReserveOptions {
  return committedMovementDeclaredReserveOptions({
    pendingConversion: pendingConversionMovementCost(unit),
    pendingAltitudeControl: pendingAltitudeControlMovementCost(unit),
  });
}

export function declaredAIMovementPath(
  proposal: IAIMovementProposal,
  validation: IPlannedMovement,
): readonly IHexCoordinate[] {
  if (validation.path) return validation.path;
  const input = plannedProposal(proposal);
  const { grid, unit, moveEvent } = input;
  const committedContext = resolveAIProposalCommittedContext(
    input,
    hasPendingStandaloneStandUp(input.session, input.unitId),
  );
  const effectiveCapability = committedContext.movementCapability;
  const reservedCost = committedMovementPlanReservedCost(
    { unit, movementType: moveEvent.payload.movementType },
    committedContext,
  );
  return buildMovementEventPath({
    grid,
    capability: effectiveCapability,
    from: unit.position,
    to: moveEvent.payload.to,
    movementType: moveEvent.payload.movementType,
    maxCost: Math.max(
      0,
      Math.min(
        validation.mpCost,
        maxMovementCostForCapability(
          effectiveCapability,
          moveEvent.payload.movementType,
        ),
      ) - reservedCost,
    ),
    movementContext: proposalCostContext(input, effectiveCapability),
  });
}

/**
 * Plan and validate an AI movement step through `planMovement` with shared
 * commit-context unit-family turning rules, posture + pending conversion /
 * altitude-control MP reservation, and `startsAfterStanding` free initial turns
 * (`buildCommittedMovementContext`, `committedMovementPlanReservedCost`:
 * MegaMek `48fcb2f64` `GetUpStep.java:61-64`, `TurnStep.java:76-96`,
 * `ConvertModeStep.java:61-67`, `UpStep.java:61-84`, `MoveStep.java:575,899,2278-2279`,
 * `QuadVee.java:412-429`, `Mek.java:1397-1404`).
 */
export function planAuthoritativeAIMovement(
  proposal: IAIMovementProposal,
): IPlannedMovement {
  const input = plannedProposal(proposal);
  const { session, grid, unitId, unit, moveEvent } = input;
  const hasJustStood = hasPendingStandaloneStandUp(session, unitId);
  const committedContext = resolveAIProposalCommittedContext(
    input,
    hasJustStood,
  );
  const effectiveCapability = committedContext.movementCapability;
  if (moveEvent.payload.movementType === MovementType.Jump) {
    const error = jumpPostureBlockedReason(unit, hasJustStood);
    if (error) return { valid: false, error, mpCost: 0, heatGenerated: 0 };
  }

  const turnRules = groundTurnRulesForUnit(unit, effectiveCapability);
  const { startsAfterStanding } = committedContext;
  const reservedCost = committedMovementPlanReservedCost(
    { unit, movementType: moveEvent.payload.movementType },
    committedContext,
  );

  return planMovement({
    grid,
    position: {
      unitId,
      coord: unit.position,
      facing: unit.facing,
      prone: unit.prone ?? false,
      isStuck: unit.isStuck ?? false,
      ...(unit.canUnstickByJumping === true
        ? { canUnstickByJumping: true }
        : {}),
    },
    destination: moveEvent.payload.to,
    newFacing: moveEvent.payload.facing as Facing,
    movementType: moveEvent.payload.movementType,
    capability: effectiveCapability,
    currentHeat: unit.heat,
    environmentalConditions: session.config.environmentalConditions,
    movementContext: proposalCostContext(input, effectiveCapability),
    turnRules,
    startsAfterStanding,
    ...(reservedCost > 0 ? { reservedCost } : {}),
  });
}
