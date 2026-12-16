import type { IHexCoordinate, IUnitToken } from '@/types/gameplay';
import type { ITacticalMapHexProjection } from '@/utils/gameplay/tacticalMapProjection';

import {
  fogContactFromToken,
  isTokenVisibleToViewer,
} from '@/components/gameplay/fogVisibility';
import { TokenUnitType } from '@/types/gameplay';

import type { IsometricTerrainOcclusionInfo } from './projection';

/**
 * The hex the scene wrapper may name for a token: the live hex of a unit the
 * viewer can see, the recorded hex of a last-known contact, or null when fog
 * leaves the viewer no known hex (the wrapper is then not drawn at all).
 */
export function displayPositionForSceneToken(
  token: IUnitToken,
): IHexCoordinate | null {
  if (isTokenVisibleToViewer(token)) return token.position;
  return fogContactFromToken(token).lastKnown?.position ?? null;
}

export function joinNonEmpty(
  values: readonly string[] | undefined,
): string | undefined {
  return values && values.length > 0 ? values.join('|') : undefined;
}

export function formatIsometricSceneHexLabel(
  hex: IHexCoordinate,
  projection: ITacticalMapHexProjection | undefined,
): string | undefined {
  if (!projection) return undefined;

  const blocked =
    projection.blockedReasons.length > 0
      ? `; blocked ${projection.blockedReasons.join(', ')}`
      : '';
  const explanation = projection.explanation
    ? `; ${projection.explanation}`
    : '';

  return `Isometric hex ${hex.q},${hex.r}; projection ${projection.status} ${projection.intent}; movement ${projection.movementStatus}; combat ${projection.combatStatus}${blocked}${explanation}`;
}

export function formatIsometricSceneTokenLabel({
  token,
  displayPosition,
  occlusionInfo,
  occlusionInfos = occlusionInfo ? [occlusionInfo] : [],
  foregroundBoost,
  combatProjectionValidTarget,
}: {
  readonly token: IUnitToken;
  readonly displayPosition: IHexCoordinate;
  readonly occlusionInfo: IsometricTerrainOcclusionInfo | undefined;
  readonly occlusionInfos?: readonly IsometricTerrainOcclusionInfo[];
  readonly foregroundBoost: boolean;
  readonly combatProjectionValidTarget: boolean | undefined;
}): string {
  const occlusionLabel =
    formatIsometricSceneTokenOcclusionLabel(occlusionInfos);
  // An unseen contact's name, id (which can embed its design), type, live
  // hex, facing and per-type state are not the viewer's to know; only the
  // hex it is drawn at is.
  const visibleToViewer = isTokenVisibleToViewer(token);
  const parts = [
    `Isometric token ${visibleToViewer ? token.name : 'Unknown contact'}`,
    visibleToViewer ? `id ${token.unitId}` : '',
    visibleToViewer ? `type ${token.unitType}` : '',
    `map position ${formatHexKey(displayPosition)}`,
    visibleToViewer ? `source position ${formatHexKey(token.position)}` : '',
    visibleToViewer ? `facing ${token.facing}` : '',
    ...(visibleToViewer ? formatIsometricSceneTokenTypeParts(token) : []),
    token.fogStatus && token.fogStatus !== 'visible'
      ? `visibility ${token.fogStatus}`
      : '',
    combatProjectionValidTarget === undefined
      ? ''
      : `combat projection target ${combatProjectionValidTarget ? 'valid' : 'blocked'}`,
    foregroundBoost ? 'foreground readability boost' : '',
    occlusionLabel,
  ].filter(Boolean);

  return parts.join('; ');
}

function formatIsometricSceneTokenOcclusionLabel(
  occlusionInfos: readonly IsometricTerrainOcclusionInfo[],
): string {
  if (occlusionInfos.length === 0) return '';
  if (occlusionInfos.length === 1) {
    return `terrain occlusion ${occlusionInfos[0].reason}; camera step ${occlusionInfos[0].rotationStep}`;
  }
  return `terrain occlusions ${occlusionInfos.length} blockers: ${occlusionInfos
    .map((info) => `${info.reason}; camera step ${info.rotationStep}`)
    .join('; ')}`;
}

function formatHexKey(hex: IHexCoordinate): string {
  return `${hex.q},${hex.r}`;
}

function formatIsometricSceneTokenTypeParts(
  token: IUnitToken,
): readonly string[] {
  switch (token.unitType) {
    case TokenUnitType.Vehicle:
      return [
        token.vehicleMotionType ? `motion ${token.vehicleMotionType}` : '',
        token.altitude !== undefined ? `altitude ${token.altitude}` : '',
      ].filter(Boolean);
    case TokenUnitType.Aerospace:
      return [
        `altitude ${token.altitude}`,
        token.velocity !== undefined ? `velocity ${token.velocity}` : '',
      ].filter(Boolean);
    case TokenUnitType.BattleArmor:
      return [
        token.mountedOn ? `mounted on ${token.mountedOn}` : '',
        `troopers ${token.trooperCount}`,
      ].filter(Boolean);
    case TokenUnitType.Infantry:
      return [`troopers ${token.infantryCount}`];
    case TokenUnitType.ProtoMech:
      return [`protos ${token.protoCount}`];
    case TokenUnitType.Mech:
      return [];
  }
}
