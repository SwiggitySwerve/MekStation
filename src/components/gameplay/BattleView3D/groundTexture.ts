/** One top-down image for all Orbit terrain. Each texel has a single
 * owner and samples the same world coordinates on either side of an edge.
 * @spec docs/features/playing-a-battle.md
 */
import { coordToKey, hexNeighbors } from '@/utils/gameplay/hexMath';

import type { IBoard3D, IBoardHex3D } from './battleView3d.model';

import { tabletopChannels } from '../tabletop/tabletopColor';
import { tabletopDirectionForEdge } from '../tabletop/TabletopTile.model';
import { isHardBlock } from '../tabletop/TabletopTile.surface';
import { terrainInk } from '../tabletop/terrainInk';
import { terrainLevel } from './battleView3d.model';
import { pigment, wash } from './groundPigment';

const APOTHEM = Math.sqrt(3) / 2;
const TEXELS_PER_RADIUS = 36;

export interface IGroundTexture {
  readonly data: Uint8Array;
  readonly width: number;
  readonly height: number;
  readonly scale: number;
  readonly x: number;
  readonly z: number;
}

// Snap the image origin to the sample lattice. Expanding the play area then
// leaves the paint at an existing world point untouched at the same scale.
function blank(board: IBoard3D, limit: number, detail: number): IGroundTexture {
  let west = 0,
    east = 0,
    north = 0,
    south = 0;
  for (const {
    world: { x, z },
  } of board.hexes) {
    west = Math.min(west, x - 1);
    east = Math.max(east, x + 1);
    north = Math.min(north, z - APOTHEM);
    south = Math.max(south, z + APOTHEM);
  }
  const scale = Math.min(
    detail,
    (limit - 4) / Math.max(east - west, south - north),
  );
  const left = Math.floor(west * scale) - 1;
  const top = Math.floor(north * scale) - 1;
  const width = Math.ceil(east * scale) - left + 1;
  const height = Math.ceil(south * scale) - top + 1;
  const data = new Uint8Array(width * height * 4);
  return { data, width, height, scale, x: left / scale, z: top / scale };
}

function pigments({ surface }: IBoardHex3D) {
  return {
    kind: surface.kind,
    base: tabletopChannels(surface.fill),
    light: tabletopChannels(terrainInk[surface.kind].light),
    dark: tabletopChannels(terrainInk[surface.kind].dark),
  };
}

// Edges start at the east corner, clockwise in x/z.
function facing(x: number, z: number, sloped: boolean): number {
  if (!sloped) return z > 0 ? 1 : 4;
  if (x > 0) return z > 0 ? 0 : 5;
  return z > 0 ? 2 : 3;
}

// Opposed edges use opposite signs of one world-space offset. A drift can
// reach across a painted line without erasing the center of either hex.
function coverage(
  edge: number,
  distance: number,
  patch: number,
  grain: number,
) {
  const offset = (edge < 3 ? 1 : -1) * (0.135 * patch + 0.055 * grain);
  const weight = Math.max(0, Math.min(1, 0.5 + (offset - distance) * 3.2));
  return weight * weight * (3 - 2 * weight);
}

/** Scans just the interior of this prism. A half-open span covers shared
 * boundaries exactly once, including when the hex is far from the origin. */
function eachRow(
  image: IGroundTexture,
  { world }: IBoardHex3D,
  paint: (row: number, start: number, end: number) => void,
): void {
  const { scale } = image;
  const cx = (world.x - image.x) * scale;
  const cz = (world.z - image.z) * scale;
  const last = Math.ceil(cz + APOTHEM * scale - 0.5);
  for (let j = Math.ceil(cz - APOTHEM * scale - 0.5); j < last; j++) {
    const dz = image.z + (j + 0.5) / scale - world.z;
    const half = (1 - Math.abs(dz) / Math.sqrt(3)) * scale;
    paint(j, Math.ceil(cx - half - 0.5), Math.ceil(cx + half - 0.5));
  }
}

function paintHex(
  image: IGroundTexture,
  board: IBoard3D,
  hex: IBoardHex3D,
): void {
  const { surface, world } = hex;
  const local = pigments(hex);
  const hard = isHardBlock(surface.kind, hex.terrain);
  const adjacent = hexNeighbors(hex.coordinate);
  const edges = adjacent.map((_, i) => {
    const cell = board.byKey.get(
      coordToKey(adjacent[tabletopDirectionForEdge(i)]),
    );
    return {
      colour: cell ? pigments(cell) : local,
      step: cell ? terrainLevel(cell) - terrainLevel(hex) : 0,
      bank: !surface.water && cell?.surface.water,
      surf: hex.shores.includes(i),
      // One material still evens out its own tone from hex to hex.
      mixes:
        cell?.surface.kind === surface.kind ||
        !(hard || (cell && isHardBlock(cell.surface.kind, cell.terrain))),
    };
  });
  const { width, scale, data } = image;
  eachRow(image, hex, (j, start, end) => {
    const z = image.z + (j + 0.5) / scale;
    const dz = z - world.z;
    for (let i = start; i < end; i++) {
      const x = image.x + (i + 0.5) / scale;
      const dx = x - world.x;
      const patch = wash(3.15 * x - 1.4 * z, 3.3 * z + 0.8 * x);
      const grain = wash(31 * x + 9 * z, 29 * z - 13 * x);
      let strength = pigment(surface.kind, x, z, patch, grain);
      const slope = APOTHEM * Math.abs(dx) + 0.5 * Math.abs(dz);
      const distance = APOTHEM - Math.max(slope, Math.abs(dz));
      let blend = 0;
      let neighbour = local;
      if (distance < 0.35) {
        const edge = facing(dx, dz, slope >= Math.abs(dz));
        const { colour, step, bank, surf, mixes } = edges[edge];
        const reach = 0.21 + 0.08 * patch + 0.03 * grain;
        const fade = Math.max(0, 1 - distance / reach);
        if (surf) {
          // A shallow shelf with a thin, irregular line of foam.
          const crest = distance - 0.068 - 0.046 * patch - 0.021 * grain;
          strength +=
            0.41 * fade + 0.47 * Math.max(0, 1 - Math.abs(crest) / 0.041);
        } else if (bank) {
          strength -= 0.41 * fade;
        } else if (step > 0) {
          strength -= 0.39 * fade;
        } else if (step < 0) {
          strength += 0.24 * fade;
        } else if (mixes) {
          neighbour = colour;
          blend = coverage(edge, distance, patch, grain);
        }
      }
      const ink = strength < 0 ? local.dark : local.light;
      const amount = Math.min(0.9, Math.abs(strength));
      const other =
        blend && neighbour.kind !== local.kind
          ? pigment(neighbour.kind, x, z, patch, grain)
          : strength;
      const otherInk = other < 0 ? neighbour.dark : neighbour.light;
      const otherAmount = Math.min(0.9, Math.abs(other));
      const offset = 4 * (i + j * width);
      for (let channel = 0; channel < 3; channel++) {
        const base = local.base[channel];
        const fill = base + (ink[channel] - base) * amount;
        const next = neighbour.base[channel];
        const adjacentFill = next + (otherInk[channel] - next) * otherAmount;
        data[offset + channel] = Math.round(
          fill + (adjacentFill - fill) * blend,
        );
      }
      data[offset + 3] = 255;
    }
  });
}

/** One plain colour: in the haze far out no ink would show. */
function fillHex(image: IGroundTexture, hex: IBoardHex3D): void {
  const [red, green, blue] = tabletopChannels(hex.surface.fill);
  eachRow(image, hex, (j, start, end) => {
    for (let i = start; i < end; i++) {
      const offset = 4 * (i + j * image.width);
      image.data[offset] = red;
      image.data[offset + 1] = green;
      image.data[offset + 2] = blue;
      image.data[offset + 3] = 255;
    }
  });
}

export function paintGround(
  board: IBoard3D,
  maxTextureSize = 2048,
): IGroundTexture {
  const image = blank(board, Math.min(maxTextureSize, 2048), TEXELS_PER_RADIUS);
  for (const hex of board.hexes) paintHex(image, board, hex);
  return image;
}

/** Texels per hex radius of the land past the edge, which lies in haze. */
const LAND_TEXELS = 10;
/** Rings of that land whose ground has more than its plain colour. */
const INKED_RINGS = 6;

/** The same paint for the land past the edge, with less detail further out. */
export function paintLand(
  land: IBoard3D,
  maxTextureSize: number,
): IGroundTexture {
  const image = blank(land, Math.min(maxTextureSize, 2048), LAND_TEXELS);
  land.hexes.forEach((hex, i) => {
    if (land.beyond.cells[i].ring <= INKED_RINGS) paintHex(image, land, hex);
    else fillHex(image, hex);
  });
  return image;
}
