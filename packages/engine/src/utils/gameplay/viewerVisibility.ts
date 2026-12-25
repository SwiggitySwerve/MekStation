/**
 * One viewer for the interactive map, movement preview and hex selection.
 * Keeps the authoritative session intact when a contact is outside sight.
 */
import { GameSide, type IGameSession, type IHexGrid } from '@/types/gameplay';

import {
  buildSessionVisibilityState,
  buildVisibilityState,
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
): Record<string, { name: string; side: GameSide }> {
  const lookup: Record<string, { name: string; side: GameSide }> = {};
  for (const unit of units) {
    lookup[unit.id] = { name: unit.name, side: unit.side };
  }
  return lookup;
}

function isVisibilitySessionSource(
  value: IGameSession['currentState'] | VisibilitySessionSource,
): value is VisibilitySessionSource {
  return 'currentState' in value && 'config' in value;
}

export function buildGameplayVisibilityState(
  session: VisibilitySessionSource,
  combatGrid: IHexGrid | null,
): GameplayVisibilityState;
export function buildGameplayVisibilityState(
  currentState: IGameSession['currentState'],
  sideOwners: IGameSession['sideOwners'] | null | undefined,
  combatGrid: IHexGrid | null,
  optionalRules?: readonly string[],
): GameplayVisibilityState;
export function buildGameplayVisibilityState(
  sessionOrState: IGameSession['currentState'] | VisibilitySessionSource,
  sideOwnersOrGrid: IGameSession['sideOwners'] | IHexGrid | null | undefined,
  combatGrid?: IHexGrid | null,
  optionalRules?: readonly string[],
): GameplayVisibilityState {
  if (isVisibilitySessionSource(sessionOrState)) {
    return buildSessionVisibilityState(
      sessionOrState,
      (sideOwnersOrGrid as IHexGrid | null | undefined) ?? null,
    ) as GameplayVisibilityState;
  }

  return buildVisibilityState(sessionOrState, {
    sideOwners:
      (sideOwnersOrGrid as IGameSession['sideOwners'] | null | undefined) ??
      null,
    ...(combatGrid ? { grid: combatGrid } : {}),
    ...(optionalRules !== undefined ? { optionalRules } : {}),
  }) as GameplayVisibilityState;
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
      : canPlayerSeeUnit(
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
