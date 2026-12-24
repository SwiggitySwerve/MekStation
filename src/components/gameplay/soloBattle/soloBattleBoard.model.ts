/**
 * Pure projections for the solo battle board. Every planner here is a
 * preview only: the parent submits the resulting CampaignAction and the
 * server's campaign command path decides whether it is legal.
 */

import type { CampaignAction } from '@/lib/campaign/battle/campaignAction';
import type {
  Facing,
  IFormattedEvent,
  IGameEvent,
  IGameSession,
  IHexCoordinate,
  IHexGrid,
  IMovementRangeHex,
  IUnitToken,
} from '@/types/gameplay';
import type { IAttackResolvedPayload } from '@/types/gameplay/GameSessionAttackEvents';
import type { IMovementCapability } from '@/types/gameplay/HexGridInterfaces';
import type { IPhysicalAttackOption } from '@/utils/gameplay/physicalAttacks/types';

import { unitStateToToken } from '@/lib/battle-session/unitStateToToken';
import { GameEventType, GameSide, MovementType } from '@/types/gameplay';
import { hexDistance } from '@/utils/gameplay/hexMath';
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
import { gridWithUnitOccupants } from '@/utils/gameplay/movement/occupancy';
import { deriveReachableHexes } from '@/utils/gameplay/movement/reachableEnvelope';
import { resolveRuntimeMovementCapability } from '@/utils/gameplay/movement/runtimeCapability';
import { hasPendingStandaloneStandUp } from '@/utils/gameplay/movement/standaloneStandUp';
import { createRecoveredGridFromSession } from '@/utils/gameplay/sessionTerrain';
import { getUnitOperability } from '@/utils/gameplay/unitOperability';

import { stripLeadingGlyph } from '../damageFeedback';
import { formatEvent } from '../EventLogDisplay.formatters';
import { MOVEMENT_TYPE_LABEL } from '../movementTypeLabels';
import { soloUnitPresentation, unitNames } from '../soloUnitDisplay';
import { attackSentence } from '../turnSequence/shotSummary';
export { unitNames } from '../soloUnitDisplay';

export type SoloActivationOwner = 'player' | 'opponent' | 'none';

const SOLO_MOVEMENT_TYPES = [
  MovementType.Walk,
  MovementType.Run,
  MovementType.Jump,
] as const;
export type SoloMovementType = (typeof SOLO_MOVEMENT_TYPES)[number];

export function activationOwner(
  session: IGameSession,
  playerIds: ReadonlySet<string>,
  activeUnitId: string | null,
): SoloActivationOwner {
  if (!activeUnitId || !session.currentState.units[activeUnitId]) return 'none';
  return playerIds.has(activeUnitId) ? 'player' : 'opponent';
}

/** The board the server recorded, including terrain changes so far. */
export function soloBattleGrid(session: IGameSession): IHexGrid {
  return createRecoveredGridFromSession(session);
}

export interface ITokenFlagsInput {
  readonly playerIds: ReadonlySet<string>;
  readonly inspectedUnitId: string | null;
  readonly activeUnitId: string | null;
  readonly targetUnitId: string | null;
  readonly validTargetIds: ReadonlySet<string>;
  /** The player's own adapted mass; never read for an enemy. */
  readonly playerTonnage?: ReadonlyMap<string, number>;
}

export function buildSoloTokens(
  session: IGameSession,
  flags: ITokenFlagsInput,
): IUnitToken[] {
  return session.units.flatMap((unit) => {
    const state = session.currentState.units[unit.id];
    if (!state) return [];
    const mine = flags.playerIds.has(unit.id);
    const { name, designName, tonnage } = soloUnitPresentation(
      unit,
      mine ? flags.playerTonnage?.get(unit.id) : undefined,
    );
    return [
      unitStateToToken(
        unit.id,
        state,
        {
          name,
          designName,
          side: mine ? GameSide.Player : unit.side,
          unitType: state.unitType,
          tonnage,
        },
        {
          isSelected: unit.id === flags.inspectedUnitId,
          isActiveUnit: unit.id === flags.activeUnitId,
          isValidTarget: flags.validTargetIds.has(unit.id),
          isActiveTarget: unit.id === flags.targetUnitId,
        },
      ),
    ];
  });
}

export interface IMovementModeOption {
  readonly type: SoloMovementType;
  readonly label: string;
  readonly mp: number;
}

export function movementModeOptions(
  movement: IMovementCapability,
): readonly IMovementModeOption[] {
  const mp: Record<SoloMovementType, number> = {
    [MovementType.Walk]: movement.walkMP,
    [MovementType.Run]: movement.runMP,
    [MovementType.Jump]: movement.jumpMP,
  };
  return SOLO_MOVEMENT_TYPES.map((type) => ({
    type,
    label: MOVEMENT_TYPE_LABEL[type],
    mp: mp[type],
  }));
}

/** Reachable destinations from the shared movement projection. */
export function reachableDestinations(
  session: IGameSession,
  capabilities: ReadonlyMap<string, IMovementCapability>,
  unitId: string,
  movementType: SoloMovementType,
  grid: IHexGrid,
  backward = false,
): readonly IMovementRangeHex[] {
  const unit = session.currentState.units[unitId];
  const movement = capabilities.get(unitId);
  if (!unit || !movement) return [];
  const occupied = gridWithUnitOccupants(
    grid,
    session.currentState.units,
    unit,
    capabilities,
    session.currentState,
  );
  return deriveReachableHexes(
    backward ? backwardMover(unit) : unit,
    movementType,
    occupied,
    backward ? backwardCapability(movement) : movement,
    'normal',
    {
      environmentalConditions: session.config.environmentalConditions,
      optionalRules: session.config.optionalRules,
    },
  ).filter((hex) => hex.reachable);
}

export type MoveOrderPreview =
  | {
      readonly kind: 'accepted';
      readonly mpCost: number;
      /** Defense, heat, own-fire cost and piloting rolls at lock. */
      readonly forecast: IAcceptedMoveForecast;
    }
  | { readonly kind: 'insufficientMp'; readonly mpCost: number }
  | { readonly kind: 'refused'; readonly details?: string };

/**
 * The whole order, final facing included, priced by the commit check the
 * campaign Move runs (`validateCommittedMovement`, called as
 * `applyInteractiveSessionMovement` calls it), on this player's own view
 * of the board. The server still decides; units this view does not hold
 * cannot shape the preview.
 */
export function previewMoveOrder(
  session: IGameSession,
  capabilities: ReadonlyMap<string, IMovementCapability>,
  unitId: string,
  to: IHexCoordinate,
  finalFacing: Facing,
  movementType: SoloMovementType,
  grid: IHexGrid,
  backward = false,
): MoveOrderPreview {
  const mover = session.currentState.units[unitId];
  const raw = capabilities.get(unitId);
  if (!mover || !raw) return { kind: 'refused' };
  // A walk backwards is planned from the opposite facing.
  const unit = backward ? backwardMover(mover) : mover;
  const facing = backward ? oppositeFacing(finalFacing) : finalFacing;
  const occupied = gridWithUnitOccupants(
    grid,
    session.currentState.units,
    unit,
    capabilities,
    session.currentState,
  );
  const resolved = resolveRuntimeMovementCapability(unit, raw) ?? raw;
  const capability = backward ? backwardCapability(resolved) : resolved;
  const result = validateCommittedMovement({
    grid: occupied,
    unit,
    to,
    facing,
    movementType,
    capability,
    hasJustStood: hasPendingStandaloneStandUp(session, unitId),
    environmentalConditions: session.config.environmentalConditions,
    optionalRules: session.config.optionalRules,
  });
  if (result.valid) {
    const forecast = forecastAcceptedMove({
      session,
      unit,
      grid: occupied,
      capability,
      facing,
      movementType,
      to,
      validated: result,
    });
    if ('blockedReason' in forecast)
      return { kind: 'refused', details: forecast.blockedReason };
    return { kind: 'accepted', mpCost: result.mpCost, forecast };
  }
  return result.reason === 'InsufficientMP' && result.mpCost !== undefined
    ? { kind: 'insufficientMp', mpCost: result.mpCost }
    : { kind: 'refused' };
}

export function hexKey(hex: IHexCoordinate): string {
  return `${hex.q},${hex.r}`;
}

export interface ITargetOption {
  readonly unitId: string;
  readonly name: string;
  readonly distance: number;
}

/** Enemies still on the field, nearest first; ties keep the recorded-name
 * order, so display names never reorder targets. */
export function enemyTargets(
  session: IGameSession,
  attackerId: string,
  playerIds: ReadonlySet<string>,
): readonly ITargetOption[] {
  const attacker = session.currentState.units[attackerId];
  if (!attacker) return [];
  const names = unitNames(session);
  const recorded = Object.fromEntries(
    session.units.map((unit) => [unit.id, unit.name]),
  );
  const order = (unitId: string) => recorded[unitId] ?? unitId;
  return Object.entries(session.currentState.units)
    .filter(
      ([unitId, unit]) =>
        !playerIds.has(unitId) && getUnitOperability(unit).onField,
    )
    .map(([unitId, unit]) => ({
      unitId,
      name: names[unitId] ?? unitId,
      distance: hexDistance(attacker.position, unit.position),
    }))
    .sort(
      (a, b) =>
        a.distance - b.distance ||
        order(a.unitId).localeCompare(order(b.unitId)),
    );
}

export {
  legalPhysicalOptions,
  physicalOptionsByTarget,
} from '@/lib/battle-session/planning/physicalAttackOptions';

export { filterSealedChoices as publicEvents } from '@/lib/battle-session/sealedChoices';

/** A solo shot names its target. The drawer already names the acting unit.
 */
export function formatSoloHistoryEvent(
  event: IGameEvent,
  weaponNames: Readonly<Record<string, string>> = {},
  names: Readonly<Record<string, string>> = {},
): IFormattedEvent {
  const formatted = formatEvent(event, weaponNames, names);
  const actorId = formatted.unitId ?? event.actorId;
  const actor = actorId ? (names[actorId] ?? null) : null;
  const text =
    event.type === GameEventType.AttackResolved
      ? attackSentence(
          event.payload as IAttackResolvedPayload,
          names,
          weaponNames,
        )
      : formatted.text;
  const bare = stripLeadingGlyph(text);
  return {
    ...formatted,
    unitId: formatted.unitId ?? (actor ? actorId : undefined),
    text:
      actor && bare.startsWith(`${actor} `)
        ? bare.slice(actor.length + 1)
        : bare,
  };
}

// Action proposals. The parent sends these; nothing here resolves them.

export function moveAction(
  unitId: string,
  to: IHexCoordinate,
  facing: number,
  movementType: SoloMovementType,
  backward = false,
): CampaignAction {
  return {
    kind: 'Move',
    unitId,
    to: { q: to.q, r: to.r },
    facing,
    movementType,
    ...(backward ? { backward } : {}),
  };
}

export function attackAction(
  attackerId: string,
  targetId: string,
  weaponIds: readonly string[],
): CampaignAction {
  return { kind: 'Attack', attackerId, targetId, weaponIds: [...weaponIds] };
}

export function physicalAction(
  attackerId: string,
  targetId: string,
  option: IPhysicalAttackOption,
): CampaignAction {
  return {
    kind: 'Physical',
    attackerId,
    targetId,
    attackType: option.attackType,
    ...(option.limb ? { limb: option.limb } : {}),
  };
}

export function passAction(unitId: string): CampaignAction {
  return { kind: 'Pass', unitId };
}

export const ADVANCE_PHASE_ACTION: CampaignAction = { kind: 'AdvancePhase' };
export const CONCEDE_ACTION: CampaignAction = {
  kind: 'Concede',
  side: 'player',
};
