/**
 * Terrain Symbol Defs
 *
 * Inlines every terrain asset as an SVG `<symbol>` so each asset loads
 * once per page and is referenced by every hex via `<use href="#...">`.
 *
 * Every symbol uses a 200x200 viewBox.
 *
 * Shape signatures (spec "Accessibility Shape Signatures"):
 * - Woods: triangular fir canopies (light = sparse, heavy = dense)
 * - Buildings: rectangular rooftop outlines with cast shadows
 * - Water: wave pattern (shallow = sparse, deep = dense)
 * - Rough: dotted pattern with faceted stones
 * - Pavement: gridded slab joints
 * - Rubble: angular debris chunks
 * - Clear: grass wash with tufts
 */

import React from 'react';

import { TERRAIN_VISUAL_KEYS } from '@/utils/terrain/terrainVisualMap';

import { mapDirections } from '../HexMapDisplay/projection';
import { IsometricHeading } from '../HexMapDisplay/TabletopContext';
import { GroundPatterns } from './GroundPatterns';
import {
  variantCountFor,
  variantSymbolIdFor,
} from './TerrainCartography.model';
import { TerrainFeatureTextureDefs } from './TerrainFeatureTextures';
import { renderSymbolBody } from './TerrainSymbolBodies';
import { FLAT_VIEW } from './TerrainSymbolWoods';

const SYMBOLS = TERRAIN_VISUAL_KEYS.flatMap((key) =>
  Array.from({ length: variantCountFor(key) }, (_, variant) => ({
    key,
    variant,
  })),
);

/**
 * Emits one `<symbol>` per known visual key into a parent SVG tree,
 * plus the extra building, woods and rough layouts and feature textures.
 *
 * Consumers render this once inside the hex map `<svg>`; downstream
 * hexes reference symbols via `<use href="#terrain-<key>">`. The
 * published `terrain-<key>` ids are stable for every visual key.
 */
export const TerrainSymbolDefs = React.memo(
  function TerrainSymbolDefs(): React.ReactElement {
    const heading = React.useContext(IsometricHeading);
    const view =
      heading === null ? FLAT_VIEW : mapDirections('isometric2d', heading);
    return (
      <>
        <GroundPatterns />
        {SYMBOLS.map(({ key, variant }) => (
          <symbol
            key={`${key}-v${variant}`}
            id={variantSymbolIdFor(key, variant)}
            viewBox="0 0 200 200"
            data-testid={
              variant === 0
                ? `terrain-symbol-${key}`
                : `terrain-symbol-${key}-v${variant}`
            }
          >
            {renderSymbolBody[key](variant, view)}
          </symbol>
        ))}
        <TerrainFeatureTextureDefs />
      </>
    );
  },
);
