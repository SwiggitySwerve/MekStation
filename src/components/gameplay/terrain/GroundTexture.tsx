/**
 * Ground detail follows the board, under the road, scenery and tactical marks.
 * @spec docs/features/playing-a-battle.md
 */
import React from 'react';

import {
  type IHexCoordinate,
  type IHexTerrain,
  TerrainType,
} from '@/types/gameplay';
import { coordToKey, hexNeighbors } from '@/utils/gameplay/hexMath';

import {
  formatSvgCoordinate,
  hexPath,
  hexToPixel,
} from '../HexMapDisplay/renderHelpers';
import { createSceneryRandom } from '../tabletop/sceneryRandom';
import {
  tabletopDirectionForEdge,
  tabletopHexVertex,
  tabletopShoreEdges,
} from '../tabletop/TabletopTile.model';
import {
  surfaceKindFor,
  tabletopSurfaceFor,
  type TabletopSurfaceKind,
} from '../tabletop/TabletopTile.surface';
import { terrainInk } from '../tabletop/terrainInk';
import { groundPaint } from './GroundPatterns';

interface IGroundTextureProps {
  readonly hex: IHexCoordinate;
  readonly terrainLookup: ReadonlyMap<string, IHexTerrain>;
  readonly kind: TabletopSurfaceKind;
  /** Tabletop cells translate to their centre before painting the tile. */
  readonly local?: boolean;
}

interface ITransition {
  readonly kind: TabletopSurfaceKind;
  readonly fill: string;
  readonly edges: number[];
}

/** Masonry ends in a clean line. Loose ground neither covers it nor
 * takes its colour. */
function isHardBlock(
  kind: TabletopSurfaceKind,
  row: IHexTerrain | undefined,
): boolean {
  return (
    kind === 'pavement' ||
    kind === 'industrial' ||
    hasFeature(row, TerrainType.Building)
  );
}

function hasFeature(row: IHexTerrain | undefined, type: TerrainType): boolean {
  return row?.features.some((feature) => feature.type === type) ?? false;
}

/** Sorts the borders of a dry hex: banks above water, frozen or open, and
 * level borders where two loose materials mix, batched by material. */
function dryEdges({ kind, hex, terrainLookup, local }: IGroundTextureProps): {
  readonly banks: readonly number[];
  readonly transitions: readonly ITransition[];
} {
  const own = terrainLookup.get(coordToKey(hex));
  const mixes = !isHardBlock(kind, own) && !hasFeature(own, TerrainType.Water);
  const neighbours = hexNeighbors(hex);
  const banks: number[] = [];
  const transitions = new Map<string, ITransition>();
  for (let edge = 0; edge < 6; edge++) {
    const row = terrainLookup.get(
      coordToKey(neighbours[tabletopDirectionForEdge(edge)]),
    );
    if (!row) continue;
    const { kind: adjacent, fill } = surfaceKindFor(row.features);
    if (adjacent === kind) continue;
    if (hasFeature(row, TerrainType.Water)) {
      banks.push(edge);
    } else if (
      mixes &&
      !isHardBlock(adjacent, row) &&
      row.elevation === (own?.elevation ?? 0)
    ) {
      const batch = transitions.get(fill);
      if (batch) batch.edges.push(edge);
      else
        transitions.set(fill, {
          kind: adjacent,
          // Tabletop fills already carry relief. The flat map washes it on
          // after this layer, so there it would count twice.
          fill: local ? tabletopSurfaceFor(row.coordinate, row).fill : fill,
          edges: [edge],
        });
    }
  }
  return { banks, transitions: Array.from(transitions.values()) };
}

/** How far each layer of the neighbour's ground reaches in, as a share of the
 * way to the centre. Stacked at the border they cover half, and the hex across
 * it does the same, so the two sides meet at one colour. */
const DRIFTS: readonly (readonly [near: number, far: number])[] = [
  [0.17, 0.36],
  [0.1, 0.22],
  [0.03, 0.12],
];
const DRIFT_OPACITY = 0.2;
const DRIFT_MARKS_OPACITY = 0.5;

/** An uneven drift along each edge, in board space so its brush marks line up
 * with the same plate next door. It closes to nothing at a corner unless the
 * same material continues around it. */
function driftPath(
  hex: IHexCoordinate,
  edges: readonly number[],
  layer: number,
): string {
  const centre = hexToPixel(hex);
  const [near, far] = DRIFTS[layer];
  return edges
    .map((edge) => {
      const a = tabletopHexVertex(edge);
      const b = tabletopHexVertex(edge + 1);
      const rng = createSceneryRandom(hex.q, hex.r, 40 + edge * 3 + layer);
      const at = (t: number, inset: number) => ({
        x: centre.x + (a.x + (b.x - a.x) * t) * (1 - inset),
        y: centre.y + (a.y + (b.y - a.y) * t) * (1 - inset),
      });
      const text = ({ x, y }: { x: number; y: number }) =>
        `${formatSvgCoordinate(x)},${formatSvgCoordinate(y)}`;
      const corner = (next: number) =>
        edges.includes((next + 6) % 6) ? (near + far) / 2 : 0;
      const bends = [0.86, 0.68, 0.5, 0.32, 0.14].map((t) =>
        at(t + rng.range(-0.06, 0.06), rng.range(near, far)),
      );
      const end = at(0, corner(edge - 1));
      const curve = bends.map((bend, i) => {
        const next = bends[i + 1];
        const to = next
          ? { x: (bend.x + next.x) / 2, y: (bend.y + next.y) / 2 }
          : end;
        return `Q${text(bend)} ${text(to)}`;
      });
      const start = at(1, corner(edge + 1));
      return `M${text(at(0, 0))}L${text(at(1, 0))}L${text(start)}${curve.join('')}Z`;
    })
    .join('');
}

function GroundTransition({
  hex,
  transition: { kind, fill, edges },
}: {
  readonly hex: IHexCoordinate;
  readonly transition: ITransition;
}): React.ReactElement {
  return (
    <>
      {DRIFTS.map((_, layer) => (
        <path
          key={layer}
          data-ground-edge="fringe"
          d={driftPath(hex, edges, layer)}
          fill={fill}
          opacity={DRIFT_OPACITY}
        />
      ))}
      <path
        data-ground-edge="fringe-marks"
        d={driftPath(hex, edges, 0)}
        fill={groundPaint(kind)}
        opacity={DRIFT_MARKS_OPACITY}
      />
    </>
  );
}

/** Scalloped shoreline bands sit inside the material they belong to. The shape is
 * fixed to the edge as the board turns and never covers an adjacent hex. */
function shorelinePath(hex: IHexCoordinate, edges: readonly number[]): string {
  return edges
    .map((edge) => {
      const a = tabletopHexVertex(edge);
      const b = tabletopHexVertex(edge + 1);
      const rng = createSceneryRandom(hex.q, hex.r, edge + 17);
      const point = (t: number, inset = 0) => {
        const scale = 1 - inset;
        const x = (a.x + (b.x - a.x) * t) * scale;
        const y = (a.y + (b.y - a.y) * t) * scale;
        return `${formatSvgCoordinate(x)},${formatSvgCoordinate(y)}`;
      };
      return [
        `M${point(0)}L${point(1)}`,
        `Q${point(0.93, rng.range(0.06, 0.22))} ${point(0.69, 0.08)}`,
        `Q${point(0.57, 0.035)} ${point(0.46, 0.09)}`,
        `Q${point(0.3, rng.range(0.09, 0.23))} ${point(0.2, 0.07)}`,
        `Q${point(0.09, 0.035)} ${point(0)}Z`,
      ].join('');
    })
    .join('');
}

export function GroundTexture(props: IGroundTextureProps): React.ReactElement {
  const { hex, kind, terrainLookup, local } = props;
  const { x, y } = hexToPixel(hex);
  const wet = kind === 'shallowWater' || kind === 'deepWater';
  const { banks, transitions } = wet
    ? { banks: tabletopShoreEdges(hex, terrainLookup), transitions: [] }
    : dryEdges(props);
  const ink = terrainInk[kind];
  return (
    <g pointerEvents="none" aria-hidden="true">
      <g transform={local ? `translate(${-x} ${-y})` : undefined}>
        <path d={hexPath(x, y)} fill={groundPaint(kind)} />
        {transitions.map((transition) => (
          <GroundTransition
            key={transition.fill}
            hex={hex}
            transition={transition}
          />
        ))}
      </g>
      {banks.length > 0 && (
        <path
          data-ground-edge={wet ? 'shore' : 'bank'}
          d={shorelinePath(hex, banks)}
          transform={local ? undefined : `translate(${x} ${y})`}
          fill={wet ? ink.light : ink.dark}
          opacity={wet ? 0.45 : 0.16}
        />
      )}
    </g>
  );
}
