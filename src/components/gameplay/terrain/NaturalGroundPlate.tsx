/**
 * Living ground: meadow, forest floor, crops, marsh, scree and debris. Every
 * mark is drawn individually from a seeded stream, so no tuft or stone is a
 * stamp, and marks gather in drifts that thin out into open soil. Each plate
 * is a fixed handful of paths shared by the whole board.
 * @spec docs/features/playing-a-battle.md
 */
import React from 'react';

import {
  createSceneryRandom,
  type ISceneryRandom,
} from '../tabletop/sceneryRandom';
import { terrainInk } from '../tabletop/terrainInk';

/** Repeat size of every ground plate, in board units. */
export const GROUND_PLATE = { width: 288, height: 224 } as const;
const { width: WIDTH, height: HEIGHT } = GROUND_PLATE;

/** Continue a brush cut by the repeat boundary on the opposite side. All
 * drawing commands after the starting point use local, relative coordinates. */
export function wrapGroundBrush(
  x: number,
  y: number,
  d: string,
  margin: number,
): string {
  const xs = [x];
  const ys = [y];
  if (x < margin) xs.push(x + WIDTH);
  if (x > WIDTH - margin) xs.push(x - WIDTH);
  if (y < margin) ys.push(y + HEIGHT);
  if (y > HEIGHT - margin) ys.push(y - HEIGHT);
  return xs.flatMap((left) => ys.map((top) => `M${left},${top}${d}`)).join('');
}

type Point = readonly [x: number, y: number];
type NaturalGround = 'grass' | 'woods' | 'field' | 'swamp' | 'rough' | 'rubble';

const fmt = (n: number): string => String(Math.round(n * 10) / 10);
const pair = (x: number, y: number): string => {
  const second = fmt(y);
  return `${fmt(x)}${second.startsWith('-') ? '' : ' '}${second}`;
};
const TURN = Math.PI * 2;

/** Closed, smooth outline with an uneven radius: soil, moss or a pool. */
function blob(rng: ISceneryRandom, rx: number, ry: number, rough = 0.3) {
  const count = 11;
  const start = rng.range(0, TURN);
  const ring = Array.from({ length: count }, (_, i): Point => {
    const angle = start + (i / count) * TURN;
    const reach = 1 - rough + rng.range(0, rough * 2);
    return [Math.cos(angle) * rx * reach, Math.sin(angle) * ry * reach];
  });
  const middle = (i: number): Point => {
    const [ax, ay] = ring[i % count];
    const [bx, by] = ring[(i + 1) % count];
    return [(ax + bx) / 2, (ay + by) / 2];
  };
  let [px, py] = middle(count - 1);
  let d = `m${pair(px, py)}`;
  for (let i = 0; i < count; i++) {
    const [cx, cy] = ring[i];
    const [ex, ey] = middle(i);
    d += `q${pair(cx - px, cy - py)} ${pair(ex - px, ey - py)}`;
    [px, py] = [ex, ey];
  }
  return `${d}z`;
}

/** A tapering blade from the ground at the current point to a leaning tip. */
function blade(lean: number, height: number, base: number): string {
  const bend = lean * 0.25;
  return (
    `q${pair(bend, -height * 0.6)} ${pair(lean, -height)}` +
    `q${pair(bend - lean + base, height * 0.45)} ${pair(base - lean, height)}z`
  );
}

/** A fan of uneven blades; the outer ones bend further and stay shorter. */
function tuft(rng: ISceneryRandom, size: number, blades: number): string {
  const wind = rng.range(-0.15, 0.3);
  let d = '';
  for (let i = 0; i < blades; i++) {
    const side = blades === 1 ? 0 : (i / (blades - 1)) * 2 - 1;
    const height = size * (1 - Math.abs(side) * 0.4) * rng.range(0.75, 1.15);
    d += blade((side * 0.6 + wind) * size, height, rng.range(0.6, 1));
    d += `m${pair(rng.range(0.4, 1), rng.range(-0.3, 0.3))}`;
  }
  return d;
}

/** A pointed leaf lying at any angle. */
function leaf(rng: ISceneryRandom, length: number): string {
  const angle = rng.range(0, TURN);
  const [x, y] = [Math.cos(angle) * length, Math.sin(angle) * length * 0.75];
  const belly = rng.range(0.45, 0.8);
  const [nx, ny] = [-y * belly, x * belly];
  return (
    `q${pair(x * 0.4 + nx, y * 0.4 + ny)} ${pair(x, y)}` +
    `q${pair(-x * 0.6 - nx, -y * 0.6 - ny)} ${pair(-x, -y)}z`
  );
}

/** An angular stone and the sunlit facet on its upper left. */
function stone(
  rng: ISceneryRandom,
  size: number,
  flat: number,
): [body: string, facet: string] {
  const corners = rng.int(4, 6);
  const start = rng.range(0, TURN);
  const ring = Array.from({ length: corners }, (_, i): Point => {
    const angle = start + ((i + rng.range(-0.25, 0.25)) / corners) * TURN;
    const reach = size * rng.range(0.75, 1.15);
    return [Math.cos(angle) * reach, Math.sin(angle) * reach * flat];
  });
  const trace = (scale: number, dx: number, dy: number) =>
    ring
      .map(([x, y], i) => {
        const [fx, fy] = i ? ring[i - 1] : [0, 0];
        return i
          ? `l${pair((x - fx) * scale, (y - fy) * scale)}`
          : `m${pair(x * scale + dx, y * scale + dy)}`;
      })
      .join('') + 'z';
  return [trace(1, 0, 0), trace(0.66, -size * 0.2, -size * flat * 0.28)];
}

/** Low, repeating drift of cover: near 1 in thick growth, near 0 in the open. */
function drift(x: number, y: number, phase: number): number {
  const u = (x / WIDTH) * TURN;
  const v = (y / HEIGHT) * TURN;
  const wave =
    Math.sin(u + 1.7 * Math.sin(v + phase)) +
    Math.sin(2 * v - u + phase * 2) +
    0.7 * Math.sin(3 * u + v - phase);
  return Math.min(1, Math.max(0.08, 0.52 + wave * 0.2));
}

class Plate {
  readonly rng: ISceneryRandom;
  /** Soft stains, then the marks lying in shade, in body and in light. */
  stain = '';
  shade = '';
  body = '';
  light = '';

  constructor(
    seed: number,
    private readonly phase: number,
  ) {
    this.rng = createSceneryRandom(61, 23, seed);
  }

  /** Visit seeded places that follow the drift, or its gaps when `open`. */
  scatter(
    tries: number,
    draw: (put: (d: string) => string, cover: number) => void,
    { open = false, margin = 16 } = {},
  ): void {
    for (let i = 0; i < tries; i++) {
      const x = this.rng.int(0, WIDTH - 1);
      const y = this.rng.int(0, HEIGHT - 1);
      const cover = drift(x, y, this.phase);
      if (this.rng.next() > (open ? 1 - cover : cover)) continue;
      draw((d) => wrapGroundBrush(x, y, d, margin), cover);
    }
  }
}

/** Damp or shaded soil, showing through as soft patches under the marks. */
function stains(
  plate: Plate,
  tries: number,
  wide: Point,
  deep: Point,
  rough = 0.3,
): void {
  const { rng } = plate;
  plate.scatter(
    tries,
    (put) => {
      plate.stain += put(
        blob(rng, rng.range(...wide), rng.range(...deep), rough),
      );
    },
    { margin: 44 },
  );
}

function meadow(plate: Plate): void {
  const { rng } = plate;
  stains(plate, 34, [8, 22], [4, 10]);
  // Short sward gives the drifts a nap; taller tufts stand up out of it.
  plate.scatter(560, (put) => {
    const d = blade(rng.range(-1.6, 2.4), rng.range(2.4, 5), 1);
    if (rng.next() < 0.6) plate.body += put(d);
    else plate.light += put(d);
  });
  plate.scatter(150, (put, cover) => {
    const size = rng.range(3, 5.4) + cover * 3;
    plate.shade += put(tuft(rng, size, rng.int(3, 5)));
    plate.light += put(`m.7 .1${tuft(rng, size * 0.7, 2)}`);
  });
  plate.scatter(
    34,
    (put) => {
      plate.light += put(blob(rng, rng.range(0.7, 1.2), rng.range(0.5, 0.9)));
    },
    { open: true },
  );
}

function forestFloor(plate: Plate): void {
  const { rng } = plate;
  stains(plate, 44, [9, 24], [5, 13], 0.4);
  plate.scatter(900, (put) => {
    const d = leaf(rng, rng.range(2.4, 4.6));
    const tone = rng.next();
    if (tone < 0.3) plate.shade += put(d);
    else if (tone < 0.68) plate.body += put(d);
    else plate.light += put(d);
  });
  // Fallen twigs, then a few ferns where light reaches the floor.
  plate.scatter(34, (put) => {
    const x = rng.range(6, 13) * (rng.next() < 0.5 ? -1 : 1);
    const y = rng.range(-3, 3);
    plate.shade += put(
      `l${pair(x * 0.5, y * 0.5 - 0.9)}l${pair(x * 0.5, y * 0.5 + 0.6)}` +
        `l${pair(-x * 0.45, -y * 0.5 + 0.9)}z`,
    );
  });
  plate.scatter(
    44,
    (put) => {
      const size = rng.range(4, 7);
      plate.body += put(tuft(rng, size, rng.int(4, 6)));
      plate.light += put(`m.8 0${tuft(rng, size * 0.65, 2)}`);
    },
    { open: true },
  );
}

const FURROW = 8;
const FURROW_WAVE = WIDTH / 4;

/** Hand-ploughed lines: a slow bend that closes on the repeat boundary. */
function furrows(offset: number): string {
  const rng = createSceneryRandom(61, 23, 7);
  let d = '';
  for (let y = 0; y < HEIGHT; y += FURROW) {
    const bend = rng.range(-1.7, 1.7);
    const half = FURROW_WAVE / 2;
    d += `M0,${fmt(y + 1.5 + offset + rng.range(-0.5, 0.5))}`;
    for (let i = 0; i < 4; i++)
      d += `q${pair(half, i % 2 ? -bend : bend)} ${FURROW_WAVE} 0`;
  }
  return d;
}

function crops(plate: Plate): void {
  const { rng } = plate;
  stains(plate, 30, [12, 30], [4, 9]);
  // Leaves follow the ridges, missing here and there where seed failed.
  for (let y = 5; y < HEIGHT; y += FURROW) {
    for (let x = 0; x < WIDTH; x += 6) {
      const cover = drift(x, y, 2.4);
      if (rng.next() > 0.25 + cover * 0.65) continue;
      const px = x + rng.int(0, 3);
      const d = blade(
        rng.range(-2.8, 3.2),
        rng.range(2.4, 3.6) + cover * 2,
        rng.range(1, 1.7),
      );
      const mark = wrapGroundBrush(px, y + rng.int(0, 1), d, 8);
      if (rng.next() < 0.5) plate.body += mark;
      else plate.light += mark;
    }
  }
  plate.scatter(
    60,
    (put) => {
      plate.shade += put(stone(rng, rng.range(0.5, 1.1), 0.7)[0]);
    },
    { open: true },
  );
}

function marsh(plate: Plate): void {
  const { rng } = plate;
  stains(plate, 40, [9, 24], [5, 11], 0.4);
  // Standing water collects in the drifts, with a skylit lip and reeds.
  plate.scatter(
    46,
    (put, cover) => {
      const rx = rng.range(4, 11) + cover * 5;
      const ry = rx * rng.range(0.34, 0.55);
      plate.body += put(blob(rng, rx, ry, 0.34));
      const glint = rx * rng.range(0.35, 0.6);
      plate.light += put(
        `m${pair(-glint * 0.8, -ry * 0.25)}q${pair(glint * 0.7, -1.2)} ` +
          `${pair(glint * 1.5, -0.1)}q${pair(-glint * 0.7, -0.3)} ` +
          `${pair(-glint * 1.5, 0.1)}z`,
      );
      for (let i = rng.int(0, 3); i > 0; i--) {
        const edge = rng.range(0.1, Math.PI - 0.1);
        const at = pair(Math.cos(edge) * rx, Math.sin(edge) * ry);
        const size = rng.range(4, 7.5);
        plate.shade += put(`m${at}${tuft(rng, size, rng.int(2, 4))}`);
        plate.light += put(`m${at}${tuft(rng, size * 0.6, 1)}`);
      }
    },
    { margin: 34 },
  );
  // Sedge and moss between the pools.
  plate.scatter(
    380,
    (put) => {
      const d = blade(rng.range(-1.8, 1.8), rng.range(2.4, 5.2), 1.1);
      if (rng.next() < 0.6) plate.body += put(d);
      else plate.light += put(d);
    },
    { open: true },
  );
}

function broken(plate: Plate, masonry: boolean): void {
  const { rng } = plate;
  stains(plate, 36, [8, 24], [4, 11], 0.4);
  // Grit everywhere, sorting into larger pieces along the drifts.
  plate.scatter(360, (put) => {
    const [body, facet] = stone(rng, rng.range(0.7, 1.7), 0.7);
    if (rng.next() < 0.65) plate.body += put(body);
    else plate.light += put(facet);
  });
  plate.scatter(masonry ? 150 : 130, (put, cover) => {
    const size = rng.range(1.7, 3) + cover * cover * rng.range(0.6, 3.6);
    if (masonry && rng.next() < 0.55) {
      const tilt = rng.range(-0.7, 0.7);
      const long = size * rng.range(1.5, 2.4);
      const [ax, ay] = [Math.cos(tilt) * long, Math.sin(tilt) * long * 0.7];
      const [bx, by] = [-Math.sin(tilt) * size, Math.cos(tilt) * size * 0.7];
      const chip = rng.range(0.55, 0.95);
      plate.shade += put(
        `l${pair(ax, ay)}l${pair(bx, by)}l${pair(-ax * chip, -ay * chip)}z`,
      );
      plate.light += put(
        `l${pair(ax, ay)}l${pair(bx * 0.45, by * 0.45)}` +
          `l${pair(-ax * chip, -ay * chip)}z`,
      );
      return;
    }
    const [body, facet] = stone(rng, size, 0.68);
    plate.shade += put(`m.5 .5${body}`);
    plate.light += put(facet);
  });
  if (masonry) return;
  // Dry grass keeps a foothold in the open gravel.
  plate.scatter(
    46,
    (put) => {
      plate.body += put(tuft(rng, rng.range(3.4, 5.8), rng.int(3, 5)));
    },
    { open: true },
  );
}

interface INaturalPlate {
  readonly seed: number;
  readonly phase: number;
  readonly paint: (plate: Plate) => void;
  /** Opacity of the stain, shade, body and light layers. */
  readonly tone: readonly [number, number, number, number];
}

const NATURAL: Readonly<Record<NaturalGround, INaturalPlate>> = {
  grass: { seed: 1, phase: 0.6, paint: meadow, tone: [0.06, 0.34, 0.24, 0.46] },
  woods: {
    seed: 2,
    phase: 1.9,
    paint: forestFloor,
    tone: [0.08, 0.34, 0.21, 0.36],
  },
  field: { seed: 3, phase: 2.4, paint: crops, tone: [0.07, 0.28, 0.34, 0.55] },
  swamp: { seed: 4, phase: 3.3, paint: marsh, tone: [0.08, 0.42, 0.24, 0.42] },
  rough: {
    seed: 5,
    phase: 4.1,
    paint: (plate) => broken(plate, false),
    tone: [0.07, 0.34, 0.22, 0.5],
  },
  rubble: {
    seed: 6,
    phase: 5.2,
    paint: (plate) => broken(plate, true),
    tone: [0.08, 0.36, 0.22, 0.48],
  },
};

export const isNaturalGround = (kind: string): kind is NaturalGround =>
  kind in NATURAL;

/** Sunlit clearings run on under every natural material, joining them. */
function clearings(): string {
  const rng = createSceneryRandom(61, 23, 40);
  let d = '';
  for (let i = 0; i < 20; i++)
    d += wrapGroundBrush(
      rng.int(0, WIDTH - 1),
      rng.int(0, HEIGHT - 1),
      blob(rng, rng.range(14, 34), rng.range(7, 16), 0.35),
      50,
    );
  return d;
}

const CLEARINGS = clearings();

/** Contents of one natural plate, painted from the soil upward. */
export function NaturalGroundMarks({
  kind,
}: {
  readonly kind: NaturalGround;
}): React.ReactElement {
  const { seed, phase, paint, tone } = NATURAL[kind];
  const { light, dark } = terrainInk[kind];
  const plate = new Plate(seed, phase);
  paint(plate);
  const [stain, shade, body, glint] = tone;
  return (
    <>
      <path d={CLEARINGS} fill={light} opacity={0.1} />
      <path d={plate.stain} fill={dark} opacity={stain} />
      {kind === 'field' && (
        <g fill="none" strokeWidth={1.7}>
          <path d={furrows(0)} stroke={dark} opacity={0.2} />
          <path d={furrows(2)} stroke={light} opacity={0.22} />
        </g>
      )}
      <path d={plate.body} fill={dark} opacity={body} />
      <path d={plate.shade} fill={dark} opacity={shade} />
      <path d={plate.light} fill={light} opacity={glint} />
    </>
  );
}
