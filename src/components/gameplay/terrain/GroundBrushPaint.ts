/**
 * The brush shapes of every ground plate. Each is a relative path drawn from a
 * seeded stream, so marks can wrap at the repeat and none is a stamp.
 * @spec docs/features/playing-a-battle.md
 */
import type { ISceneryRandom } from '../tabletop/sceneryRandom';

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

export type Point = readonly [x: number, y: number];
export const fmt = (n: number): string => String(Math.round(n * 10) / 10);
export const pair = (x: number, y: number): string => {
  const second = fmt(y);
  return `${fmt(x)}${second.startsWith('-') ? '' : ' '}${second}`;
};
export const TURN = Math.PI * 2;

/** Closed, smooth outline with an uneven radius: soil, moss or a pool. */
export function blob(
  rng: ISceneryRandom,
  rx: number,
  ry: number,
  rough = 0.3,
): string {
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
export function blade(lean: number, height: number, base: number): string {
  const bend = lean * 0.25;
  return (
    `q${pair(bend, -height * 0.6)} ${pair(lean, -height)}` +
    `q${pair(bend - lean + base, height * 0.45)} ${pair(base - lean, height)}z`
  );
}

/** A fan of uneven blades; the outer ones bend further and stay shorter. */
export function tuft(
  rng: ISceneryRandom,
  size: number,
  blades: number,
): string {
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
export function leaf(rng: ISceneryRandom, length: number): string {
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
export function stone(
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

const tenth = (n: number): number => Math.round(n * 10) / 10;
const repeat = (n: number, size: number): number => ((n % size) + size) % size;

export interface IRibbon {
  /** Reach to either side of the line at its fullest. */
  readonly above: number;
  readonly below: number;
  /** Lower values hold the width for longer before the ends taper. */
  readonly taper?: number;
  /** How far the width strays along the way, for hollows and pools. */
  readonly stray?: number;
  /** Straight facets for fractures; soft bends otherwise. */
  readonly sharp?: boolean;
}

/** A closed mark which swells along a line and thins to nothing at its ends. */
export function ribbon(
  rng: ISceneryRandom,
  line: readonly Point[],
  { above, below, taper = 0.8, stray = 0.22, sharp = false }: IRibbon,
): string {
  const last = line.length - 1;
  const [ax, ay] = line[0];
  const [bx, by] = line[last];
  const long = Math.hypot(bx - ax, by - ay) || 1;
  // The normal facing down the board, away from the light.
  const side = bx < ax ? -1 : 1;
  const [nx, ny] = [(-(by - ay) / long) * side, ((bx - ax) / long) * side];
  const inner = line.slice(1, last);
  const edge = (reach: number): Point[] =>
    inner.map(([x, y], i) => {
      const full = Math.sin(((i + 1) / last) * Math.PI) ** taper;
      const w = reach * full * rng.range(1 - stray, 1 + stray);
      return [x + nx * w, y + ny * w];
    });
  const upper = [line[0], ...edge(-above), line[last]];
  const lower = [line[last], ...edge(below).reverse(), line[0]];

  const all = [...upper, ...lower];
  const middle = (axis: 0 | 1): number => {
    const values = all.map((point) => point[axis]);
    return Math.round((Math.min(...values) + Math.max(...values)) / 2);
  };
  const [cx, cy] = [middle(0), middle(1)];
  const margin =
    2 +
    Math.max(...all.flatMap(([x, y]) => [Math.abs(x - cx), Math.abs(y - cy)]));

  let [px, py] = [cx, cy];
  const step = (x: number, y: number): string => {
    const dy = tenth(y - py);
    return `${tenth(x - px)}${dy < 0 ? '' : ' '}${dy}`;
  };
  const move = (command: string, x: number, y: number): string => {
    const d = `${command}${step(x, y)}`;
    [px, py] = [tenth(x), tenth(y)];
    return d;
  };
  const trace = (points: readonly Point[]): string => {
    if (sharp)
      return points
        .slice(1)
        .map(([x, y]) => move('l', x, y))
        .join('');
    let d = '';
    for (let i = 1; i < points.length - 1; i++) {
      const [x, y] = points[i];
      const [ex, ey] = points[i + 1];
      const end = i === points.length - 2;
      d += move(
        `q${step(x, y)} `,
        end ? ex : (x + ex) / 2,
        end ? ey : (y + ey) / 2,
      );
    }
    return d;
  };
  const d = `${move('m', ...upper[0])}${trace(upper)}${trace(lower)}z`;
  return wrapGroundBrush(repeat(cx, WIDTH), repeat(cy, HEIGHT), d, margin);
}
