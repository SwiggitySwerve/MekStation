/**
 * What the Tabletop writes on its tiles and tokens and the 3D ground and
 * figures cannot show: how deep water is and how high an aircraft flies.
 */
import React from 'react';

import type { IHexTerrain, IUnitToken } from '@/types/gameplay';

import { terrainCodeNeedsInscription } from '@/components/gameplay/terrain/TerrainCartography.model';
import { TerrainType, TokenUnitType } from '@/types/gameplay';
import { coordToKey } from '@/utils/gameplay/hexMath';

import { isTokenVisibleToViewer } from '../fogVisibility';
import {
  AerospaceAltitudeBadge,
  VehicleAltitudeBadge,
} from '../UnitToken/AltitudeBadge';
import {
  TABLETOP_INSCRIPTION_DY,
  TERRAIN_INSCRIPTION,
  TerrainBadge,
} from './HexCell.terrainBadges';
import {
  overlayGroundPoint,
  overlayHexCenter,
  useOverlayTabletopProjection,
} from './Overlays.tabletopAnchor';
import { useHexPlaces, useTabletopScale } from './TabletopContext';

const CENTRE = { x: 0, y: 0 };
/** Seven map units high, a depth would be unreadable on a whole map in 3D. */
const DEPTH_MIN_PIXELS = 11;
/** At three times its size the text still fits into its hex. */
const DEPTH_MAX_GROWTH = 3;
/**
 * How far the middle of the text lies from the middle of the hex: below it on
 * the Tabletop. Here it goes as far above, as the near bank hides that part of
 * water that lies deep.
 */
const DEPTH_MIDDLE = TABLETOP_INSCRIPTION_DY + TERRAIN_INSCRIPTION.height / 2;

/** The written depth of each water hex whose colour does not tell it. */
function WaterDepths({
  hexTerrain,
}: {
  readonly hexTerrain: readonly IHexTerrain[];
}): React.ReactElement {
  const projection = useOverlayTabletopProjection();
  const scale = useTabletopScale();
  const growth = Math.min(
    DEPTH_MAX_GROWTH,
    Math.max(1, DEPTH_MIN_PIXELS / (TERRAIN_INSCRIPTION.fontSize * scale)),
  );
  const deep = React.useMemo(
    () =>
      hexTerrain.filter(
        ({ features }) =>
          features.some(({ type }) => type === TerrainType.Water) &&
          terrainCodeNeedsInscription(features),
      ),
    [hexTerrain],
  );
  return (
    <>
      {deep.map(({ coordinate, features }) => {
        const { x, y } = overlayHexCenter(projection, coordinate);
        return (
          <g
            key={coordToKey(coordinate)}
            transform={`translate(${x} ${y - DEPTH_MIDDLE}) scale(${growth})`}
          >
            <TerrainBadge
              x={0}
              y={-DEPTH_MIDDLE}
              hex={coordinate}
              terrainFeatures={features}
              projectionMode="tabletop"
            />
          </g>
        );
      })}
    </>
  );
}

/** The height of each aircraft the viewer sees; of a contact it is unknown. */
function Altitudes({
  tokens,
}: {
  readonly tokens: readonly IUnitToken[];
}): React.ReactElement {
  const projection = useOverlayTabletopProjection();
  const scale = useTabletopScale();
  const places = useHexPlaces();
  return (
    <>
      {tokens.filter(isTokenVisibleToViewer).map((token) => {
        const place = places.get(token.unitId);
        const { x, y } = overlayGroundPoint(
          projection,
          token.position,
          place ?? CENTRE,
        );
        const badge =
          token.unitType === TokenUnitType.Aerospace ? (
            <AerospaceAltitudeBadge
              altitude={token.altitude}
              facing={token.facing}
              rotationStep={projection?.rotationStep ?? 0}
              scale={scale * (place?.scale ?? 1)}
            />
          ) : token.unitType === TokenUnitType.Vehicle ? (
            <VehicleAltitudeBadge
              altitude={token.altitude}
              vehicleMotionType={token.vehicleMotionType}
            />
          ) : null;
        return (
          badge && (
            <g
              key={token.unitId}
              transform={`translate(${x} ${y}) scale(${place?.scale ?? 1})`}
            >
              {badge}
            </g>
          )
        );
      })}
    </>
  );
}

export function OrbitReadings({
  hexTerrain = [],
  tokens,
}: {
  readonly hexTerrain?: readonly IHexTerrain[];
  readonly tokens: readonly IUnitToken[];
}): React.ReactElement {
  return (
    <g data-testid="orbit-readings" pointerEvents="none">
      <WaterDepths hexTerrain={hexTerrain} />
      <Altitudes tokens={tokens} />
    </g>
  );
}
