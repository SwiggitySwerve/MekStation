/**
 * Pure projections for the solo battle board. Every planner here is a
 * preview only: the parent submits the resulting CampaignAction and the
 * server's campaign command path decides whether it is legal.
 * @spec openspec/specs/game-engine-orchestration/spec.md
 * @spec openspec/specs/campaign-combat-loop/spec.md (Solo battle presentation and order preview)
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
import type {
  IAttackDeclaredPayload,
  IAttackResolvedPayload,
} from '@/types/gameplay/GameSessionAttackEvents';
import type { IMovementCapability } from '@/types/gameplay/HexGridInterfaces';
import type { IPhysicalAttackOption } from '@/utils/gameplay/physicalAttacks/types';

import { unitStateToToken } from '@/lib/gameplay/unitStateToToken';
import {
  GameEventType,
  GamePhase,
  GameSide,
  MovementType,
} from '@/types/gameplay';
import { hexDistance } from '@/utils/gameplay/hexMath';
import { validateCommittedMovement } from '@/utils/gameplay/movement/commitValidation';
import { gridWithUnitOccupants } from '@/utils/gameplay/movement/occupancy';
import { deriveReachableHexes } from '@/utils/gameplay/movement/reachableEnvelope';
import { resolveRuntimeMovementCapability } from '@/utils/gameplay/movement/runtimeCapability';
import { hasPendingStandaloneStandUp } from '@/utils/gameplay/movement/standaloneStandUp';
import { createRecoveredGridFromSession } from '@/utils/gameplay/sessionTerrain';
import { getUnitOperability } from '@/utils/gameplay/unitOperability';

import { humanLocation } from '../damageFeedback';
import { formatEvent } from '../EventLogDisplay.formatters';
import { getEventPriority } from '../EventLogDisplay.helpers';
import { MOVEMENT_TYPE_LABEL } from '../movementTypeLabels';
import { soloUnitPresentation, unitNames } from '../soloUnitDisplay';
export { unitNames } from '../soloUnitDisplay';
import {
  buildPhysicalAttackOptionsByTargetId,
  deriveValidPhysicalTargetIds,
} from '../GameplayLayout.physicalAttacks';

export type SoloActivationOwner = 'player' | 'opponent' | 'none';

export const SOLO_MOVEMENT_TYPES = [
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
): readonly IMovementRangeHex[] {
  const unit = session.currentState.units[unitId];
  const movement = capabilities.get(unitId);
  if (!unit || !movement) return [];
  const occupied = gridWithUnitOccupants(
    grid,
    session.currentState.units,
    unit,
    capabilities,
  );
  return deriveReachableHexes(
    unit,
    movementType,
    occupied,
    movement,
    'normal',
    {
      environmentalConditions: session.config.environmentalConditions,
      optionalRules: session.config.optionalRules,
    },
  ).filter((hex) => hex.reachable);
}

export type MoveOrderPreview =
  | { readonly kind: 'accepted'; readonly mpCost: number }
  | { readonly kind: 'insufficientMp'; readonly mpCost: number }
  | { readonly kind: 'refused' };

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
  facing: Facing,
  movementType: SoloMovementType,
  grid: IHexGrid,
): MoveOrderPreview {
  const unit = session.currentState.units[unitId];
  const raw = capabilities.get(unitId);
  if (!unit || !raw) return { kind: 'refused' };
  const result = validateCommittedMovement({
    grid: gridWithUnitOccupants(
      grid,
      session.currentState.units,
      unit,
      capabilities,
    ),
    unit,
    to,
    facing,
    movementType,
    capability: resolveRuntimeMovementCapability(unit, raw) ?? raw,
    hasJustStood: hasPendingStandaloneStandUp(session, unitId),
    environmentalConditions: session.config.environmentalConditions,
    optionalRules: session.config.optionalRules,
  });
  if (result.valid) return { kind: 'accepted', mpCost: result.mpCost };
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

/** Engine tonnage for the player's units; enemies have no adapted facts
 * here, matching the engine's physical command, which sets no target
 * tonnage. */
export function physicalOptionsByTarget(
  session: IGameSession,
  tonnageByUnitId: ReadonlyMap<string, number>,
  attackerId: string,
  grid: IHexGrid,
): Readonly<Record<string, readonly IPhysicalAttackOption[]>> {
  return buildPhysicalAttackOptionsByTargetId({
    currentState: session.currentState,
    unitBindings: session.units,
    selectedUnitId: attackerId,
    optionalRules: session.config.optionalRules,
    combatGrid: grid,
    events: session.events,
    tonnageByUnitId,
  });
}

export function legalPhysicalOptions(
  options: readonly IPhysicalAttackOption[] | undefined,
): readonly IPhysicalAttackOption[] {
  return (options ?? []).filter(
    (option) => option.toHit.allowed && option.restrictionsFailed.length === 0,
  );
}

export { deriveValidPhysicalTargetIds };

export { filterSealedChoices as publicEvents } from '@/lib/gameplay/sealedChoices';

const COMBAT_FEED_EXCLUDED = new Set<GameEventType>([
  GameEventType.PhaseChanged,
]);

export interface ICombatFeedEntry extends IFormattedEvent {
  readonly actor: string | null;
  /** The text continues a sentence the actor's name begins. */
  readonly actorLeads: boolean;
}

/** Weapon names the player can already see in revealed declarations. */
function revealedWeaponNames(
  events: readonly IGameEvent[],
): Record<string, string> {
  const named: Record<string, string> = {};
  for (const event of events) {
    if (event.type !== GameEventType.AttackDeclared) continue;
    const payload = event.payload as Partial<IAttackDeclaredPayload>;
    for (const attack of payload.weaponAttacks ?? [])
      if (attack.weaponName) named[attack.weaponId] = attack.weaponName;
  }
  return named;
}

function attackSentence(
  payload: IAttackResolvedPayload,
  names: Readonly<Record<string, string>>,
  weaponNames: Readonly<Record<string, string>>,
): string {
  const weapon = weaponNames[payload.weaponId] ?? payload.weaponId;
  const target = names[payload.targetId];
  const roll = `(${payload.roll} vs ${payload.toHitNumber})`;
  const arc = payload.attackerArc ? `, ${payload.attackerArc} arc` : '';
  const verb = payload.hit ? 'hit' : 'missed';
  const head = target
    ? `${weapon} ${verb} ${target} ${roll}`
    : `${weapon} ${verb} ${roll}`;
  if (!payload.hit) return `${head}${arc}`;
  const location = payload.location
    ? ` to ${humanLocation(payload.location)}`
    : '';
  return `${head}: ${payload.damage ?? 0} damage${location}${arc}`;
}

const LEADING_GLYPH = /^[✓✕⚠]\s+/u;

function feedEntry(
  event: IGameEvent,
  names: Readonly<Record<string, string>>,
  weaponNames: Readonly<Record<string, string>>,
): ICombatFeedEntry {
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
  const bare = text.replace(LEADING_GLYPH, '');
  if (actor && bare.startsWith(`${actor} `))
    return {
      ...formatted,
      actor,
      actorLeads: true,
      text: bare.slice(actor.length + 1),
    };
  return { ...formatted, actor, actorLeads: false, text };
}

export function recentCombat(
  events: readonly IGameEvent[],
  names: Readonly<Record<string, string>>,
  weaponNames: Readonly<Record<string, string>>,
  limit = 8,
): readonly ICombatFeedEntry[] {
  const allWeaponNames = { ...revealedWeaponNames(events), ...weaponNames };
  return events
    .filter(
      (event) =>
        !COMBAT_FEED_EXCLUDED.has(event.type) &&
        (event.type === GameEventType.MovementDeclared ||
          getEventPriority(event) !== 'low'),
    )
    .slice(-limit)
    .reverse()
    .map((event) => feedEntry(event, names, allWeaponNames));
}

// Action proposals. The parent sends these; nothing here resolves them.

export function moveAction(
  unitId: string,
  to: IHexCoordinate,
  facing: number,
  movementType: SoloMovementType,
): CampaignAction {
  return {
    kind: 'Move',
    unitId,
    to: { q: to.q, r: to.r },
    facing,
    movementType,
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

export const ACTIVATION_PHASES: ReadonlySet<GamePhase> = new Set([
  GamePhase.Movement,
  GamePhase.WeaponAttack,
  GamePhase.PhysicalAttack,
]);
