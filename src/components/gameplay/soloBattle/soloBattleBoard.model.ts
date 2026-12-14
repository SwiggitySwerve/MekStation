/**
 * Pure projections for the solo battle board. Every planner here is a
 * preview only: the parent submits the resulting CampaignAction and the
 * server's campaign command path decides whether it is legal.
 * @spec openspec/specs/game-engine-orchestration/spec.md
 */
import type { IAdaptedUnit } from '@/engine/types';
import type { CampaignAction } from '@/lib/campaign/battle/campaignAction';
import type {
  IFormattedEvent,
  IGameEvent,
  IGameSession,
  IHexCoordinate,
  IHexGrid,
  IMovementRangeHex,
  IUnitToken,
} from '@/types/gameplay';
import type { IPhysicalAttackOption } from '@/utils/gameplay/physicalAttacks/types';

import { toMovementCapability } from '@/engine/GameEngine.helpers';
import { buildInteractiveSessionUnitMaps } from '@/engine/InteractiveSession.setup';
import { unitStateToToken } from '@/lib/gameplay/unitStateToToken';
import {
  GameEventType,
  GamePhase,
  GameSide,
  MovementType,
} from '@/types/gameplay';
import { hexDistance } from '@/utils/gameplay/hexMath';
import { gridWithUnitOccupants } from '@/utils/gameplay/movement/occupancy';
import { deriveReachableHexes } from '@/utils/gameplay/movement/reachableEnvelope';
import { createRecoveredGridFromSession } from '@/utils/gameplay/sessionTerrain';
import { getUnitOperability } from '@/utils/gameplay/unitOperability';

import { formatEvent } from '../EventLogDisplay.formatters';
import { getEventPriority } from '../EventLogDisplay.helpers';
import { unitNames } from '../soloUnitDisplay';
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

export function playerUnitIds(
  playerAdapted: readonly IAdaptedUnit[],
): ReadonlySet<string> {
  return new Set(playerAdapted.map((unit) => unit.id));
}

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
}

export function buildSoloTokens(
  session: IGameSession,
  flags: ITokenFlagsInput,
): IUnitToken[] {
  return session.units.flatMap((unit) => {
    const state = session.currentState.units[unit.id];
    if (!state) return [];
    return [
      unitStateToToken(
        unit.id,
        state,
        {
          name: unit.name,
          side: flags.playerIds.has(unit.id) ? GameSide.Player : unit.side,
          unitType: state.unitType,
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
  adapted: IAdaptedUnit,
): readonly IMovementModeOption[] {
  const mp: Record<SoloMovementType, number> = {
    [MovementType.Walk]: adapted.walkMP,
    [MovementType.Run]: adapted.runMP,
    [MovementType.Jump]: adapted.jumpMP,
  };
  const label: Record<SoloMovementType, string> = {
    [MovementType.Walk]: 'Walk',
    [MovementType.Run]: 'Run',
    [MovementType.Jump]: 'Jump',
  };
  return SOLO_MOVEMENT_TYPES.map((type) => ({
    type,
    label: label[type],
    mp: mp[type],
  }));
}

/** Reachable destinations from the shared movement projection. */
export function reachableDestinations(
  session: IGameSession,
  playerAdapted: readonly IAdaptedUnit[],
  unitId: string,
  movementType: SoloMovementType,
  grid: IHexGrid,
): readonly IMovementRangeHex[] {
  const unit = session.currentState.units[unitId];
  const adapted = playerAdapted.find((candidate) => candidate.id === unitId);
  if (!unit || !adapted) return [];
  const capabilities = new Map(
    playerAdapted.map((candidate) => [
      candidate.id,
      toMovementCapability(candidate),
    ]),
  );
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
    toMovementCapability(adapted),
    'normal',
    {
      environmentalConditions: session.config.environmentalConditions,
      optionalRules: session.config.optionalRules,
    },
  ).filter((hex) => hex.reachable);
}

export function hexKey(hex: IHexCoordinate): string {
  return `${hex.q},${hex.r}`;
}

export interface ITargetOption {
  readonly unitId: string;
  readonly name: string;
  readonly distance: number;
}

/** Enemies still on the field, nearest first. */
export function enemyTargets(
  session: IGameSession,
  attackerId: string,
  playerIds: ReadonlySet<string>,
): readonly ITargetOption[] {
  const attacker = session.currentState.units[attackerId];
  if (!attacker) return [];
  const names = unitNames(session);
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
    .sort((a, b) => a.distance - b.distance || a.name.localeCompare(b.name));
}

/** Engine tonnage for the player's units; enemies have no adapted facts
 * here, matching the engine's physical command, which sets no target
 * tonnage. */
export function physicalOptionsByTarget(
  session: IGameSession,
  playerAdapted: readonly IAdaptedUnit[],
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
    tonnageByUnitId: buildInteractiveSessionUnitMaps(
      playerAdapted,
      [],
      session.units,
    ).tonnageByUnit,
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
}

export function recentCombat(
  events: readonly IGameEvent[],
  names: Readonly<Record<string, string>>,
  playerAdapted: readonly IAdaptedUnit[],
  limit = 8,
): readonly ICombatFeedEntry[] {
  const weaponNames = Object.fromEntries(
    playerAdapted.flatMap((unit) =>
      unit.weapons.map((weapon) => [weapon.id, weapon.name]),
    ),
  );
  return events
    .filter(
      (event) =>
        !COMBAT_FEED_EXCLUDED.has(event.type) &&
        (event.type === GameEventType.MovementDeclared ||
          getEventPriority(event) !== 'low'),
    )
    .slice(-limit)
    .reverse()
    .map((event) => {
      const formatted = formatEvent(event, weaponNames, names);
      const actorId = formatted.unitId ?? event.actorId;
      return { ...formatted, actor: actorId ? (names[actorId] ?? null) : null };
    });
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
