/**
 * Pure movement-planning projections for the hosted (v4 alternating) board.
 * Everything here is a client preview of the active local mover: it reads
 * the mirror session, the viewer's map tokens and movement capabilities the
 * caller supplied, and never writes state or sends anything. The server
 * still validates and resolves every declaration.
 */

import type {
  Facing,
  GameSide,
  IGameSession,
  IHexCoordinate,
  IHexGrid,
  IMovementCapability,
  IMovementRangeHex,
  IUnitGameState,
  IUnitToken,
} from '@/types/gameplay';

import { unitHeightFromUnitData } from '@/engine/adapters/CompendiumAdapter.movementHeight';
import {
  buildMovementBands,
  type IMovementBandCell,
} from '@/lib/battle-session/planning/movementBands';
import {
  mergeJumpMovementRangeHexes,
  mergeRunMovementRangeHexes,
} from '@/lib/battle-session/planning/movementPlan';
import { activeLocalOrderId } from '@/lib/multiplayer/turnOwnership';
import { GamePhase, MovementType } from '@/types/gameplay';
import { hexEquals } from '@/utils/gameplay/hexMath';
import {
  forecastAcceptedMove,
  type IAcceptedMoveForecast,
} from '@/utils/gameplay/movement/acceptedMoveForecast';
import {
  backwardCapability,
  backwardMover,
  oppositeFacing,
} from '@/utils/gameplay/movement/backwardMove';
import { validateCommittedMovement } from '@/utils/gameplay/movement/commitValidation';
import {
  buildCommittedMovementContext,
  committedMovementPlanReservedCost,
} from '@/utils/gameplay/movement/commitValidationContext';
import { gridWithUnitOccupants } from '@/utils/gameplay/movement/occupancy';
import { ownHexOrderStaysDown } from '@/utils/gameplay/movement/proneTurn';
import { deriveReachableHexes } from '@/utils/gameplay/movement/reachableEnvelope';
import { resolveRuntimeMovementCapability } from '@/utils/gameplay/movement/runtimeCapability';
import { hasPendingStandaloneStandUp } from '@/utils/gameplay/movement/standaloneStandUp';
import { createRecoveredGridFromSession } from '@/utils/gameplay/sessionTerrain';
import { viewerKnownUnits } from '@/utils/gameplay/viewerTokenVisibility';

/** Supplied per unit by the caller; the hosted wire does not carry it. */
export type NetworkedMovementCapabilities = ReadonlyMap<
  string,
  IMovementCapability
>;

/** What the planner needs about the active local mover. */
export interface INetworkedMoverContext {
  readonly unitId: string;
  readonly unit: IUnitGameState;
  readonly capability: IMovementCapability;
  /** Recorded terrain with only viewer-known units as occupants. */
  readonly grid: IHexGrid;
  readonly hasJustStood: boolean;
}

/**
 * The active mover when it is the viewer's own unit in a live v4 Movement
 * phase. Legacy simultaneous matches, other phases, enemy activations and
 * spectators (`viewer` null) get nothing.
 */
export function activeLocalMoverId(
  session: IGameSession,
  viewer: GameSide | null,
): string | null {
  return session.currentState.phase === GamePhase.Movement
    ? activeLocalOrderId(session, viewer)
    : null;
}

/**
 * The mover's planning context, or null when the movement capability for it
 * was not supplied: the planner never invents MP. Occupants are the units the
 * viewer's tokens show (`viewerKnownUnits`), so a fogged contact cannot shape
 * the preview; the mover itself is always included.
 */
export function networkedMoverContext(
  session: IGameSession,
  tokens: readonly IUnitToken[],
  viewer: GameSide | null,
  capabilities: NetworkedMovementCapabilities | undefined,
): INetworkedMoverContext | null {
  const unitId = activeLocalMoverId(session, viewer);
  if (!unitId || !capabilities) return null;
  const unit = session.currentState.units[unitId];
  const raw = capabilities.get(unitId);
  if (!unit || !raw) return null;
  const known = {
    ...viewerKnownUnits(session.currentState.units, tokens),
    [unitId]: unit,
  };
  // The host adapts every vehicle. A viewer only has their own capabilities.
  // Reuse the same height projection with public facts after filtering fog.
  for (const occupant of Object.values(known)) {
    if (
      occupant.combatState?.kind !== 'vehicle' ||
      occupant.unitHeight !== undefined ||
      capabilities.has(occupant.id)
    )
      continue;
    const unitHeight = unitHeightFromUnitData({
      unitType: occupant.unitType,
      motionType: occupant.combatState.state.motionType,
      tonnage: occupant.tonnage,
    });
    if (unitHeight !== undefined)
      known[occupant.id] = { ...occupant, unitHeight };
  }
  return {
    unitId,
    unit,
    capability: resolveRuntimeMovementCapability(unit, raw) ?? raw,
    grid: gridWithUnitOccupants(
      createRecoveredGridFromSession(session),
      known,
      unit,
      capabilities,
      session.currentState,
    ),
    hasJustStood: hasPendingStandaloneStandUp(session, unitId),
  };
}

/** The mover as a walk backwards is planned (see `backwardMove.ts`). */
export function backwardMoverContext(
  context: INetworkedMoverContext,
  optionalRules?: readonly string[],
): INetworkedMoverContext {
  return {
    ...context,
    unit: backwardMover(context.unit),
    capability: backwardCapability(context.capability, optionalRules),
  };
}

function legalRange(
  session: IGameSession,
  context: INetworkedMoverContext,
  type: MovementType,
): readonly IMovementRangeHex[] {
  return deriveReachableHexes(
    context.unit,
    type,
    context.grid,
    context.capability,
    'normal',
    {
      environmentalConditions: session.config.environmentalConditions,
      optionalRules: session.config.optionalRules,
      hasJustStood: context.hasJustStood,
    },
  ).filter((hex) => hex.reachable);
}

/**
 * Legal walk and run destinations from the shared reachability projection,
 * merged per hex as the single-player run overlay merges them, so a hex the
 * unit can walk to keeps its walk option.
 */
export function networkedGroundRange(
  session: IGameSession,
  context: INetworkedMoverContext,
  preferred: MovementType.Walk | MovementType.Run = MovementType.Run,
): readonly IMovementRangeHex[] {
  return mergeRunMovementRangeHexes(
    legalRange(session, context, MovementType.Run),
    legalRange(session, context, MovementType.Walk),
    preferred,
  );
}

/**
 * Legal jump destinations from the same projection, merged with the ground
 * options as the single-player jump overlay merges them. Empty for a unit
 * without jump MP, which the projection already prices at zero.
 */
export function networkedJumpRange(
  session: IGameSession,
  context: INetworkedMoverContext,
): readonly IMovementRangeHex[] {
  return mergeJumpMovementRangeHexes(
    legalRange(session, context, MovementType.Jump),
    legalRange(session, context, MovementType.Run),
    legalRange(session, context, MovementType.Walk),
  );
}

/**
 * Legal sprint destinations from the same projection, merged with the walk
 * and run options of each hex.
 */
export function networkedSprintRange(
  session: IGameSession,
  context: INetworkedMoverContext,
): readonly IMovementRangeHex[] {
  return mergeJumpMovementRangeHexes(
    legalRange(session, context, MovementType.Sprint),
    legalRange(session, context, MovementType.Run),
    legalRange(session, context, MovementType.Walk),
  );
}

/** Walk and run perimeters plus evasion thresholds for the shared band layer. */
export function networkedMovementBands(
  range: readonly IMovementRangeHex[],
  context: INetworkedMoverContext,
): readonly IMovementBandCell[] {
  return buildMovementBands(range, context.unit.position, context.unit);
}

export interface INetworkedMoveDraft {
  readonly to: IHexCoordinate;
  readonly facing: Facing;
  readonly movementType: MovementType;
  readonly backward?: boolean;
}

export type NetworkedMovePreview =
  | {
      readonly kind: 'accepted';
      readonly path: readonly IHexCoordinate[];
      readonly mpCost: number;
      /**
       * The commit check's MP allowance for this mode after heat, gravity and
       * wind (`buildCommittedMovementContext().maxCost`); null, never a
       * guess, when the commit check built no allowance.
       */
      readonly budgetMp: number | null;
      /** Part of `mpCost` reserved before the route (stand-up, conversion). */
      readonly reservedMp: number;
      /** What `reservedMp` pays for, e.g. "stand-up"; empty when none. */
      readonly reservedLabel: string;
      /**
       * Set when the range check accepted the route but the turn-pricing
       * check rejected it, so the declared facing's MP was not priced.
       */
      readonly unpricedTurn?: string;
      readonly forecast: IAcceptedMoveForecast;
    }
  | {
      readonly kind: 'refused';
      readonly details: string;
      /** Only the mover's known constraints can disable the local order. */
      readonly blockedBy?: 'stand' | 'budget';
    };

/**
 * The would-be declaration priced by the commit check the server runs
 * (`validateCommittedMovement`), then its consequences from the shared
 * accepted-move forecast. The server decides occupancy and all unknowns.
 * The player can correct an over-budget draft before submitting it.
 */
export function previewNetworkedMove(
  session: IGameSession,
  context: INetworkedMoverContext,
  draft: INetworkedMoveDraft,
): NetworkedMovePreview {
  if (draft.backward) {
    const mover = backwardMoverContext(context, session.config.optionalRules);
    return previewNetworkedMove(session, mover, {
      ...draft,
      backward: false,
      facing: oppositeFacing(draft.facing),
    });
  }
  const stayProne = ownHexOrderStaysDown(context.unit, draft) || undefined;
  const validated = validateCommittedMovement({
    grid: context.grid,
    unit: context.unit,
    to: draft.to,
    facing: draft.facing,
    movementType: draft.movementType,
    stayProne,
    capability: context.capability,
    hasJustStood: context.hasJustStood,
    environmentalConditions: session.config.environmentalConditions,
    optionalRules: session.config.optionalRules,
  });
  if (!validated.valid) {
    return {
      kind: 'refused',
      details: validated.details,
      ...(validated.reason === 'InsufficientMP' && {
        blockedBy: 'budget' as const,
      }),
    };
  }
  // Same inputs the commit check built its allowance from, so the budget is
  // the server's, not a client estimate.
  const commit = buildCommittedMovementContext({
    unit: context.unit,
    capability: context.capability,
    movementType: draft.movementType,
    hasJustStood: context.hasJustStood,
    environmentalConditions: session.config.environmentalConditions,
  });
  // A unit that stays down reserves nothing for getting up.
  const reservedMp =
    commit && !stayProne
      ? committedMovementPlanReservedCost(
          { unit: context.unit, movementType: draft.movementType },
          commit,
        )
      : 0;
  const path = hexEquals(validated.path[0] ?? draft.to, context.unit.position)
    ? validated.path
    : [context.unit.position, ...validated.path];
  const forecast = forecastAcceptedMove({
    session,
    unit: context.unit,
    grid: context.grid,
    capability: context.capability,
    facing: draft.facing,
    movementType: draft.movementType,
    to: draft.to,
    stayProne,
    validated,
  });
  if ('blockedReason' in forecast) {
    return {
      kind: 'refused',
      details: forecast.blockedReason,
      blockedBy: 'stand',
    };
  }
  return {
    kind: 'accepted',
    path,
    mpCost: validated.mpCost,
    budgetMp: commit?.maxCost ?? null,
    reservedMp,
    reservedLabel: reservedMp > 0 ? (commit?.reservedCostLabel ?? '') : '',
    ...(validated.validatorDisagreement
      ? { unpricedTurn: validated.validatorDisagreement }
      : {}),
    forecast,
  };
}
