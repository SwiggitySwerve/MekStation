/**
 * Last placement for a tappable name whose ordinary slots are all taken: the
 * nearest clear plate a connector of straight runs can still reach.
 *
 * Every wall that can stop a plate or a run is the edge of a known rectangle,
 * so both searches only visit those edges. That finds lanes a fixed step
 * would miss.
 */
import type { ILabelPoint, ILabelRect } from './labelTypes';

/** Turns a connector may take before its unit is no longer obvious. */
const MAX_TURNS = 3;
/** Each turn weighs as much as this many CSS px of extra connector. */
const TURN_COST_PX = 12;
/** Half the outlined connector, plus the room other connectors keep. */
const LINE_PAD = 2;
/** The connector starts this far from a plate's rounded corner. */
const CORNER = 4;
const NUDGE = 0.01;

type Box = readonly [left: number, top: number, right: number, bottom: number];

export interface ILabelRoutePlan {
  readonly rect: ILabelRect;
  readonly leader: {
    readonly from: ILabelPoint;
    readonly bends: readonly ILabelPoint[];
    readonly to: ILabelPoint;
  };
}

export interface ILabelRoutes {
  /** Nearest connected plate of this size that passes `clear`, or null. */
  plan(
    width: number,
    height: number,
    clear: (rect: ILabelRect) => boolean,
  ): ILabelRoutePlan | null;
}

const boxOf = (r: ILabelRect, pad = 0): Box => [
  r.x - pad,
  r.y - pad,
  r.x + r.width + pad,
  r.y + r.height + pad,
];

/** Distinct coordinates within the limits, ascending. */
function lines(values: readonly number[], low: number, high: number): number[] {
  return values
    .filter((v) => v >= low && v <= high)
    .sort((a, b) => a - b)
    .filter((v, i, all) => i === 0 || v - all[i - 1] > 1e-4);
}

/**
 * Trace every connector out of one model. `obstacles` stop both the plate and
 * its connector; the model itself stops only the plate.
 */
export function labelRoutes(
  model: ILabelRect,
  obstacles: readonly ILabelRect[],
  viewport: ILabelRect,
): ILabelRoutes {
  const view = boxOf(viewport, -LINE_PAD);
  const own = boxOf(model, -1);
  const near = obstacles.filter((o) => {
    const b = boxOf(o, LINE_PAD);
    return b[0] < view[2] && b[2] > view[0] && b[1] < view[3] && b[3] > view[1];
  });
  const walls = near.map((o) => boxOf(o, LINE_PAD));
  const axis = (side: 0 | 1) =>
    lines(
      [
        ...walls.flatMap((w) => [w[side], w[side + 2]]),
        own[side],
        own[side + 2],
        (own[side] + own[side + 2]) / 2,
        view[side],
        view[side + 2],
      ],
      view[side],
      view[side + 2],
    );
  const xs = axis(0);
  const ys = axis(1);
  const columns = xs.length;
  const size = columns * ys.length;

  // A run between two neighbouring lines is wholly free or wholly blocked.
  const point = new Uint8Array(size);
  const right = new Uint8Array(size);
  const down = new Uint8Array(size);
  for (const [l, t, r, b] of walls) {
    for (let y = 0; y < ys.length; y++) {
      const onRow = ys[y] > t && ys[y] < b;
      const acrossRow = y + 1 < ys.length && ys[y] < b && ys[y + 1] > t;
      if (!onRow && !acrossRow) continue;
      for (let x = 0; x < columns; x++) {
        const at = y * columns + x;
        const onColumn = xs[x] > l && xs[x] < r;
        if (onRow && onColumn) point[at] = 1;
        if (acrossRow && onColumn) down[at] = 1;
        if (onRow && x + 1 < columns && xs[x] < r && xs[x + 1] > l)
          right[at] = 1;
      }
    }
  }

  // Shortest way to each crossing with a given number of runs. The first
  // index is the direction of the last run: 0 along a row, 1 along a column.
  type Runs = { readonly cost: Float64Array; readonly from: Int32Array };
  const start = new Float64Array(size).fill(Infinity);
  for (let at = 0; at < size; at++) {
    const x = xs[at % columns];
    const y = ys[Math.floor(at / columns)];
    if (point[at]) continue;
    if (x >= own[0] && x <= own[2] && y >= own[1] && y <= own[3]) start[at] = 0;
  }
  const extend = (before: Float64Array, vertical: boolean): Runs => {
    const cost = new Float64Array(size).fill(Infinity);
    const from = new Int32Array(size).fill(-1);
    const step = vertical ? columns : 1;
    const stops = vertical ? ys : xs;
    const blocked = vertical ? down : right;
    for (let row = 0; row < (vertical ? columns : ys.length); row++) {
      const first = vertical ? row : row * columns;
      for (const forward of [true, false]) {
        let best = Infinity;
        let origin = -1;
        for (let i = 0; i < stops.length; i++) {
          const k = forward ? i : stops.length - 1 - i;
          const at = first + k * step;
          if (i > 0) {
            const edge = forward ? at - step : at;
            if (blocked[edge]) best = Infinity;
            else best += Math.abs(stops[k] - stops[forward ? k - 1 : k + 1]);
          }
          if (before[at] < best) {
            best = before[at];
            origin = at;
          }
          if (best < cost[at]) {
            cost[at] = best;
            from[at] = origin;
          }
        }
      }
    }
    return { cost, from };
  };
  const levels: Runs[][] = [];
  for (let run = 0; run <= MAX_TURNS; run++) {
    levels.push(
      [false, true].map((vertical) =>
        extend(
          run === 0 ? start : levels[run - 1][vertical ? 0 : 1].cost,
          vertical,
        ),
      ),
    );
  }
  const at = (index: number): ILabelPoint => ({
    x: xs[index % columns],
    y: ys[Math.floor(index / columns)],
  });

  /** The connector to one plate edge, or null when it would cross the plate. */
  const trace = (
    from: ILabelPoint,
    index: number,
    run: number,
    vertical: boolean,
    plate: Box,
  ): ILabelRoutePlan['leader'] | null => {
    const points: ILabelPoint[] = [];
    let node = index;
    let direction = vertical;
    for (let r = run; r >= 0; r--) {
      node = levels[r][direction ? 1 : 0].from[node];
      points.push(at(node));
      direction = !direction;
    }
    const all = [from, ...points].filter(
      (p, i, list) =>
        i === 0 || Math.hypot(p.x - list[i - 1].x, p.y - list[i - 1].y) > 1e-3,
    );
    for (let i = 1; i < all.length - 1; i++) {
      const [a, b] = [all[i], all[i + 1]];
      if (
        Math.min(a.x, b.x) - LINE_PAD < plate[2] &&
        Math.max(a.x, b.x) + LINE_PAD > plate[0] &&
        Math.min(a.y, b.y) - LINE_PAD < plate[3] &&
        Math.max(a.y, b.y) + LINE_PAD > plate[1]
      )
        return null;
    }
    if (all.length < 2) return null;
    return { from, bends: all.slice(1, -1), to: all[all.length - 1] };
  };

  /** Cheapest connector into one plate, entering any of its four edges. */
  const reach = (plate: Box, limit: number) => {
    let cost = limit;
    let leader: ILabelRoutePlan['leader'] | null = null;
    for (const vertical of [true, false]) {
      const across = vertical ? xs : ys;
      const along = vertical ? ys : xs;
      const side = vertical ? 0 : 1;
      const step = vertical ? columns : 1;
      const blocked = vertical ? down : right;
      for (let i = 0; i < across.length; i++) {
        if (across[i] < plate[side] + CORNER) continue;
        if (across[i] > plate[side + 2] - CORNER) break;
        const first = vertical ? i : i * columns;
        for (const before of [true, false]) {
          // The nearest crossing outside this edge, with a free last run.
          const edge = plate[1 - side + (before ? 0 : 2)];
          let k = -1;
          if (before) {
            for (let j = 0; j < along.length && along[j] <= edge; j++) k = j;
          } else k = along.findIndex((v) => v >= edge);
          if (k < 0) continue;
          const gate = before ? k : k - 1;
          if (gate < 0 || gate + 1 >= along.length) continue;
          if (along[k] !== edge && blocked[first + gate * step]) continue;
          const node = first + k * step;
          for (let run = 0; run < levels.length; run++) {
            const total =
              levels[run][vertical ? 1 : 0].cost[node] +
              Math.abs(edge - along[k]) +
              run * TURN_COST_PX;
            if (total >= cost) continue;
            const from = vertical
              ? { x: across[i], y: edge }
              : { x: edge, y: across[i] };
            const found = trace(from, node, run, vertical, plate);
            if (!found) continue;
            cost = total;
            leader = found;
          }
        }
      }
    }
    return leader && { cost, leader };
  };

  return {
    plan(width, height, clear) {
      const solids = [...near, model].map((o) => boxOf(o, 1 + NUDGE));
      const spots = (side: 0 | 1, length: number) =>
        lines(
          [
            ...solids.flatMap((s) => [s[side] - length, s[side + 2]]),
            view[side],
            view[side + 2] - length,
            (own[side] + own[side + 2] - length) / 2,
          ],
          view[side],
          view[side + 2] - length,
        );
      const tops = spots(1, height);
      const plates = spots(0, width)
        .flatMap((x) => tops.map((y) => ({ x, y, width, height })))
        .map((rect) => {
          const [l, t, r, b] = boxOf(rect);
          const dx = Math.max(0, own[0] - r, l - own[2]);
          const dy = Math.max(0, own[1] - b, t - own[3]);
          return { rect, gap: Math.hypot(dx, dy) };
        })
        // A plate against its own model would hide it.
        .filter(({ gap }) => gap > 2)
        .sort((a, b) => a.gap - b.gap);
      let best: ILabelRoutePlan | null = null;
      let cost = Infinity;
      for (const { rect, gap } of plates) {
        // A connector is never shorter than the gap it crosses.
        if (gap >= cost) break;
        if (!clear(rect)) continue;
        const found = reach(boxOf(rect), cost);
        if (!found) continue;
        best = { rect, leader: found.leader };
        cost = found.cost;
      }
      return best;
    },
  };
}
