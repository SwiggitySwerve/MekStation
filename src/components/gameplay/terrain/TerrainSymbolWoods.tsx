/**
 * Printed woods: upright trees in seven light and seven heavy layouts.
 *
 * The board turns and leans under the camera, and its symbols go with it.
 * Each tree undoes that for itself, so it keeps its place on the ground and
 * its tip stays up on screen. All of it lives in the shared symbols: a turn
 * redraws them once, not every hex.
 */
import React from 'react';

import {
  mapDirections,
  type IBoardDirections,
} from '../HexMapDisplay/projection';
import {
  ART_INK,
  ART_SHADOW,
  Fir,
  Shrub,
  SymbolBody,
  Tuft,
} from './TerrainArtPrimitives';
import { variantSymbolIdFor } from './TerrainCartography.model';
import {
  HEAVY_WOODS,
  LIGHT_WOODS,
  type Plant,
  type Species,
} from './TerrainSymbolWoodsLayouts';

export const FLAT_VIEW = mapDirections('topDown');

const GRASS_TUFT = '#6c7748';
// Cooler and darker than the woods ground, so printed trees stay distinct
// from it at the 75% opacity of the woods layer.
const LIGHT_FIR = { lit: '#46664f', dark: '#2e493d' };
const DARK_FIR = { lit: '#385646', dark: '#223a33' };
const SPRUCE = { lit: '#3d6153', dark: '#26433b' };
const BROADLEAF = { lit: '#54755a', dark: '#365242' };
// The heavy woods ground is darker, so its round crowns are too.
const DEEP_BROADLEAF = { lit: '#426350', dark: '#29453a' };
const SHRUB = { lit: '#58785c', dark: '#3a5745' };

type Tone = typeof LIGHT_FIR;
interface FigureProps {
  readonly s: number;
  readonly tone: Tone;
}

/** Narrow conifer in three tiers, taller than a fir of the same size. */
function Spruce({ s, tone }: FigureProps): React.ReactElement {
  const tiers = [
    [-0.1, 0.75, 0.42],
    [-0.5, 0.3, 0.33],
    [-0.9, -0.15, 0.23],
  ];
  return (
    <>
      <ellipse
        cx={s * 0.34}
        cy={s * 0.7}
        rx={s * 0.5}
        ry={s * 0.2}
        fill={ART_SHADOW}
        opacity={0.3}
      />
      {tiers.map(([tip, base, half]) => (
        <React.Fragment key={tip}>
          <polygon
            points={`0,${tip * s} ${-half * s},${base * s} ${half * s},${base * s}`}
            fill={tone.dark}
            stroke={ART_INK}
            strokeOpacity={0.5}
            strokeWidth={1.1}
            strokeLinejoin="round"
          />
          <polygon
            points={`0,${tip * s} ${-half * s},${base * s} 0,${base * s}`}
            fill={tone.lit}
          />
        </React.Fragment>
      ))}
    </>
  );
}

/** Round-crowned tree on a short trunk. */
function Broadleaf({ s, tone }: FigureProps): React.ReactElement {
  return (
    <>
      <ellipse
        cx={s * 0.36}
        cy={s * 0.62}
        rx={s * 0.6}
        ry={s * 0.24}
        fill={ART_SHADOW}
        opacity={0.3}
      />
      <path
        d={`M0,${s * 0.2}V${s * 0.68}`}
        stroke="#4a4334"
        strokeWidth={s * 0.15}
      />
      <path
        d={`M${-s * 0.52},${s * 0.12}a${s * 0.3},${s * 0.3} 0 0 1 ${s * 0.12},${-s * 0.42}a${s * 0.36},${s * 0.36} 0 0 1 ${s * 0.7},${-s * 0.06}a${s * 0.3},${s * 0.3} 0 0 1 ${s * 0.2},${s * 0.5}q${-s * 0.5},${s * 0.34} ${-s * 1.02},${-s * 0.02}Z`}
        fill={tone.dark}
        stroke={ART_INK}
        strokeOpacity={0.5}
        strokeWidth={1.1}
      />
      <circle cx={-s * 0.24} cy={-s * 0.02} r={s * 0.23} fill={tone.lit} />
      <circle cx={-s * 0.02} cy={-s * 0.32} r={s * 0.26} fill={tone.lit} />
    </>
  );
}

/** Half width and half height of each figure, as a share of its size. */
const EXTENT: Readonly<Record<Species, readonly [number, number]>> = {
  fir: [0.6, 0.7],
  spruce: [0.42, 0.9],
  leaf: [0.56, 0.68],
  shrub: [1, 1],
  tuft: [1, 1],
};

function figure(
  species: Species,
  s: number,
  tone: Tone,
  crown: Tone,
): React.ReactElement {
  switch (species) {
    case 'fir':
      return <Fir x={0} y={s * 0.3} s={s} {...tone} />;
    case 'spruce':
      return <Spruce s={s} tone={tone} />;
    case 'leaf':
      return <Broadleaf s={s} tone={crown} />;
    case 'shrub':
      return <Shrub x={0} y={0} r={s} {...SHRUB} />;
    case 'tuft':
      return <Tuft x={0} y={3} color={GRASS_TUFT} />;
  }
}

/** Outward directions of the hex sides, and the room they leave. */
const HEX_SIDES = [30, 90, 150, 210, 270, 330].map((degrees) => {
  const angle = (degrees * Math.PI) / 180;
  return { x: Math.cos(angle), y: Math.sin(angle) };
});
const HEX_ROOM = 86.6;

/** Fixed precision, so server and browser trig print the same markup. */
function round(value: number): number {
  return Math.round(value * 1000) / 1000 + 0;
}

/**
 * Stands a plant up for the camera, sliding it in from the hex side when its
 * tip would cross it.
 */
function standingTransform(
  [species, x, y, size]: Plant,
  view: IBoardDirections,
): string {
  const right = view.project({ x: 1, y: 0 });
  const down = view.project({ x: 0, y: 1 });
  const scale = right.x * down.y - down.x * right.y;
  // Board steps that move one unit right, and one unit down, on screen.
  const a = down.y / scale;
  const b = -right.y / scale;
  const c = -down.x / scale;
  const d = right.x / scale;
  const [halfWidth, halfHeight] = EXTENT[species].map((share) => share * size);
  const outline = [
    [0, -halfHeight],
    [-halfWidth, halfHeight],
    [halfWidth, halfHeight],
  ].map(([u, v]) => ({ x: a * u + c * v, y: b * u + d * v }));
  let atX = x - 100;
  let atY = y - 100;
  // Moving off one side can touch the next; a second pass settles corners.
  for (const side of [...HEX_SIDES, ...HEX_SIDES]) {
    const reach = Math.max(
      ...outline.map((p) => (atX + p.x) * side.x + (atY + p.y) * side.y),
    );
    const over = Math.max(0, reach - HEX_ROOM);
    atX -= over * side.x;
    atY -= over * side.y;
  }
  return `matrix(${[a, b, c, d, atX + 100, atY + 100].map(round).join(' ')})`;
}

const GROUND_PLANTS: ReadonlySet<Species> = new Set(['shrub', 'tuft']);

/** The plants of one hex, farthest from the camera first. */
function Plants({
  plants,
  view,
  tones,
  crown,
}: {
  readonly plants: readonly Plant[];
  readonly view: IBoardDirections;
  readonly tones: readonly Tone[];
  /** Tone of the round-crowned trees. */
  readonly crown: Tone;
}): React.ReactElement {
  const drawn = plants
    .map((plant, index) => {
      const [, x, y] = plant;
      return { plant, index, depth: view.project({ x, y }).y };
    })
    .sort((one, other) => one.depth - other.depth);
  return (
    <>
      {drawn.map(({ plant, index }) => (
        <g
          key={index}
          transform={standingTransform(plant, view)}
          data-tree={GROUND_PLANTS.has(plant[0]) ? undefined : plant[0]}
        >
          {figure(plant[0], plant[3], tones[index % tones.length], crown)}
        </g>
      ))}
    </>
  );
}

export function LightWoodsBody({
  variant,
  view,
}: {
  readonly variant: number;
  readonly view: IBoardDirections;
}): React.ReactElement {
  const { clearing, plants } = LIGHT_WOODS[variant];
  const [x, y, rx, ry, turn] = clearing;
  return (
    <SymbolBody
      clipKey={variantSymbolIdFor('light-woods', variant)}
      shape="triangular-canopy"
      label="Light woods terrain"
    >
      <ellipse
        rx={rx}
        ry={ry}
        fill="#879061"
        opacity={0.6}
        transform={`translate(${x} ${y}) rotate(${turn})`}
      />
      <Plants
        plants={plants}
        view={view}
        tones={[LIGHT_FIR]}
        crown={BROADLEAF}
      />
    </SymbolBody>
  );
}

export function HeavyWoodsBody({
  variant,
  view,
}: {
  readonly variant: number;
  readonly view: IBoardDirections;
}): React.ReactElement {
  return (
    <SymbolBody
      clipKey={variantSymbolIdFor('heavy-woods', variant)}
      shape="triangular-canopy-dense"
      label="Heavy woods terrain"
    >
      <Plants
        plants={HEAVY_WOODS[variant]}
        view={view}
        tones={[DARK_FIR, SPRUCE, LIGHT_FIR]}
        crown={DEEP_BROADLEAF}
      />
    </SymbolBody>
  );
}
