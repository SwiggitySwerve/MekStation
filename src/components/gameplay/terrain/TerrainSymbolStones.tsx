/**
 * Printed rough ground: seven scatters of boulders and pebbles. Stones lie
 * on the ground, so they turn with it, unlike the standing trees.
 */
import React from 'react';

import { Stone, SymbolBody, Tuft } from './TerrainArtPrimitives';
import { variantSymbolIdFor } from './TerrainCartography.model';

const ROUGH_STONE = { lit: '#c2b597', dark: '#7d7056' };
const PEBBLE = '#6f6249';
const DRY_GRASS = '#6f6a3f';

type Point = readonly [x: number, y: number];

/** Boulder outlines one unit in radius, each with its north-west facet. */
const OUTLINES: readonly {
  readonly edge: readonly Point[];
  readonly lit: readonly Point[];
}[] = [
  {
    edge: [
      [-1, 0],
      [-0.1, -0.7],
      [0.8, -0.2],
      [0.5, 0.7],
      [-0.7, 0.7],
    ],
    lit: [
      [-1, 0],
      [-0.1, -0.7],
      [0.2, 0.1],
      [-0.6, 0.4],
    ],
  },
  {
    edge: [
      [-0.9, -0.3],
      [0.2, -0.8],
      [1, 0],
      [0.6, 0.8],
      [-0.6, 0.7],
    ],
    lit: [
      [-0.9, -0.3],
      [0.2, -0.8],
      [0.4, 0],
      [-0.4, 0.2],
    ],
  },
  {
    edge: [
      [-0.8, 0.1],
      [-0.4, -0.8],
      [0.6, -0.7],
      [0.9, 0.3],
      [0, 0.8],
    ],
    lit: [
      [-0.8, 0.1],
      [-0.4, -0.8],
      [0.6, -0.7],
      [0.1, 0],
    ],
  },
  {
    edge: [
      [-1, 0.2],
      [-0.5, -0.5],
      [0.5, -0.6],
      [1, 0.1],
      [0.3, 0.6],
    ],
    lit: [
      [-1, 0.2],
      [-0.5, -0.5],
      [0.5, -0.6],
      [0, 0.1],
    ],
  },
];

interface RoughLayout {
  /** Worn patch under the largest group: centre, radii and turn. */
  readonly patch: readonly [number, number, number, number, number];
  /** Outline, centre and radius. */
  readonly stones: readonly (readonly [number, number, number, number])[];
  /** Centre and radius. */
  readonly pebbles: readonly (readonly [number, number, number])[];
  readonly grass: readonly Point[];
}

const ROUGH: readonly RoughLayout[] = [
  {
    patch: [80, 120, 50, 28, 0],
    stones: [
      [0, 60, 70, 15],
      [1, 136, 94, 19],
      [2, 82, 140, 15],
      [3, 150, 152, 10],
    ],
    pebbles: [
      [141, 64, 1.9],
      [163, 93, 2.5],
      [90, 121, 2.2],
      [124, 122, 3.1],
      [60, 115, 3],
      [128, 57, 2.1],
      [161, 74, 3.3],
      [120, 74, 2],
      [33, 120, 2.9],
    ],
    grass: [
      [108, 118],
      [34, 142],
    ],
  },
  {
    patch: [122, 86, 46, 30, 20],
    stones: [
      [2, 116, 78, 24],
      [0, 144, 92, 13],
      [3, 98, 102, 9],
      [1, 62, 140, 12],
    ],
    pebbles: [
      [166, 74, 3.2],
      [144, 123, 2.1],
      [135, 52, 3],
      [136, 108, 2.5],
      [124, 135, 3.4],
      [99, 54, 2.1],
      [78, 125, 3.2],
      [169, 100, 2.3],
      [162, 115, 1.8],
      [87, 67, 1.8],
      [76, 101, 3.3],
      [152, 62, 2.6],
      [70, 165, 3],
      [144, 63, 2.6],
    ],
    grass: [
      [86, 62],
      [128, 150],
    ],
  },
  {
    patch: [70, 92, 40, 32, -30],
    stones: [
      [1, 58, 88, 16],
      [3, 82, 76, 13],
      [0, 76, 106, 18],
      [2, 140, 130, 9],
      [1, 128, 54, 8],
    ],
    pebbles: [
      [105, 70, 3.4],
      [117, 65, 3.3],
      [119, 77, 2.7],
      [149, 159, 2.1],
      [37, 95, 3.1],
      [107, 62, 2.1],
      [61, 57, 2.9],
      [116, 43, 3.2],
      [146, 43, 3],
      [114, 136, 1.7],
      [55, 123, 2.6],
      [48, 114, 1.7],
      [119, 113, 2.3],
    ],
    grass: [
      [116, 106],
      [92, 158],
    ],
  },
  {
    patch: [110, 132, 54, 24, -12],
    stones: [
      [3, 96, 136, 22],
      [2, 132, 126, 14],
      [0, 68, 74, 10],
    ],
    pebbles: [
      [120, 110, 3.2],
      [76, 115, 2.5],
      [133, 149, 3.3],
      [67, 53, 3.3],
      [70, 147, 3.3],
      [82, 107, 2],
      [41, 72, 2.2],
      [62, 93, 3.3],
      [62, 160, 3.3],
      [57, 133, 3.4],
      [98, 60, 2.3],
      [121, 162, 2.9],
    ],
    grass: [
      [142, 82],
      [52, 116],
    ],
  },
  {
    patch: [96, 98, 36, 44, 40],
    stones: [
      [0, 74, 60, 11],
      [2, 94, 84, 14],
      [1, 112, 108, 17],
      [3, 136, 132, 12],
      [0, 58, 132, 8],
    ],
    pebbles: [
      [132, 67, 3.3],
      [58, 115, 2.9],
      [172, 73, 3.4],
      [76, 135, 2.3],
      [171, 116, 1.8],
      [134, 84, 2],
      [63, 36, 2],
      [73, 126, 1.8],
      [43, 130, 1.6],
      [96, 131, 2.5],
      [64, 81, 3.4],
    ],
    grass: [
      [138, 78],
      [88, 142],
    ],
  },
  {
    patch: [134, 110, 36, 34, 0],
    stones: [
      [1, 140, 112, 23],
      [2, 112, 132, 11],
      [3, 70, 62, 17],
      [0, 54, 112, 9],
      [2, 124, 68, 8],
    ],
    pebbles: [
      [133, 150, 3],
      [96, 125, 3.1],
      [144, 151, 2],
      [140, 142, 3.1],
      [124, 44, 2.8],
      [68, 122, 2.5],
      [89, 118, 2.9],
      [125, 34, 2.4],
      [64, 96, 2.9],
      [45, 83, 1.7],
    ],
    grass: [
      [92, 96],
      [78, 154],
    ],
  },
  {
    patch: [76, 72, 44, 26, 14],
    stones: [
      [0, 84, 68, 20],
      [3, 54, 84, 11],
      [1, 150, 88, 12],
      [2, 104, 148, 16],
      [3, 128, 156, 9],
    ],
    pebbles: [
      [139, 110, 1.9],
      [94, 117, 1.6],
      [100, 122, 2.1],
      [71, 92, 3.3],
      [41, 98, 1.9],
      [34, 125, 2],
      [62, 132, 1.8],
      [52, 150, 3.2],
      [150, 128, 2.2],
    ],
    grass: [
      [118, 104],
      [62, 126],
    ],
  },
];

function outline(
  points: readonly Point[],
  x: number,
  y: number,
  radius: number,
): string {
  const at = (value: number): number => Math.round(value * 10) / 10;
  return points
    .map(([px, py]) => `${at(x + px * radius)},${at(y + py * radius)}`)
    .join(' ');
}

export function RoughBody({
  variant,
}: {
  readonly variant: number;
}): React.ReactElement {
  const { patch, stones, pebbles, grass } = ROUGH[variant];
  const [x, y, rx, ry, turn] = patch;
  return (
    <SymbolBody
      clipKey={variantSymbolIdFor('rough', variant)}
      shape="dotted-pattern"
      label="Rough terrain"
    >
      <ellipse
        rx={rx}
        ry={ry}
        fill="#958a69"
        opacity={0.5}
        transform={`translate(${x} ${y}) rotate(${turn})`}
      />
      {stones.map(([shape, sx, sy, radius]) => (
        <Stone
          key={`${sx}-${sy}`}
          points={outline(OUTLINES[shape].edge, sx, sy, radius)}
          litPoints={outline(OUTLINES[shape].lit, sx, sy, radius)}
          {...ROUGH_STONE}
        />
      ))}
      <g fill={PEBBLE}>
        {pebbles.map(([px, py, radius]) => (
          <circle key={`${px}-${py}`} cx={px} cy={py} r={radius} />
        ))}
      </g>
      {grass.map(([gx, gy]) => (
        <Tuft key={`${gx}-${gy}`} x={gx} y={gy} color={DRY_GRASS} />
      ))}
    </SymbolBody>
  );
}
