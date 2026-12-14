/** @spec openspec/specs/game-session-management/spec.md */
import type {
  IGameCreatedPayload,
  IGameSession,
  IHexCoordinate,
  IHexGrid,
  IUnitToken,
  IWeaponStatus,
} from '@/types/gameplay';

import {
  unitStateToToken,
  type IFogProjection,
  type IUnitStateToTokenFlags,
} from '@/lib/gameplay/unitStateToToken';
import { Facing, GameEventType, GamePhase, GameSide } from '@/types/gameplay';
import { readBattleDeployment } from '@/utils/gameplay/deployPlacement';
import { canPlayerSeeUnit } from '@/utils/gameplay/visibility';

const DEFAULT_FOG_SENSOR_RANGE = 10;

/** What the viewer last saw of an enemy contact while it was visible. */
export interface IFogContactObservation {
  readonly position: IHexCoordinate;
  readonly facing: Facing;
}

export function buildUnitInfoLookup(
  units: IGameSession['units'],
): Record<string, { name: string; side: GameSide }> {
  const lookup: Record<string, { name: string; side: GameSide }> = {};
  for (const unit of units) {
    lookup[unit.id] = { name: unit.name, side: unit.side };
  }
  return lookup;
}

export function buildEventActorLookup(
  units: IGameSession['units'],
): Record<string, string> {
  const lookup: Record<string, string> = {};
  for (const unit of units) {
    // `unitRef` is a catalog/library id (e.g. `shadow-hawk-shd-2h`,
    // `custom-<uuid>`); the display name is what players recognize.
    lookup[unit.id] = unit.name || unit.unitRef;
  }
  return lookup;
}

export function buildEventWeaponLookup(
  unitWeapons: Record<string, readonly IWeaponStatus[]>,
): Record<string, string> {
  const lookup: Record<string, string> = {};
  for (const weapons of Object.values(unitWeapons)) {
    for (const weapon of weapons) {
      lookup[weapon.id] = weapon.name;
    }
  }
  return lookup;
}

interface ITokenVisibility {
  readonly isHidden: boolean;
  readonly isOwnedSide: boolean;
  readonly isVisibleEnemy: boolean;
  readonly canBeTargetedByViewer: boolean;
}

export interface IBuildGameplayTokensParams {
  readonly currentState: IGameSession['currentState'];
  readonly config: IGameSession['config'];
  readonly session: IGameSession;
  readonly unitInfoLookup: Record<string, { name: string; side: GameSide }>;
  readonly selectedUnitId: string | null;
  readonly validTargetIds: readonly string[];
  readonly activeTargetId: string | null;
  readonly validPhysicalTargetIds?: readonly string[];
  readonly activePhysicalTargetId?: string | null;
  /**
   * Composed-volley secondary targets (attack-phase-intent-composer, D6):
   * enemies carrying at least one weapon assignment beyond the primary.
   * The primary rides `activeTargetId` (the caller rebinds it to the
   * composer's primary while the composer is active).
   */
  readonly secondaryTargetIds?: readonly string[];
  /**
   * At-source feasibility while composing (twist-aware): unit id → the
   * rules-backed reason NO weapon of the composing unit can engage it.
   */
  readonly attackInfeasibleReasonByUnitId?: Readonly<Record<string, string>>;
  readonly playerSide: GameSide;
  readonly localFogPlayerId: string;
  readonly visibilityState: IGameSession['currentState'] & {
    readonly sideOwners: IGameSession['sideOwners'] | null;
    readonly grid?: IHexGrid;
  };
  /**
   * Audit 2026-06-09 G (W5.1a): per-session fog contact memory,
   * threaded in by the host component (GameplayLayout keeps it in a
   * ref keyed by session id). While a fogged enemy is VISIBLE its
   * position and facing are recorded here; once it drops out of
   * sensor/visual range the ghost token freezes at that last OBSERVED
   * hex and facing instead of leaking the live values every render.
   * A contact never observed shows its public deploy placement instead.
   */
  readonly fogContactMemory?: Map<string, IFogContactObservation>;
  /** Unit whose activation it is (phase queue projection); marked on the board. */
  readonly activeUnitId?: string | null;
}

type ViewerFogParams = Pick<
  IBuildGameplayTokensParams,
  'config' | 'playerSide' | 'localFogPlayerId' | 'visibilityState'
>;

const UNKNOWN_UNIT_INFO = { name: 'Unknown', side: GameSide.Player } as const;

/**
 * Whether fog hides a unit's live state from the viewer: the rule every
 * token's `fogStatus` comes from (hidden ⇔ not `'visible'`). Panels and
 * commands that read a unit's live state use it, so they agree with the map.
 * Fails closed: under fog, a unit with no live state, or one the roster does
 * not list (unknown owner), counts as hidden.
 */
export function isUnitHiddenFromViewer(
  params: ViewerFogParams & Pick<IBuildGameplayTokensParams, 'unitInfoLookup'>,
  unitId: string,
): boolean {
  const state = params.visibilityState.units[unitId];
  if (!state) return params.config.fogOfWar === true;
  return deriveTokenVisibility(
    params,
    unitId,
    params.unitInfoLookup[unitId],
    state,
  ).isHidden;
}

function deriveTokenVisibility(
  params: ViewerFogParams,
  unitId: string,
  unitInfo: { readonly name: string; readonly side: GameSide } | undefined,
  state: IGameSession['currentState']['units'][string],
): ITokenVisibility {
  const isFogActive = params.config.fogOfWar === true;
  // A unit the roster does not list has no known owner: under fog it is a
  // hidden enemy, never the viewer's own or a visible contact.
  const isOwnedSide = unitInfo?.side === params.playerSide;
  const isVisibleEnemy =
    unitInfo !== undefined &&
    canPlayerSeeUnit(params.localFogPlayerId, unitId, params.visibilityState);
  const isHidden = isFogActive && !isOwnedSide && !isVisibleEnemy;
  return {
    isHidden,
    isOwnedSide,
    isVisibleEnemy,
    canBeTargetedByViewer: !isHidden && !state.destroyed,
  };
}

function recordVisibleFogContact(
  params: IBuildGameplayTokensParams,
  unitId: string,
  state: IGameSession['currentState']['units'][string],
  visibility: ITokenVisibility,
): void {
  if (
    params.config.fogOfWar === true &&
    !visibility.isOwnedSide &&
    visibility.isVisibleEnemy
  ) {
    params.fogContactMemory?.set(unitId, {
      position: state.position,
      facing: state.facing,
    });
  }
}

/**
 * The public deploy hex and facing of every GameCreated unit: what any
 * viewer knows of a contact it has never observed.
 */
function deployObservationsFor(
  session: IGameSession,
): ReadonlyMap<string, IFogContactObservation> {
  const created = session.events.find(
    (event) => event.type === GameEventType.GameCreated,
  );
  if (!created) return new Map();
  const {
    payload: { units },
    placements,
  } = readBattleDeployment(created.payload as IGameCreatedPayload);
  return new Map(units.map((unit, index) => [unit.id, placements[index]]));
}

/** Null means the viewer has nothing public to show: withhold the token. */
function buildFogProjection(
  params: IBuildGameplayTokensParams,
  unitId: string,
  visibility: ITokenVisibility,
  deployObservations: ReadonlyMap<string, IFogContactObservation>,
): IFogProjection | null {
  if (params.config.fogOfWar !== true) return {};
  // Under fog every token is marked; the map withholds an unmarked one.
  if (visibility.isOwnedSide) {
    return { fogStatus: 'visible', sensorRange: DEFAULT_FOG_SENSOR_RANGE };
  }
  if (visibility.isVisibleEnemy) return { fogStatus: 'visible' };
  const known =
    params.fogContactMemory?.get(unitId) ?? deployObservations.get(unitId);
  if (!known) return null;
  return {
    fogStatus: 'lastKnown',
    lastKnownPosition: known.position,
    // Overrides the live facing on the token, so every board shows the
    // facing as last observed.
    facing: known.facing,
  };
}

function isActiveTokenTarget(
  params: IBuildGameplayTokensParams,
  unitId: string,
  canBeTargetedByViewer: boolean,
): boolean {
  if (!canBeTargetedByViewer) return false;
  if (params.currentState.phase === GamePhase.WeaponAttack) {
    return params.activeTargetId !== null && unitId === params.activeTargetId;
  }
  if (params.currentState.phase === GamePhase.PhysicalAttack) {
    return (
      params.activePhysicalTargetId !== null &&
      unitId === params.activePhysicalTargetId
    );
  }
  return false;
}

function buildTokenFlags(
  params: IBuildGameplayTokensParams,
  unitId: string,
  unitInfo: { readonly name: string; readonly side: GameSide },
  visibility: ITokenVisibility,
): IUnitStateToTokenFlags {
  const isValidTarget =
    visibility.canBeTargetedByViewer &&
    (params.validTargetIds.includes(unitId) ||
      params.validPhysicalTargetIds?.includes(unitId));
  const isSecondaryTarget =
    visibility.canBeTargetedByViewer &&
    params.currentState.phase === GamePhase.WeaponAttack &&
    (params.secondaryTargetIds?.includes(unitId) ?? false);
  const attackInfeasibleReason =
    visibility.canBeTargetedByViewer && unitInfo.side !== params.playerSide
      ? params.attackInfeasibleReasonByUnitId?.[unitId]
      : undefined;

  return {
    isSelected: unitId === params.selectedUnitId,
    isValidTarget,
    isActiveTarget: isActiveTokenTarget(
      params,
      unitId,
      visibility.canBeTargetedByViewer,
    ),
    isSecondaryTarget,
    attackInfeasibleReason,
    isActiveUnit:
      !visibility.isHidden &&
      params.activeUnitId != null &&
      unitId === params.activeUnitId,
  };
}

export function buildGameplayTokens(
  params: IBuildGameplayTokensParams,
): IUnitToken[] {
  const deployObservations =
    params.config.fogOfWar === true
      ? deployObservationsFor(params.session)
      : new Map<string, IFogContactObservation>();
  return Object.entries(params.currentState.units).flatMap(
    ([unitId, state]) => {
      const unitInfo = params.unitInfoLookup[unitId] || UNKNOWN_UNIT_INFO;
      const visibility = deriveTokenVisibility(
        params,
        unitId,
        params.unitInfoLookup[unitId],
        state,
      );
      // Fog contact memory (audit 2026-06-09 G, W5.1a): record the
      // position of every currently-visible fogged enemy; when the
      // contact is later hidden, freeze the ghost at the last OBSERVED
      // hex. A never-observed contact shows its deploy placement.
      recordVisibleFogContact(params, unitId, state, visibility);
      const fog = buildFogProjection(
        params,
        unitId,
        visibility,
        deployObservations,
      );
      if (!fog) return [];

      return [
        unitStateToToken(
          unitId,
          state,
          unitInfo,
          buildTokenFlags(params, unitId, unitInfo, visibility),
          fog,
          visibility.isHidden,
        ),
      ];
    },
  );
}
