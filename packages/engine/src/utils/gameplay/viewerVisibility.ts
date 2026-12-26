/**
 * One viewer for the interactive map, movement preview and hex selection.
 * Keeps the authoritative session intact when a contact is outside sight.
 */
import type { IUnitTokenInfo } from '@/lib/battle-session/unitStateToToken';

import {
  GameSide,
  GameStatus,
  type IGameSession,
  type IHexGrid,
} from '@/types/gameplay';

import {
  buildSessionVisibilityState,
  canPlayerSeeUnit,
  getOwnerIdForSide,
  type VisibilitySessionSource,
  type VisibilityState,
} from './visibility';

export type GameplayVisibilityState = VisibilityState & {
  readonly sideOwners: IGameSession['sideOwners'] | null;
};

export interface IViewerVisibility {
  readonly config: IGameSession['config'];
  readonly playerSide: GameSide;
  readonly localFogPlayerId: string;
  readonly visibilityState: GameplayVisibilityState;
  readonly unitInfoLookup: ReturnType<typeof buildUnitInfoLookup>;
}

export interface ITokenVisibility {
  readonly isHidden: boolean;
  readonly isOwnedSide: boolean;
  readonly isVisibleEnemy: boolean;
  readonly canBeTargetedByViewer: boolean;
}

export function buildUnitInfoLookup(
  units: IGameSession['units'],
): Record<string, IUnitTokenInfo> {
  const lookup: Record<string, IUnitTokenInfo> = {};
  for (const unit of units) {
    lookup[unit.id] = {
      name: unit.name,
      ...(unit.designName ? { designName: unit.designName } : {}),
      side: unit.side,
    };
  }
  return lookup;
}

export function buildGameplayVisibilityState(
  session: VisibilitySessionSource,
  combatGrid: IHexGrid | null,
): GameplayVisibilityState {
  return buildSessionVisibilityState(
    session,
    combatGrid,
  ) as GameplayVisibilityState;
}

export function resolveLocalFogPlayerId(
  sideOwners: IGameSession['sideOwners'] | null | undefined,
  playerSide: GameSide,
): string {
  return getOwnerIdForSide(playerSide, { sideOwners });
}

export function buildViewerVisibility(
  session: Pick<
    IGameSession,
    'currentState' | 'config' | 'units' | 'sideOwners'
  >,
  grid: IHexGrid | null,
  playerSide: GameSide,
): IViewerVisibility {
  return {
    config: session.config,
    playerSide,
    localFogPlayerId: resolveLocalFogPlayerId(session.sideOwners, playerSide),
    visibilityState: buildGameplayVisibilityState(session, grid),
    unitInfoLookup: buildUnitInfoLookup(session.units),
  };
}

/**
 * Whether fog hides a unit's live state from the viewer: the rule every
 * token's `fogStatus` comes from (hidden ⇔ not `'visible'`). Panels and
 * commands that read a unit's live state use it, so they agree with the map.
 * Fails closed: under fog, a unit with no live state, or one the roster does
 * not list (unknown owner), counts as hidden.
 */
export function isUnitHiddenFromViewer(
  params: IViewerVisibility,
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

export function deriveTokenVisibility(
  params: IViewerVisibility,
  unitId: string,
  unitInfo: { readonly name: string; readonly side: GameSide } | undefined,
  state: IGameSession['currentState']['units'][string],
): ITokenVisibility {
  const isFogActive = params.config.fogOfWar === true;
  // The server already decided for a battle that arrives as a view. A watcher
  // owns nothing: every unit it knows is a contact.
  const contacts = params.visibilityState.fogView?.contacts;
  // A unit the roster does not list has no known owner: under fog it is a
  // hidden enemy, never the viewer's own or a visible contact.
  const isOwnedSide =
    unitInfo?.side === params.playerSide && !contacts?.[unitId];
  const isVisibleEnemy =
    unitInfo !== undefined &&
    (contacts
      ? contacts[unitId]?.seen === true
      : // A finished battle hides nothing, also not from a side without a unit
        // left to look.
        (params.visibilityState.flightSight &&
          params.visibilityState.status === GameStatus.Completed) ||
        canPlayerSeeUnit(
          params.localFogPlayerId,
          unitId,
          params.visibilityState,
        ));
  const isHidden = isFogActive && !isOwnedSide && !isVisibleEnemy;
  return {
    isHidden,
    isOwnedSide,
    isVisibleEnemy,
    canBeTargetedByViewer: !isHidden && !state.destroyed,
  };
}

/** The interactive player's preview never feeds authoritative validation. */
export function viewerKnownSessionUnits(
  session: IGameSession,
  grid: IHexGrid,
  viewerSide: GameSide = GameSide.Player,
): IGameSession['currentState']['units'] {
  const { currentState } = session;
  if (session.config.fogOfWar !== true) return currentState.units;
  const viewer = buildViewerVisibility(session, grid, viewerSide);
  const known: Record<string, IGameSession['currentState']['units'][string]> =
    {};
  for (const [id, unit] of Object.entries(currentState.units)) {
    if (!isUnitHiddenFromViewer(viewer, id)) known[id] = unit;
  }
  return known;
}
