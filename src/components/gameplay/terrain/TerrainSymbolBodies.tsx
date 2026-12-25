import React from 'react';

import {
  TERRAIN_ART_BASE_FILLS as BASE_FILLS,
  type TerrainVisualKey,
} from '@/utils/terrain/terrainVisualMap';

import {
  ART_INK,
  ART_SHADOW,
  Fir,
  Ground,
  Shrub,
  Stone,
  SymbolBody,
  Tuft,
} from './TerrainArtPrimitives';
import { renderBuildingBody } from './TerrainBuildingArt';

/**
 * Illustrated bodies for the natural and paved terrain symbols. Building
 * rooftops live in `TerrainBuildingArt`; textures for terrain without a
 * visual key live in `TerrainFeatureTextures`.
 *
 * Detail is sized for hexes drawn 45-80px wide: strokes stay at or above
 * roughly 1 unit of the 200-unit viewBox and shapes read as silhouettes.
 */

const GRASS_TUFT = '#6c7748';

function ClearBody(): React.ReactElement {
  return (
    <SymbolBody clipKey="clear" shape="grass-wash" label="Clear terrain">
      <Ground fill={BASE_FILLS.clear} />
      <g opacity={0.55}>
        <ellipse cx="62" cy="70" rx="40" ry="22" fill="#a9b083" />
        <ellipse cx="140" cy="128" rx="46" ry="26" fill="#a9b083" />
        <ellipse cx="128" cy="58" rx="28" ry="14" fill="#8f986a" />
        <ellipse cx="58" cy="146" rx="32" ry="16" fill="#8f986a" />
      </g>
      {[
        [40, 92],
        [88, 46],
        [104, 104],
        [160, 86],
        [76, 168],
        [128, 170],
        [26, 120],
        [174, 140],
      ].map(([x, y]) => (
        <Tuft key={`${x}-${y}`} x={x} y={y} color={GRASS_TUFT} />
      ))}
    </SymbolBody>
  );
}

const LIGHT_FIR = { lit: '#7d8b4f', dark: '#55623a' };
const DARK_FIR = { lit: '#66753f', dark: '#3f4b2b' };

function LightWoodsBody(): React.ReactElement {
  return (
    <SymbolBody
      clipKey="light-woods"
      shape="triangular-canopy"
      label="Light woods terrain"
    >
      <Ground fill={BASE_FILLS['light-woods']} />
      <ellipse cx="100" cy="104" rx="62" ry="40" fill="#879061" opacity={0.6} />
      <Shrub x={150} y={124} r={9} lit="#8a9659" dark="#5f6c3e" />
      <Shrub x={52} y={70} r={8} lit="#8a9659" dark="#5f6c3e" />
      <Fir x={72} y={118} s={30} {...LIGHT_FIR} />
      <Fir x={120} y={80} s={32} {...LIGHT_FIR} />
      <Fir x={108} y={150} s={28} {...LIGHT_FIR} />
      <Fir x={150} y={102} s={22} {...LIGHT_FIR} />
      <Tuft x={40} y={140} color={GRASS_TUFT} />
      <Tuft x={160} y={160} color={GRASS_TUFT} />
    </SymbolBody>
  );
}

const HEAVY_WOODS_TREES: readonly (readonly [number, number, number])[] = [
  [52, 66, 26],
  [96, 50, 28],
  [144, 62, 27],
  [34, 110, 24],
  [76, 98, 30],
  [124, 98, 29],
  [168, 108, 24],
  [56, 146, 28],
  [102, 140, 30],
  [146, 146, 27],
  [86, 182, 24],
  [126, 186, 22],
];

function HeavyWoodsBody(): React.ReactElement {
  return (
    <SymbolBody
      clipKey="heavy-woods"
      shape="triangular-canopy-dense"
      label="Heavy woods terrain"
    >
      <Ground fill={BASE_FILLS['heavy-woods']} />
      <rect width="200" height="200" fill="#4d5835" opacity={0.35} />
      {HEAVY_WOODS_TREES.map(([x, y, s], index) => (
        <Fir
          key={`${x}-${y}`}
          x={x}
          y={y}
          s={s}
          {...(index % 3 === 1 ? LIGHT_FIR : DARK_FIR)}
        />
      ))}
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
      <Ground fill={BASE_FILLS['shallow-water']} />
      <ellipse cx="104" cy="104" rx="64" ry="50" fill="#7a9796" opacity={0.6} />
      <g
        stroke="#d3ddd4"
        strokeWidth={1.8}
        fill="none"
        strokeLinecap="round"
        opacity={0.75}
      >
        <path d="M34,62 q10,-6 20,0 t20,0" />
        <path d="M112,50 q10,-6 20,0 t20,0" />
        <path d="M60,104 q10,-6 20,0 t20,0 t20,0" />
        <path d="M40,148 q10,-6 20,0 t20,0" />
        <path d="M120,144 q10,-6 20,0 t20,0" />
      </g>
      <g stroke="#5f7a7c" strokeWidth={1.2} fill="none" opacity={0.6}>
        <path d="M44,66 q10,-6 20,0" />
        <path d="M82,108 q10,-6 20,0" />
        <path d="M130,148 q10,-6 20,0" />
      </g>
      <g stroke="#5d6a3e" strokeWidth={1.4} strokeLinecap="round">
        <line x1="166" y1="92" x2="163" y2="80" />
        <line x1="170" y1="94" x2="171" y2="80" />
        <line x1="174" y1="92" x2="178" y2="83" />
      </g>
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
      <Ground fill={BASE_FILLS['deep-water']} />
      <ellipse
        cx="100"
        cy="102"
        rx="74"
        ry="62"
        fill="#3f5c69"
        opacity={0.85}
      />
      <ellipse
        cx="104"
        cy="106"
        rx="46"
        ry="36"
        fill="#34505d"
        opacity={0.85}
      />
      <g
        stroke="#a9bec2"
        strokeWidth={2}
        fill="none"
        strokeLinecap="round"
        opacity={0.55}
      >
        <path d="M24,52 q14,-8 28,0 t28,0 t28,0" />
        <path d="M110,78 q14,-8 28,0 t28,0" />
        <path d="M30,104 q14,-8 28,0 t28,0" />
        <path d="M96,128 q14,-8 28,0 t28,0 t28,0" />
        <path d="M40,158 q14,-8 28,0 t28,0" />
      </g>
    </SymbolBody>
  );
}

const ROUGH_STONE = { lit: '#c2b597', dark: '#7d7056' };

function RoughBody(): React.ReactElement {
  return (
    <SymbolBody clipKey="rough" shape="dotted-pattern" label="Rough terrain">
      <Ground fill={BASE_FILLS.rough} />
      <ellipse cx="80" cy="120" rx="50" ry="30" fill="#958a69" opacity={0.5} />
      <Stone
        points="46,64 62,56 74,66 68,80 50,80"
        litPoints="46,64 62,56 66,68 52,74"
        {...ROUGH_STONE}
      />
      <Stone
        points="118,88 140,80 154,94 146,110 124,108"
        litPoints="118,88 140,80 142,94 126,98"
        {...ROUGH_STONE}
      />
      <Stone
        points="70,134 86,128 96,140 86,152 70,148"
        litPoints="70,134 86,128 88,140 76,142"
        {...ROUGH_STONE}
      />
      <Stone
        points="140,146 152,142 160,152 150,160"
        litPoints="140,146 152,142 152,150"
        {...ROUGH_STONE}
      />
      <g fill="#6f6249">
        {[
          [30, 104],
          [96, 46],
          [104, 76],
          [44, 122],
          [168, 74],
          [118, 132],
          [56, 170],
          [102, 172],
          [178, 122],
          [132, 58],
          [26, 84],
          [160, 176],
        ].map(([x, y], index) => (
          <circle key={`${x}-${y}`} cx={x} cy={y} r={1.8 + (index % 3) * 0.7} />
        ))}
      </g>
      <Tuft x={108} y={118} color="#6f6a3f" />
      <Tuft x={34} y={150} color="#6f6a3f" />
    </SymbolBody>
  );
}

const RUBBLE_STONE = { lit: '#c6b79d', dark: '#7f725f' };

function RubbleBody(): React.ReactElement {
  return (
    <SymbolBody clipKey="rubble" shape="debris-chunks" label="Rubble terrain">
      <Ground fill={BASE_FILLS.rubble} />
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

const SLAB = 40;

function PavementBody(): React.ReactElement {
  const rows = [0, 1, 2, 3, 4];
  return (
    <SymbolBody
      clipKey="pavement"
      shape="gridded-pattern"
      label="Pavement terrain"
    >
      <Ground fill={BASE_FILLS.pavement} />
      <g fill="#b3b0a7" opacity={0.7}>
        <rect x="20" y="40" width={SLAB} height={SLAB} />
        <rect x="100" y="80" width={SLAB} height={SLAB} />
        <rect x="40" y="120" width={SLAB} height={SLAB} />
        <rect x="140" y="40" width={SLAB} height={SLAB} />
      </g>
      <g fill="#97948b" opacity={0.6}>
        <rect x="60" y="80" width={SLAB} height={SLAB} />
        <rect x="120" y="120" width={SLAB} height={SLAB} />
      </g>
      <g stroke="#7b786f" strokeWidth={1.6}>
        {rows.map((row) => (
          <line
            key={`h-${row}`}
            x1="0"
            y1={row * SLAB}
            x2="200"
            y2={row * SLAB}
          />
        ))}
        {rows.flatMap((row) =>
          [0, 1, 2, 3, 4, 5].map((col) => {
            const x = col * SLAB + (row % 2 === 0 ? 0 : SLAB / 2);
            return (
              <line
                key={`v-${row}-${col}`}
                x1={x}
                y1={row * SLAB}
                x2={x}
                y2={row * SLAB + SLAB}
              />
            );
          }),
        )}
      </g>
      <g stroke="#c7c4bb" strokeWidth={0.8} opacity={0.8}>
        {rows.map((row) => (
          <line
            key={`hl-${row}`}
            x1="0"
            y1={row * SLAB + 1.6}
            x2="200"
            y2={row * SLAB + 1.6}
          />
        ))}
      </g>
      <path
        d="M118,92 l6,7 l-2,8 l7,6"
        stroke="#6f6c64"
        strokeWidth={0.9}
        fill="none"
      />
      <path
        d="M54,138 l8,4 l3,8"
        stroke="#6f6c64"
        strokeWidth={0.9}
        fill="none"
      />
    </SymbolBody>
  );
}

/**
 * Per-key symbol body. Each function returns the body of one symbol.
 * Kept inline (not imported from disk) because symbols must live in the
 * same SVG tree as the hexes that reference them.
 */
export const renderSymbolBody: Record<
  TerrainVisualKey,
  () => React.ReactElement
> = {
  clear: ClearBody,
  'light-woods': LightWoodsBody,
  'heavy-woods': HeavyWoodsBody,
  'light-building': () => renderBuildingBody('light-building', 0),
  'medium-building': () => renderBuildingBody('medium-building', 0),
  'heavy-building': () => renderBuildingBody('heavy-building', 0),
  'hardened-building': () => renderBuildingBody('hardened-building', 0),
  'shallow-water': ShallowWaterBody,
  'deep-water': DeepWaterBody,
  rough: RoughBody,
  rubble: RubbleBody,
  pavement: PavementBody,
};
