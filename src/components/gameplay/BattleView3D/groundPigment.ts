/** Stationary pigments on the board's x/z plane. One world unit is a hex
 * radius. No camera, frame or hex index enters these samples.
 * @spec docs/features/playing-a-battle.md
 */
import type { TabletopSurfaceKind } from '../tabletop/TabletopTile.surface';

import { createSceneryRandom } from '../tabletop/sceneryRandom';

// Sample the same seeded lattice at several oblique scales. Its broadest
// wash spans hundreds of hexes before it repeats. One lookup table keeps
// the inner paint loop free of random generators and temporary objects.
const random = createSceneryRandom(0, 0, 731);
const lattice = Float32Array.from({ length: 256 * 256 }, () =>
  random.range(-1, 1),
);

const smooth = (t: number) => t * t * (3 - 2 * t);

export function wash(x: number, z: number): number {
  const i = Math.floor(x);
  const j = Math.floor(z);
  const u = smooth(x - i);
  const v = smooth(z - j);
  const a = (j & 255) << 8;
  const b = ((j + 1) & 255) << 8;
  const left = i & 255;
  const right = (i + 1) & 255;
  const near = lattice[a + left] * (1 - u) + lattice[a + right] * u;
  const far = lattice[b + left] * (1 - u) + lattice[b + right] * u;
  return near * (1 - v) + far * v;
}

// The difference of a dark lip and a pale one gives a furrow or a paving
// joint a shoulder without another geometry layer.
function joint(t: number): number {
  const f = t - Math.floor(t);
  if (f < 0.055) return -0.29;
  if (f < 0.115) return 0.13;
  return 0;
}

// One wind-blown ridge per unit: a long windward rise, then a short lee.
function crest(t: number): number {
  const f = t - Math.floor(t);
  return (f < 0.7 ? smooth(f / 0.7) : smooth((1 - f) / 0.3)) - 0.5;
}

// A soft line where a wash passes through zero. It wanders and closes like
// a natural seam, and fades out over its width so it cannot shimmer.
function vein(value: number, width: number): number {
  return smooth(Math.max(0, 1 - Math.abs(value) / width));
}

// One open line per unit. A bent coordinate runs right across the board, so
// gentle bends give cracks and strata, not the rings of a wash contour.
function fissure(t: number, width: number): number {
  return vein(t - Math.round(t), width);
}

/** Signed pigment strength. Negative numbers mean the material's dark ink. */
export function pigment(
  kind: TabletopSurfaceKind,
  x: number,
  z: number,
  patch: number,
  grain: number,
): number {
  const broad = wash(0.54 * x + 0.3 * z, 0.5 * z - 0.23 * x);
  const drift = 0.27 * broad + 0.15 * patch;
  const speck = 0.12 * grain;
  switch (kind) {
    case 'shallowWater':
    case 'deepWater': {
      // Slow currents carry thin, curving glints. The glints break up where
      // the current turns dark, so open water keeps calm stretches.
      const current = wash(1.1 * x + 0.5 * z, 3.4 * z - 0.9 * x + 0.8 * patch);
      const swell = wash(1.25 * x + 0.4 * z, 7.2 * z - 1.2 * x + 0.9 * broad);
      const glint = vein(swell - 0.16, 0.22) * Math.max(0, current + 0.14);
      const depth = kind === 'deepWater' ? 0.75 : 1;
      return (
        0.6 * drift + depth * (0.13 * current + 0.42 * glint) + 0.2 * speck
      );
    }
    case 'industrial':
    case 'pavement': {
      const row = 2.6 * z;
      return (
        0.36 * drift +
        0.42 * speck +
        joint(row) +
        joint(x * 1.53 + 0.5 * (Math.floor(row) & 1))
      );
    }
    case 'field':
      return (
        0.58 * drift +
        0.14 * Math.sin(36 * x + 20 * z + 0.48 * patch) +
        0.4 * speck
      );
    case 'sand': {
      // Dune crests bend around broad hollows and flatten in the lee of them.
      const bend = wash(0.8 * x + 0.35 * z, 0.75 * z - 0.3 * x);
      const ridge = crest(3 * z + 0.87 * x + 1.7 * bend + 0.3 * patch);
      return 0.62 * drift + (0.24 + 0.15 * broad) * ridge + 0.3 * speck;
    }
    case 'snow': {
      // Wide, low drifts with cool lees and a little wind-scour between.
      const bend = wash(0.6 * x - 0.25 * z, 0.65 * z + 0.3 * x);
      const bank = crest(1.15 * z - 0.5 * x + 1.1 * bend + 0.16 * patch);
      const scour = wash(1.7 * x - 0.8 * z, 6 * z + 2.6 * x);
      return (
        0.6 * drift +
        (0.2 + 0.2 * broad) * bank +
        0.07 * scour -
        0.04 +
        0.2 * speck
      );
    }
    case 'ice': {
      // Two families of long pressure cracks part the sheet into plates.
      // Each crack fades in and out, and the plates differ a little in depth.
      const plate = wash(0.75 * x + 0.5 * z, 1.25 * z - 0.55 * x);
      const bend = wash(0.9 * x - 0.6 * z, 0.8 * z + 0.7 * x);
      const long = fissure(0.42 * z - 0.2 * x + 0.21 * bend, 0.028);
      const cross = fissure(0.47 * x + 0.24 * z + 0.23 * plate, 0.026);
      return (
        0.45 * drift +
        0.15 * plate +
        0.46 *
          Math.max(
            long * Math.max(0, 0.55 + broad),
            cross * Math.max(0, 0.35 - bend),
          ) -
        0.04 +
        0.2 * speck
      );
    }
    case 'rough':
    case 'rubble': {
      // Dusty ground with loose clumps of stone. Bent strata break through it
      // in scattered outcrops, each dark seam with a sunlit lip beside it.
      const bend = wash(0.7 * x - 0.4 * z, 0.8 * z + 0.45 * x);
      const outcrop = wash(0.95 * x + 0.35 * z, 1.15 * z - 0.4 * x);
      const seam = 1.15 * z - 0.62 * x + 0.95 * bend + 0.1 * patch;
      const stone = wash(5.2 * x + 2.3 * z, 6.1 * z - 2.9 * x);
      const broken = kind === 'rubble';
      const lit = Math.max(0, stone - 0.26) - Math.max(0, -stone - 0.3);
      const strata = 0.19 * fissure(seam - 0.1, 0.1) - 0.3 * fissure(seam, 0.1);
      return (
        0.65 * drift +
        0.1 * bend +
        (broken ? 0.58 : 0.4) * lit +
        (broken ? 0.7 : 1.5) * Math.max(0, outcrop + 0.08) * strata +
        0.7 * speck
      );
    }
    case 'mud':
    case 'swamp': {
      const hollow = wash(1.7 * x + 0.5 * z, 3.5 * z - 0.7 * x + 0.7 * patch);
      // Standing wet gathers in the hollows and dries to a paler rim.
      const wet = smooth(Math.min(1, Math.max(0, -0.1 - hollow) / 0.4));
      return 0.72 * drift + 0.6 * speck + 0.12 * hollow - 0.2 * wet;
    }
    case 'grass':
    case 'woods': {
      const tuft = wash(16 * x + 10 * z, 8 * z - 6 * x);
      return drift + speck + 0.15 * tuft + (kind === 'woods' ? -0.105 : 0);
    }
  }
}
