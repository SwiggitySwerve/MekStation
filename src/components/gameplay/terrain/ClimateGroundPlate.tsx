/**
 * Ground shaped by weather and water: dunes, snow drifts, ice, mud and open
 * water. Every mark is a tapering ribbon along its own seeded line, so ridges
 * run on for several hexes instead of repeating one stamped icon. Light falls
 * from the upper left. Each plate is a fixed handful of paths.
 * @spec docs/features/playing-a-battle.md
 */
import React from 'react';

import {
  createSceneryRandom,
  type ISceneryRandom,
} from '../tabletop/sceneryRandom';
import { terrainInk } from '../tabletop/terrainInk';
import {
  GROUND_PLATE,
  type IRibbon,
  type Point,
  ribbon,
  TURN,
} from './GroundBrushPaint';

const { width: WIDTH, height: HEIGHT } = GROUND_PLATE;

type Range = readonly [min: number, max: number];
type ClimateGround =
  | 'snow'
  | 'ice'
  | 'sand'
  | 'mud'
  | 'shallowWater'
  | 'deepWater';

/** Slow swell of the land, about -1 to 1, which closes on the plate edges. */
function swell(x: number, y: number, phase: number): number {
  const u = (x / WIDTH) * TURN;
  const v = (y / HEIGHT) * TURN;
  return (
    (Math.sin(u + 1.3 * Math.sin(v + phase)) +
      0.6 * Math.sin(2 * u - v + phase * 2) +
      0.4 * Math.sin(3 * u + 2 * v - phase)) /
    2
  );
}

class Plate {
  readonly rng: ISceneryRandom;
  /** Broad tone, then the marks in shade and in light. */
  stain = '';
  shade = '';
  light = '';
  /** Dried, paler soil and the deep breaks in it. */
  silt = '';
  broken = '';

  constructor(seed: number) {
    this.rng = createSceneryRandom(83, 29, seed);
  }

  place(): Point {
    return [this.rng.range(0, WIDTH), this.rng.range(0, HEIGHT)];
  }

  /** One place in each cell of a loose grid, so no whole hex is left bare. */
  spread(columns: number, rows: number, draw: (place: Point) => void): void {
    for (let i = 0; i < columns * rows; i++)
      draw([
        (((i % columns) + this.rng.next()) / columns) * WIDTH,
        ((Math.floor(i / columns) + this.rng.next()) / rows) * HEIGHT,
      ]);
  }

  /** A gently bowed line through a place, mostly along the board. */
  bow([x, y]: Point, length: number, bend: number, tilt = 0.12): Point[] {
    const angle = this.rng.range(-tilt, tilt);
    const rise = this.rng.range(-bend, bend);
    const count = Math.max(4, Math.round(length / 9));
    return Array.from({ length: count + 1 }, (_, i): Point => {
      const t = i / count - 0.5;
      const lift = rise * (1 - 4 * t * t) + this.rng.range(-0.12, 0.12) * bend;
      return [
        x + Math.cos(angle) * length * t,
        y + Math.sin(angle) * length * t + lift,
      ];
    });
  }

  /** Soft, low patches of tone below the drawn marks. */
  patches(count: number, wide: Range, deep: Range): void {
    for (let i = 0; i < count; i++) {
      const reach = this.rng.range(...deep);
      this.stain += ribbon(
        this.rng,
        this.bow(this.place(), this.rng.range(...wide), reach * 0.5),
        { above: reach, below: reach, taper: 0.45, stray: 0.35 },
      );
    }
  }
}

/** Broad sunlight runs on under every climate, joining sand, snow and water. */
function sunlight(): string {
  const plate = new Plate(40);
  plate.patches(16, [44, 100], [6, 14]);
  return plate.stain;
}

const SUNLIGHT = sunlight();

interface ICrests {
  readonly rows: number;
  readonly sway: number;
  readonly phase: number;
  readonly length: Range;
  readonly gap: Range;
}

/** Wind-built ridges: neighbours bend together, part and close, never cross. */
function crests(
  { rng }: Plate,
  { rows, sway, phase, length, gap }: ICrests,
  draw: (line: Point[], fullness: number) => void,
): void {
  for (let row = 0; row < rows; row++) {
    const base = ((row + rng.range(0.3, 0.7)) / rows) * HEIGHT;
    const start = rng.range(0, WIDTH);
    let from = start;
    while (from < start + WIDTH - gap[0]) {
      const room = start + WIDTH - gap[0] - from;
      const long = Math.min(room, rng.range(...length));
      if (long < length[0] * 0.4) break;
      const count = Math.max(4, Math.round(long / 12));
      const line = Array.from({ length: count + 1 }, (_, i): Point => {
        const x = from + (i / count) * long;
        return [x, base + sway * swell(x, base, phase)];
      });
      draw(line, 0.65 + 0.35 * swell(from + long / 2, base, phase + 2));
      from += long + rng.range(...gap);
    }
  }
}

function dunes(plate: Plate): void {
  const { rng } = plate;
  // A few great slopes carry the fine ripples of the wind.
  crests(
    plate,
    { rows: 5, sway: 15, phase: 0.8, length: [110, 170], gap: [16, 50] },
    (line) => {
      plate.stain += ribbon(rng, line, { above: 0, below: rng.range(8, 14) });
    },
  );
  crests(
    plate,
    { rows: 23, sway: 13, phase: 0.8, length: [38, 125], gap: [5, 26] },
    (line, full) => {
      plate.shade += ribbon(rng, line, { above: 0.1, below: 1.2 + full * 1.5 });
      if (rng.next() < 0.75)
        plate.light += ribbon(rng, line, { above: 0.8 + full, below: 0 });
    },
  );
}

function snowfield(plate: Plate): void {
  const { rng } = plate;
  crests(
    plate,
    { rows: 8, sway: 17, phase: 2.6, length: [80, 165], gap: [18, 60] },
    (line, full) => {
      plate.stain += ribbon(rng, line, { above: 0.4, below: 6 + full * 7 });
      plate.shade += ribbon(rng, line, { above: 0, below: 1.6 + full * 2 });
      plate.light += ribbon(rng, line, { above: 1.4 + full * 1.6, below: 0 });
    },
  );
  // Wind-scoured wisps between the drifts.
  for (let i = 0; i < 34; i++) {
    const line = plate.bow(plate.place(), rng.range(12, 34), 2.4);
    if (i % 3) plate.shade += ribbon(rng, line, { above: 0, below: 1.1 });
    else plate.light += ribbon(rng, line, { above: 1.2, below: 0 });
  }
}

interface IFracture {
  readonly from: Point;
  readonly heading: number;
  readonly steps: number;
  readonly width: number;
}

/** A fracture wanders, sheds thinner branches and dies out in sound ground. */
function fracture(
  rng: ISceneryRandom,
  { from, heading, steps, width }: IFracture,
  draw: (line: readonly Point[], cut: IRibbon) => void,
): void {
  const line: Point[] = [from];
  for (let i = 0; i < steps; i++) {
    const angle = heading + rng.range(-0.55, 0.55);
    const [px, py] = line[i];
    const reach = rng.range(6, 13);
    line.push([
      px + Math.cos(angle) * reach,
      py + Math.sin(angle) * reach * 0.8,
    ]);
  }
  draw(line, { above: width / 2, below: width / 2, taper: 0.5, sharp: true });
  if (steps < 5) return;
  for (let i = rng.int(1, 2); i > 0; i--) {
    const turn = rng.range(0.6, 1.1) * (rng.next() < 0.5 ? -1 : 1);
    const at = line[rng.int(2, steps - 2)];
    const branch = {
      from: at,
      heading: heading + turn,
      steps: rng.int(2, 4),
      width: width * 0.65,
    };
    fracture(rng, branch, draw);
  }
}

const shifted = (line: readonly Point[], dx: number, dy: number): Point[] =>
  line.map(([x, y]) => [x + dx, y + dy]);

function iceSheet(plate: Plate): void {
  const { rng } = plate;
  plate.patches(18, [36, 84], [5, 12]);
  for (let i = 0; i < 12; i++) {
    const crack = {
      from: plate.place(),
      heading: rng.range(-0.5, 0.9),
      steps: rng.int(5, 9),
      width: 1.25,
    };
    fracture(rng, crack, (line, cut) => {
      plate.shade += ribbon(rng, shifted(line, 0.5, 0.9), cut);
      plate.light += ribbon(rng, line, cut);
    });
  }
  // Polished streaks catch the sky.
  for (let i = 0; i < 20; i++)
    plate.light += ribbon(
      rng,
      plate.bow(plate.place(), rng.range(8, 24), 0.8, 0.06),
      { above: 0.5, below: 0.3 },
    );
}

function mudflat(plate: Plate): void {
  const { rng } = plate;
  plate.patches(26, [26, 66], [4, 10]);
  // Wet hollows: the near lip is lit, and a sliver of sky lies in the water.
  for (let i = 0; i < 19; i++) {
    const [x, y] = plate.place();
    const long = rng.range(13, 34);
    const deep = long * rng.range(0.1, 0.17);
    const line = plate.bow([x, y], long, deep * 0.7);
    plate.shade += ribbon(rng, line, {
      above: deep,
      below: deep,
      taper: 0.32,
      stray: 0.5,
    });
    plate.light += ribbon(
      rng,
      line.map(([px, py]): Point => [px + 0.6, py + deep * 0.95]),
      { above: 0, below: 0.9 },
    );
    plate.light += ribbon(
      rng,
      plate.bow([x - long * 0.1, y - deep * 0.3], long * 0.45, 0.5, 0.05),
      { above: 0.4, below: 0.3 },
    );
  }
  // Drying creases: shaded on the light's side, caught on the far lip.
  for (let i = 0; i < 58; i++) {
    const line = plate.bow(plate.place(), rng.range(9, 32), 4.5, 0.5);
    plate.shade += ribbon(rng, line, { above: 0.9, below: 0.2 });
    if (i % 2) plate.light += ribbon(rng, line, { above: 0, below: 0.8 });
  }
  driedSoil(plate);
}

/** Where mud has dried it turns pale, splits and lets its stones show. */
function driedSoil(plate: Plate): void {
  const { rng } = plate;
  plate.spread(5, 6, (place) => {
    const deep = rng.range(4, 9);
    plate.silt += ribbon(
      rng,
      plate.bow(place, rng.range(26, 58), deep * 0.6, 0.3),
      { above: deep, below: deep, taper: 0.4, stray: 0.5 },
    );
  });
  plate.spread(5, 5, (from) => {
    const crack = {
      from,
      heading: rng.range(-0.6, 0.8),
      steps: 5,
      width: rng.range(1.5, 2.3),
    };
    fracture(rng, crack, (line, cut) => {
      plate.broken += ribbon(rng, line, cut);
      plate.light += ribbon(rng, shifted(line, 0.4, 1.1), cut);
    });
  });
  // Old ruts survive as short, broken pairs which lead nowhere.
  for (let i = 0; i < 9; i++) {
    const rut = plate.bow(plate.place(), rng.range(20, 36), 3, 0.5);
    for (const line of [rut, shifted(rut.slice(1), 1.5, 6)]) {
      plate.broken += ribbon(rng, line, { above: 1.1, below: 0.3, stray: 0.6 });
      plate.light += ribbon(rng, shifted(line, 0, 0.6), { above: 0, below: 1 });
    }
  }
  // Pebbles gather in small, uneven spills.
  plate.spread(6, 5, ([x, y]) => {
    for (let n = rng.int(2, 5); n > 0; n--) {
      const size = rng.range(0.9, 1.9);
      const at: Point = [x + rng.range(-9, 9), y + rng.range(-5, 5)];
      const line = plate.bow(at, size * 2.4, 0.3);
      const body = { above: size, below: size * 0.7, taper: 0.4 };
      plate.broken += ribbon(rng, line, body);
      plate.light += ribbon(rng, line, { above: size * 0.8, below: 0 });
    }
  });
}

/** The surface current is one drawing, whatever the depth below it. */
function current(plate: Plate): void {
  const { rng } = plate;
  crests(
    plate,
    { rows: 13, sway: 9, phase: 4.2, length: [26, 78], gap: [22, 80] },
    (line, full) => {
      plate.shade += ribbon(rng, line, { above: 0, below: 1.6 + full * 2 });
      if (rng.next() < 0.7)
        plate.light += ribbon(rng, line, { above: 0.5 + full * 0.7, below: 0 });
    },
  );
}

function shallows(plate: Plate): void {
  current(plate);
  const { rng } = plate;
  plate.patches(14, [24, 60], [3, 7]);
  // Sunlight breaks into short glints where the bed is near.
  for (let i = 0; i < 76; i++) {
    const [x, y] = plate.place();
    if (rng.next() > 0.6 + 0.5 * swell(x, y, 1.4)) continue;
    const line = plate.bow([x, y], rng.range(7, 21), 2.2);
    plate.light += ribbon(rng, line, { above: 0.7, below: 0.2 });
  }
}

function depths(plate: Plate): void {
  current(plate);
  const { rng } = plate;
  // Slow, dark water with only an occasional spark.
  plate.patches(24, [50, 110], [6, 14]);
  for (let i = 0; i < 16; i++)
    plate.light += ribbon(
      rng,
      plate.bow(plate.place(), rng.range(6, 15), 1.2),
      { above: 0.5, below: 0.1 },
    );
}

interface IClimatePlate {
  readonly seed: number;
  readonly paint: (plate: Plate) => void;
  /** Opacity of the stain, shade and light layers. */
  readonly tone: readonly [stain: number, shade: number, light: number];
}

const CURRENT_SEED = 5;
const CLIMATE: Readonly<Record<ClimateGround, IClimatePlate>> = {
  sand: { seed: 1, paint: dunes, tone: [0.1, 0.26, 0.5] },
  snow: { seed: 2, paint: snowfield, tone: [0.13, 0.2, 0.58] },
  ice: { seed: 3, paint: iceSheet, tone: [0.09, 0.32, 0.72] },
  mud: { seed: 4, paint: mudflat, tone: [0.09, 0.28, 0.38] },
  shallowWater: {
    seed: CURRENT_SEED,
    paint: shallows,
    tone: [0.07, 0.17, 0.5],
  },
  deepWater: { seed: CURRENT_SEED, paint: depths, tone: [0.12, 0.24, 0.34] },
};

export const isClimateGround = (kind: string): kind is ClimateGround =>
  kind in CLIMATE;

/** Contents of one weathered plate, painted from the ground upward. */
export function ClimateGroundMarks({
  kind,
}: {
  readonly kind: ClimateGround;
}): React.ReactElement {
  const { seed, paint, tone } = CLIMATE[kind];
  const { light, dark } = terrainInk[kind];
  const plate = new Plate(seed);
  paint(plate);
  const [stain, shade, glint] = tone;
  return (
    <>
      <path d={SUNLIGHT} fill={light} opacity={0.12} />
      <path d={plate.stain} fill={dark} opacity={stain} />
      {plate.silt && (
        <path
          data-ground-mark="silt"
          d={plate.silt}
          fill={light}
          opacity={0.34}
        />
      )}
      <path d={plate.shade} fill={dark} opacity={shade} />
      {plate.broken && (
        <path
          data-ground-mark="broken"
          d={plate.broken}
          fill={dark}
          opacity={0.54}
        />
      )}
      <path d={plate.light} fill={light} opacity={glint} />
    </>
  );
}
