/**
 * What the viewing side may know of a unit from its map token: the one owner
 * of token-level fog rules for view-only derivations (map layers, combat
 * projection, planning panels). Pure: no React, no authoritative state is
 * changed, and authoritative validation never reads these.
 * @spec openspec/specs/tactical-map-interface/spec.md
 */
import type {
  Facing,
  IGameState,
  IHexCoordinate,
  IUnitToken,
} from '@/types/gameplay';

/**
 * What a side panel may show of a unit fog hides from the viewer: the ghost
 * the map draws (last observed hex and facing), or nothing when the map
 * draws no ghost. Never live state.
 */
export interface IFoggedContact {
  readonly lastKnown: {
    readonly position: IHexCoordinate;
    readonly facing: Facing;
  } | null;
}

/** The fogged contact for a hidden unit, read from its map token. */
export function fogContactFromToken(
  token: IUnitToken | undefined,
): IFoggedContact {
  if (token?.fogStatus !== 'lastKnown' || !token.lastKnownPosition) {
    return { lastKnown: null };
  }
  // The view model overrides a last-known token's facing with the observed one.
  return {
    lastKnown: { position: token.lastKnownPosition, facing: token.facing },
  };
}

/**
 * Whether the viewing side can currently see a token's unit — the one rule
 * every per-unit map effect, animation and accessible label gates on.
 *
 * Fails closed: only an explicit `'visible'`, or no fog status at all,
 * counts. With fog on, the gameplay view model marks every token, and the
 * map withholds any token it left unmarked (`withholdUnmarkedFogTokens`), so
 * a token with no status only reaches this check when fog is off (replays,
 * spectators, server-projected multiplayer). `'lastKnown'`, `'hidden'` and a
 * unit with no token are not visible, so an effect about such a unit draws
 * nothing and its label carries no live hex or facing.
 */
export function isTokenVisibleToViewer(token: IUnitToken | undefined): boolean {
  if (!token) return false;
  return token.fogStatus === undefined || token.fogStatus === 'visible';
}

/** Ids of the units whose tokens pass `isTokenVisibleToViewer`. */
export function visibleUnitIds(
  tokens: readonly IUnitToken[],
): ReadonlySet<string> {
  const ids = new Set<string>();
  for (const token of tokens) {
    if (isTokenVisibleToViewer(token)) ids.add(token.unitId);
  }
  return ids;
}

/**
 * The authoritative units the viewer may currently see, for view-only map
 * derivations (the hover LOS line and the weapon-range projection behind
 * the hover badge and tooltip). A unit counts only when its token passes
 * `isTokenVisibleToViewer`; hidden, last-known and token-less units are left
 * out, so they never add a LOS blocker. Positions stay those of combat
 * state, never of tokens. Authoritative validation never reads this.
 */
export function viewerKnownUnits(
  units: IGameState['units'],
  tokens: readonly IUnitToken[],
): IGameState['units'] {
  const known: Record<string, IGameState['units'][string]> = {};
  for (const token of tokens) {
    if (!isTokenVisibleToViewer(token)) continue;
    const unit = units[token.unitId];
    if (unit) known[unit.id] = unit;
  }
  return known;
}

/**
 * `state` as the viewer knows it (`viewerKnownUnits`). When every unit is
 * known (a full-information view: fog off, replays, spectators) the same
 * object is returned, so nothing is filtered twice and shared projection
 * caches keyed on the state keep their identity.
 */
export function viewerKnownCombatState<T extends IGameState | null | undefined>(
  state: T,
  tokens: readonly IUnitToken[],
): T {
  if (!state) return state;
  const known = viewerKnownUnits(state.units, tokens);
  if (Object.keys(known).length === Object.keys(state.units).length) {
    return state;
  }
  return { ...state, units: known };
}

/** A board may use the live hex only while the viewer sees this unit. */
export function viewerKnownTokenPosition(
  token: IUnitToken | undefined,
): IHexCoordinate | null {
  if (!token) return null;
  return isTokenVisibleToViewer(token)
    ? token.position
    : (fogContactFromToken(token).lastKnown?.position ?? null);
}

/**
 * The hexes the viewing side may know its units and contacts by: the live
 * hex of an own or visible unit, and the recorded hex of a last-known
 * contact. A hidden contact, or a last-known one with no recorded hex,
 * gives nothing (fails closed): a last-known token's `position` is still
 * its live hex, so anything keyed on these hexes (the default camera fit)
 * can never point at where a fogged unit really is.
 */
export function viewerKnownTokenHexes(
  tokens: readonly IUnitToken[],
): IHexCoordinate[] {
  const hexes: IHexCoordinate[] = [];
  for (const token of tokens) {
    const position = viewerKnownTokenPosition(token);
    if (position) hexes.push(position);
  }
  return hexes;
}

/**
 * Under fog, drop every token without a fog status. The view model gives
 * each token one when fog is on, so an unmarked token came from a path that
 * skipped the fog projection; withholding it keeps its live hex and state
 * off every map layer. With fog off, tokens pass through unchanged.
 */
export function withholdUnmarkedFogTokens(
  tokens: readonly IUnitToken[],
  fogOfWar: boolean,
): readonly IUnitToken[] {
  if (!fogOfWar || tokens.every((token) => token.fogStatus !== undefined)) {
    return tokens;
  }
  return tokens.filter((token) => token.fogStatus !== undefined);
}
