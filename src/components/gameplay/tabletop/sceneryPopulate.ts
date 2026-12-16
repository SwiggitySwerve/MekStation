/**
 * Seeded placement of props for each scenery theme: settlements, tiered
 * woods, stones, rubble and minor industrial details, all inside the
 * hex footprint and never overlapping beyond a theme's allowance.
 *
 * @spec openspec/specs/tactical-map-interface/spec.md
 */
import type { ISceneryRandom } from './sceneryRandom';

import {
  SCENERY_BLOCK_TONES,
  SCENERY_FOOTPRINT_RADIUS,
  SCENERY_ROCK_VARIANTS,
  SCENERY_ROOF_TONES,
  SCENERY_WALL_TONES,
  SceneryPropKind,
  SceneryTreeVariant,
  type ISceneryBlock,
  type ISceneryBuilding,
  type ISceneryProp,
  type ISceneryRoundProp,
  type SceneryRoof,
  type SceneryTheme,
} from './sceneryTypes';

// Street-grid-like yaws keep a settlement tidy without stamping it.
const HEX_YAWS = [
  0,
  Math.PI / 6,
  Math.PI / 3,
  Math.PI / 2,
  (2 * Math.PI) / 3,
  (5 * Math.PI) / 6,
];

interface IPlacer {
  readonly placed: ISceneryProp[];
  /** Try to place a prop of this radius; returns the centre or null. */
  readonly place: (
    radius: number,
    minGapScale?: number,
  ) => { x: number; y: number } | null;
}

function createPlacer(rng: ISceneryRandom, overlap: number): IPlacer {
  const placed: ISceneryProp[] = [];
  const place = (radius: number, minGapScale = overlap) => {
    const maxDistance = SCENERY_FOOTPRINT_RADIUS - radius;
    if (maxDistance < 0) return null;
    for (let attempt = 0; attempt < 48; attempt++) {
      const angle = rng.range(0, Math.PI * 2);
      const distance = maxDistance * Math.sqrt(rng.next());
      const x = Math.cos(angle) * distance;
      const y = Math.sin(angle) * distance;
      const clear = placed.every(
        (other) =>
          Math.hypot(other.x - x, other.y - y) >=
          (other.radius + radius) * minGapScale,
      );
      if (clear) return { x, y };
    }
    return null;
  };
  return { placed, place };
}

function building(
  rng: ISceneryRandom,
  placer: IPlacer,
  size: { w: [number, number]; d: [number, number]; h: [number, number] },
  roofs: readonly SceneryRoof[],
): ISceneryBuilding | null {
  let width = rng.range(size.w[0], size.w[1]);
  let depth = rng.range(size.d[0], size.d[1]);
  for (let shrink = 0; shrink < 4; shrink++) {
    const radius = Math.hypot(width, depth) / 2;
    const at = placer.place(radius);
    if (at) {
      const roof = rng.pick(roofs);
      return {
        kind: SceneryPropKind.Building,
        x: at.x,
        y: at.y,
        radius,
        width,
        depth,
        height: rng.range(size.h[0], size.h[1]),
        yaw: rng.pick(HEX_YAWS) + rng.range(-0.09, 0.09),
        roof,
        roofRise: roof === 'flat' ? 0 : rng.range(3, 5.5),
        wallTone: rng.int(0, SCENERY_WALL_TONES - 1),
        roofTone: rng.int(0, SCENERY_ROOF_TONES - 1),
        windows: rng.int(1, 3),
        variant: rng.int(0, 3),
      };
    }
    width *= 0.82;
    depth *= 0.82;
  }
  return null;
}

function round(
  rng: ISceneryRandom,
  placer: IPlacer,
  kind: ISceneryRoundProp['kind'],
  radius: number,
  height: number,
  variant: number,
  gap?: number,
): ISceneryRoundProp | null {
  const at = placer.place(radius, gap);
  if (!at) return null;
  return {
    kind,
    x: at.x,
    y: at.y,
    radius,
    height,
    variant,
    yaw: rng.range(0, Math.PI * 2),
  };
}

function block(
  rng: ISceneryRandom,
  placer: IPlacer,
  w: [number, number],
  d: [number, number],
  h: [number, number],
): ISceneryBlock | null {
  const width = rng.range(w[0], w[1]);
  const depth = rng.range(d[0], d[1]);
  const radius = Math.hypot(width, depth) / 2;
  const at = placer.place(radius);
  if (!at) return null;
  return {
    kind: SceneryPropKind.Block,
    x: at.x,
    y: at.y,
    radius,
    width,
    depth,
    height: rng.range(h[0], h[1]),
    yaw: rng.range(0, Math.PI),
    tone: rng.int(0, SCENERY_BLOCK_TONES - 1),
    variant: rng.int(0, 3),
  };
}

function push<T extends ISceneryProp>(placer: IPlacer, prop: T | null): void {
  if (prop) placer.placed.push(prop);
}

function tree(
  rng: ISceneryRandom,
  placer: IPlacer,
  height: number,
  gap = 0.78,
) {
  const variant =
    rng.next() < 0.22
      ? SceneryTreeVariant.Broadleaf
      : rng.pick([SceneryTreeVariant.Pine, SceneryTreeVariant.DarkPine]);
  const radius =
    height * (variant === SceneryTreeVariant.Broadleaf ? 0.36 : 0.3);
  push(
    placer,
    round(rng, placer, SceneryPropKind.Tree, radius, height, variant, gap),
  );
}

function rock(rng: ISceneryRandom, placer: IPlacer, scale = 1) {
  const radius = rng.range(1.8, 4.2) * scale;
  push(
    placer,
    round(
      rng,
      placer,
      SceneryPropKind.Rock,
      radius,
      radius * rng.range(0.7, 1.05),
      rng.int(0, SCENERY_ROCK_VARIANTS - 1),
      1.15,
    ),
  );
}

const LIGHT_ROOFS: readonly SceneryRoof[] = [
  'gable',
  'gable',
  'hip',
  'shed',
  'flat',
];
const MEDIUM_ROOFS: readonly SceneryRoof[] = ['flat', 'flat', 'hip', 'gable'];

/** Light urban blocks stay this far inside the shared footprint edge. */
const LIGHT_BLOCK_INSET = 4;
/** Narrowest alley between houses in a light urban block. */
const MIN_ALLEY = 1.5;

interface ILotRect {
  readonly u: number;
  readonly v: number;
  readonly width: number;
  readonly depth: number;
}

/**
 * Two or three low houses on one street axis: a front row sharing a
 * frontage line, and for three a rear house behind one end, separated by
 * narrow alleys. The block is centred, nudged a little for variety and kept
 * clear of the hex edge, so neighbouring hexes read as separate blocks.
 */
function lightUrbanBlock(rng: ISceneryRandom): ISceneryBuilding[] {
  const yaw = rng.pick(HEX_YAWS) + rng.range(-0.06, 0.06);
  const count = rng.int(2, 3);
  const lot = () => ({ width: rng.range(10, 13.5), depth: rng.range(7, 9.5) });
  const alley = () => rng.range(MIN_ALLEY, 3);
  const a = lot();
  const b = lot();
  const lots: ILotRect[] = [{ u: a.width / 2, v: -a.depth / 2, ...a }];
  const bStart = a.width + alley();
  lots.push({ u: bStart + b.width / 2, v: -b.depth / 2, ...b });
  if (count === 3) {
    const c = lot();
    const rowEnd = bStart + b.width;
    const u = rng.next() < 0.5 ? c.width / 2 : rowEnd - c.width / 2;
    // Sit one alley behind the deepest front house it shares frontage with,
    // counting a house it would clear sideways by less than an alley.
    const behind = lots.filter(
      (l) => Math.abs(l.u - u) < (l.width + c.width) / 2 + MIN_ALLEY,
    );
    const back = Math.max(...behind.map((l) => l.depth)) + alley();
    lots.push({ u, v: -back - c.depth / 2, ...c });
  }
  const u0 = Math.min(...lots.map((l) => l.u - l.width / 2));
  const u1 = Math.max(...lots.map((l) => l.u + l.width / 2));
  const v0 = Math.min(...lots.map((l) => l.v - l.depth / 2));
  const v1 = Math.max(...lots.map((l) => l.v + l.depth / 2));
  const cu = (u0 + u1) / 2;
  const cv = (v0 + v1) / 2;
  const reachOf = (l: ILotRect) =>
    Math.hypot(l.u - cu, l.v - cv) + Math.hypot(l.width, l.depth) / 2;
  // Worst case (3 houses at full size) reaches about 18.7, well inside the
  // inset limit; the nudge uses only part of the remaining slack.
  const slack =
    SCENERY_FOOTPRINT_RADIUS -
    LIGHT_BLOCK_INSET -
    Math.max(...lots.map(reachOf));
  const nudge = Math.max(0, Math.min(3, slack)) * Math.sqrt(rng.next());
  const nudgeAngle = rng.range(0, Math.PI * 2);
  const ox = Math.cos(nudgeAngle) * nudge;
  const oy = Math.sin(nudgeAngle) * nudge;
  const cos = Math.cos(yaw);
  const sin = Math.sin(yaw);
  return lots.map((l) => {
    const du = l.u - cu;
    const dv = l.v - cv;
    const roof = rng.pick(LIGHT_ROOFS);
    return {
      kind: SceneryPropKind.Building,
      x: ox + du * cos - dv * sin,
      y: oy + du * sin + dv * cos,
      radius: Math.hypot(l.width, l.depth) / 2,
      width: l.width,
      depth: l.depth,
      height: rng.range(6.5, 9.5),
      yaw,
      roof,
      roofRise: roof === 'flat' ? 0 : rng.range(3, 5.5),
      wallTone: rng.int(0, SCENERY_WALL_TONES - 1),
      roofTone: rng.int(0, SCENERY_ROOF_TONES - 1),
      windows: rng.int(1, 3),
      variant: rng.int(0, 3),
    };
  });
}

export function populateScenery(
  theme: SceneryTheme,
  rng: ISceneryRandom,
): ISceneryProp[] {
  const placer = createPlacer(rng, 1.06);
  switch (theme) {
    case 'lightUrban': {
      for (const house of lightUrbanBlock(rng)) push(placer, house);
      if (rng.next() < 0.45) tree(rng, placer, rng.range(6, 9), 1);
      break;
    }
    case 'mediumUrban': {
      const count = rng.int(2, 3);
      for (let i = 0; i < count; i++)
        push(
          placer,
          building(
            rng,
            placer,
            { w: [10, 15], d: [8, 12], h: [9, 15] },
            MEDIUM_ROOFS,
          ),
        );
      break;
    }
    case 'heavyUrban': {
      push(
        placer,
        building(rng, placer, { w: [16, 22], d: [12, 17], h: [13, 20] }, [
          'flat',
        ]),
      );
      if (rng.next() < 0.7)
        push(
          placer,
          building(rng, placer, { w: [8, 12], d: [6, 9], h: [7, 11] }, [
            'flat',
          ]),
        );
      break;
    }
    case 'industrial': {
      const tanks = rng.int(1, 2);
      for (let i = 0; i < tanks; i++) {
        const radius = rng.range(4, 6);
        push(
          placer,
          round(
            rng,
            placer,
            SceneryPropKind.Tank,
            radius,
            radius * rng.range(1.1, 1.6),
            rng.int(0, 1),
          ),
        );
      }
      push(placer, block(rng, placer, [9, 14], [6, 9], [5, 8]));
      if (rng.next() < 0.6)
        push(placer, block(rng, placer, [3, 5], [3, 5], [2, 3.5]));
      break;
    }
    case 'heavyWoods': {
      const count = rng.int(9, 12);
      for (let i = 0; i < count; i++) {
        const tier = i % 3;
        const height =
          tier === 0
            ? rng.range(13, 17)
            : tier === 1
              ? rng.range(9.5, 12.5)
              : rng.range(6.5, 9);
        tree(rng, placer, height, 0.7);
      }
      break;
    }
    case 'lightWoods': {
      const count = rng.int(4, 6);
      for (let i = 0; i < count; i++) tree(rng, placer, rng.range(7, 12), 1);
      if (rng.next() < 0.4) rock(rng, placer, 0.7);
      break;
    }
    case 'rubble': {
      const chunks = rng.int(2, 3);
      for (let i = 0; i < chunks; i++)
        push(placer, block(rng, placer, [4, 9], [2, 4], [2, 5.5]));
      const stones = rng.int(3, 5);
      for (let i = 0; i < stones; i++) rock(rng, placer, 0.75);
      break;
    }
    case 'rough': {
      const stones = rng.int(3, 5);
      for (let i = 0; i < stones; i++) rock(rng, placer);
      break;
    }
  }
  return placer.placed;
}
