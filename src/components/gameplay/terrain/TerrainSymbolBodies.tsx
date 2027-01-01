import React from 'react';

import type { TerrainVisualKey } from '@/utils/terrain/terrainVisualMap';

import type { IBoardDirections } from '../HexMapDisplay/projection';

import { ART_INK, ART_SHADOW, Stone, SymbolBody } from './TerrainArtPrimitives';
import { renderBuildingBody } from './TerrainBuildingArt';
import { RoughBody } from './TerrainSymbolStones';
import {
  FLAT_VIEW,
  HeavyWoodsBody,
  LightWoodsBody,
} from './TerrainSymbolWoods';

/**
 * Illustrated bodies for the natural and paved terrain symbols. Trees live
 * in `TerrainSymbolWoods`, rough stones in `TerrainSymbolStones` and building
 * rooftops in `TerrainBuildingArt`; textures for terrain without a
 * visual key live in `TerrainFeatureTextures`.
 *
 * Detail is sized for hexes drawn 45-80px wide: strokes stay at or above
 * roughly 1 unit of the 200-unit viewBox and shapes read as silhouettes.
 */

// TerrainArtLayer paints the ground colour and GroundTexture the brush marks.
// A fill here would hide both, and any road, under the scenery.
function ClearBody(): React.ReactElement {
  return (
    <SymbolBody clipKey="clear" shape="grass-wash" label="Clear terrain">
      {null}
    </SymbolBody>
  );
}

function ShallowWaterBody(): React.ReactElement {
  return (
    <SymbolBody
      clipKey="shallow-water"
      shape="wave-pattern"
      label="Shallow water terrain"
    >
      {null}
    </SymbolBody>
  );
}

function DeepWaterBody(): React.ReactElement {
  return (
    <SymbolBody
      clipKey="deep-water"
      shape="wave-pattern"
      label="Deep water terrain"
    >
      {null}
    </SymbolBody>
  );
}

const RUBBLE_STONE = { lit: '#c6b79d', dark: '#7f725f' };

function RubbleBody(): React.ReactElement {
  return (
    <SymbolBody clipKey="rubble" shape="debris-chunks" label="Rubble terrain">
      <ellipse cx="100" cy="104" rx="70" ry="54" fill="#8a7f6e" opacity={0.6} />
      <path
        d="M48,58 L92,58 L92,70 L60,70 L60,96 L48,96 Z"
        fill="#b3a58b"
        stroke={ART_INK}
        strokeOpacity={0.55}
        strokeWidth={1.2}
      />
      <path
        d="M60,70 L92,70 L96,76 L64,76 L64,96 L60,96 Z"
        fill={ART_SHADOW}
        opacity={0.35}
      />
      <Stone
        points="104,62 126,56 136,72 118,82 102,76"
        litPoints="104,62 126,56 122,70 108,72"
        {...RUBBLE_STONE}
      />
      <Stone
        points="132,98 154,92 164,112 146,122 130,114"
        litPoints="132,98 154,92 150,108 136,108"
        {...RUBBLE_STONE}
      />
      <Stone
        points="70,108 92,102 102,120 84,132 68,124"
        litPoints="70,108 92,102 90,116 76,118"
        {...RUBBLE_STONE}
      />
      <Stone
        points="40,128 56,124 62,140 46,146"
        litPoints="40,128 56,124 54,136"
        {...RUBBLE_STONE}
      />
      <Stone
        points="108,140 130,136 138,154 116,162 104,154"
        litPoints="108,140 130,136 126,150 112,150"
        {...RUBBLE_STONE}
      />
      <Stone
        points="72,156 88,152 94,168 76,172"
        litPoints="72,156 88,152 86,164"
        {...RUBBLE_STONE}
      />
      <g stroke="#4f4236" strokeWidth={1.3} strokeLinecap="round">
        <line x1="96" y1="94" x2="114" y2="86" />
        <line x1="98" y1="98" x2="112" y2="96" />
        <line x1="140" y1="132" x2="156" y2="142" />
      </g>
      <g fill="#6f6556">
        <circle cx="122" cy="126" r="2" />
        <circle cx="58" cy="112" r="1.6" />
        <circle cx="152" cy="80" r="1.8" />
        <circle cx="96" cy="146" r="1.5" />
        <circle cx="146" cy="166" r="2" />
      </g>
    </SymbolBody>
  );
}

function PavementBody(): React.ReactElement {
  return (
    <SymbolBody
      clipKey="pavement"
      shape="gridded-pattern"
      label="Pavement terrain"
    >
      {null}
    </SymbolBody>
  );
}

/**
 * Per-key symbol body. Each function returns one layout of one symbol, with
 * its trees standing upright for the given camera.
 * Kept inline (not imported from disk) because symbols must live in the
 * same SVG tree as the hexes that reference them.
 */
export const renderSymbolBody: Record<
  TerrainVisualKey,
  (variant?: number, view?: IBoardDirections) => React.ReactElement
> = {
  clear: ClearBody,
  'light-woods': (variant = 0, view = FLAT_VIEW) => (
    <LightWoodsBody variant={variant} view={view} />
  ),
  'heavy-woods': (variant = 0, view = FLAT_VIEW) => (
    <HeavyWoodsBody variant={variant} view={view} />
  ),
  'light-building': (variant = 0) =>
    renderBuildingBody('light-building', variant),
  'medium-building': (variant = 0) =>
    renderBuildingBody('medium-building', variant),
  'heavy-building': (variant = 0) =>
    renderBuildingBody('heavy-building', variant),
  'hardened-building': (variant = 0) =>
    renderBuildingBody('hardened-building', variant),
  'bunker-building': (variant = 0) =>
    renderBuildingBody('bunker-building', variant),
  'shallow-water': ShallowWaterBody,
  'deep-water': DeepWaterBody,
  rough: (variant = 0) => <RoughBody variant={variant} />,
  rubble: RubbleBody,
  pavement: PavementBody,
};
