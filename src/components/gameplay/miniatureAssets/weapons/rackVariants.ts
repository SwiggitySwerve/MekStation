/** @spec openspec/changes/artist-model-hotswap-no-procedural-fallback/specs/unit-sprite-system/spec.md */
import {
  M,
  type P,
  type Sculpt,
} from '@/components/gameplay/miniatureWorkshop/sculpture/sculpt';

import { plate, shaft, type IModuleOptions } from './guns';
import { DEFAULT_BORE } from './rackCells';
import { rackBody, rackShape } from './racks';
const { Armor: blue, Frame: graphite, Weapon: steel, Eye: glass } = M;

const ROWS_HIGH = [0, 1.9, 2.75, 3.3, 3.55, 3.75] as const;

/** A horizontal or slanted bar between two points: a rod at studio detail,
 * a plain lathe on the board. */
function bar(
  f: Sculpt,
  name: string,
  paint: M,
  from: P,
  to: P,
  r: number,
  bevel: number,
): void {
  if (f.close) f.rod(name, paint, from, to, r, bevel, 12);
  else
    f.lathe(
      name,
      paint,
      from,
      to,
      [
        [0, r],
        [1, r],
      ],
      8,
    );
}

/** Multi-missile launcher: a short box between SRM and LRM depth, with the
 * ammunition selector drum across the roof and twin feed chutes. */
function mml(f: Sculpt, { rating }: IModuleOptions): void {
  const n = rating!;
  const cols = n === 7 ? 4 : 3;
  const h = ROWS_HIGH[Math.ceil(n / cols)];
  const w = 3.95,
    end = 4.62 + 0.13 * n;
  rackBody(f, { n, cols, w, h, end });
  const y = 2.05,
    z = h * 0.5 + 0.2;
  bar(f, 'selector', steel, [-w * 0.36, y, z], [w * 0.36, y, z], 0.27, 0.05);
  for (const s of [-1, 1]) {
    bar(
      f,
      'selector-cap' + s,
      blue,
      [s * w * 0.36, y, z],
      [s * w * 0.42, y, z],
      0.33,
      0.04,
    );
    f.block(
      'chute' + s,
      graphite,
      [s * w * 0.27, y + 0.62, z - 0.02],
      [0.36, 1.05, 0.2],
      0.04,
      0.08,
    );
  }
}

/** Medium-range rack: a shallow, wide box of small unguided tubes behind a
 * deep armoured visor. */
function mrm(f: Sculpt, { rating }: IModuleOptions): void {
  const n = rating!;
  const cols = n <= 20 ? 5 : n === 30 ? 6 : 8;
  const rows = Math.ceil(n / cols);
  const w = n <= 10 ? 3.95 : 4.45,
    h = rows === 2 ? 2.3 : rows === 4 ? 3.45 : 3.75;
  const end = 4.05 + 0.035 * n;
  rackBody(f, { n, cols, w, h, end });
  const reach = 0.62,
    y = end + reach * 0.5 - 0.05,
    t = 0.13;
  for (const s of [-1, 1]) {
    f.block(
      'visor-top' + s,
      blue,
      [0, y, s * (h * 0.5 - t * 0.5 + 0.03)],
      [w + 0.04, reach, t],
      0.03,
      0.1,
    );
    f.block(
      'visor-side' + s,
      blue,
      [s * (w * 0.5 - t * 0.5 + 0.03), y, 0],
      [t, reach, h - 0.05],
      0.03,
      0.1,
    );
  }
}

/** One large guided missile: a single wide bore with the warhead in view
 * and a guidance housing on the roof. */
function thunderbolt(f: Sculpt, { rating }: IModuleOptions): void {
  const k = Math.max(0, Math.min(3, rating! / 5 - 1));
  const w = 2.75 + 0.32 * k,
    h = 2.6 + 0.3 * k,
    end = 5.9 + 0.55 * k;
  rackBody(f, { n: 1, cols: 1, w, h, end });
  // The face opening, as `face` and `cells` size it.
  const step = Math.min(w - 0.033 - 0.28, h - 0.061 - 0.28);
  const bore = step * DEFAULT_BORE,
    back = end - step * 0.52;
  f.lathe(
    'warhead',
    blue,
    [0, back + 0.02, 0],
    [0, end + 0.34, 0],
    f.close
      ? [
          [0, bore * 0.8],
          [0.35, bore * 0.79],
          [0.62, bore * 0.6],
          [0.85, bore * 0.3],
          [1, bore * 0.08],
        ]
      : [
          [0, bore * 0.8],
          [0.45, bore * 0.75],
          [1, bore * 0.12],
        ],
    f.close ? 20 : 10,
  );
  shaft(f, 'seeker', glass, end + 0.27, end + 0.37, bore * 0.13, 0.01, 8);
  plate(
    f,
    'guidance',
    steel,
    end - 2.2,
    end - 0.7,
    w * 0.42,
    0.42,
    0.12,
    0.05,
    h * 0.5 + 0.16,
  );
}

/** A hollow round sleeve ahead of a single opening. */
function sleeve(
  f: Sculpt,
  from: number,
  to: number,
  outer: number,
  inner: number,
) {
  f.lathe(
    'sleeve',
    steel,
    [0, from, 0],
    [0, to, 0],
    [
      [0, outer],
      [0.92, outer],
      [1, outer * 0.94],
      [1, inner],
      [0.04, inner],
    ],
    f.close ? 24 : 12,
  );
}

/** NARC beacon launcher: a compact box with one round launch sleeve and
 * the barbed beacon dart in view. */
function narc(f: Sculpt): void {
  const w = 2.45,
    h = 2.25,
    end = 4.25;
  rackBody(f, { n: 1, cols: 1, w, h, end });
  const step = Math.min(w - 0.033 - 0.28, h - 0.061 - 0.28);
  const bore = step * DEFAULT_BORE;
  sleeve(f, end - 0.12, end + 1.05, bore * 1.28, bore * 0.98);
  shaft(f, 'band', blue, end + 0.35, end + 0.6, bore * 1.33, 0.02);
  f.lathe(
    'dart',
    steel,
    [0, end - 0.6, 0],
    [0, end + 0.82, 0],
    [
      [0, bore * 0.42],
      [0.55, bore * 0.42],
      [0.7, bore * 0.6],
      [0.78, bore * 0.3],
      [1, bore * 0.04],
    ],
    f.close ? 16 : 8,
  );
}

/** Advanced tactical missiles: tubes in rows of three in a narrower box,
 * under a sloped armoured hood with guide fins either side of the face. */
function atm(f: Sculpt, { rating }: IModuleOptions): void {
  const n = rating!;
  const rows = Math.ceil(n / 3);
  const w = 3.3,
    h = ROWS_HIGH[Math.min(rows, 4)] - (rows === 4 ? 0.1 : 0),
    end = 4.85 + 0.07 * n;
  rackBody(f, { n, cols: 3, w, h, end });
  const hood = f.frame('hood', [0, end - 0.55, h * 0.5 + 0.06], { pitch: 14 });
  hood.block('plate', blue, [0, 0, 0], [w * 0.92, 1.1, 0.16], 0.04, 0.1);
  for (const s of [-1, 1])
    f.block(
      'fin' + s,
      steel,
      [s * (w * 0.5 + 0.02), end - 0.25, 0],
      [0.1, 0.7, h * 0.72],
      0.02,
      0.06,
    );
}

/** Torpedo racks: a narrower LRM or SRM box with twin ballast pods along
 * its flanks and a sealing frame around the face. */
function torpedo(f: Sculpt, { rating, size }: IModuleOptions): void {
  const n = rating!;
  // Long-range torpedoes come in fives (LRT 5-20), short ones in twos (SRT
  // 2-6). A narrower box leaves room for the pods inside the class width.
  const shape = {
    ...rackShape({ size, rating: n, variant: n % 5 === 0 ? 'lrm' : 'srm' }),
    w: 3.5,
  };
  rackBody(f, shape);
  const { w, h, end } = shape;
  for (const s of [-1, 1]) {
    const pod = f.frame('pod' + s, [s * (w * 0.5 + 0.05), 0, -h * 0.22]);
    pod.lathe(
      'hull',
      steel,
      [0, 1.3, 0],
      [0, end - 0.25, 0],
      f.close
        ? [
            [0, 0.06],
            [0.05, 0.19],
            [0.12, 0.22],
            [0.86, 0.22],
            [0.95, 0.17],
            [1, 0.05],
          ]
        : [
            [0, 0.1],
            [0.1, 0.22],
            [0.9, 0.22],
            [1, 0.08],
          ],
      f.close ? 12 : 8,
    );
  }
  // An open sealing frame around the face; the tubes stay in view.
  for (const s of [-1, 1]) {
    f.block(
      'seal-top' + s,
      blue,
      [0, end - 0.02, s * (h * 0.5 - 0.02)],
      [w + 0.03, 0.16, 0.1],
      0.02,
      0.05,
    );
    f.block(
      'seal-side' + s,
      blue,
      [s * (w * 0.5 - 0.02), end - 0.02, 0],
      [0.1, 0.16, h - 0.05],
      0.02,
      0.05,
    );
  }
}

/** Extended-range LRM: the LRM box stretched for its long tubes, with two
 * painted booster bands around the body. */
function extended(f: Sculpt, { rating, size }: IModuleOptions): void {
  const base = rackShape({ size, rating, variant: 'lrm' });
  const end = base.end + 1.3;
  rackBody(f, { ...base, end });
  for (const [i, y] of [2.25, end - 2.45].entries())
    plate(
      f,
      'booster' + i,
      blue,
      y,
      y + 0.32,
      base.w + 0.05,
      base.h + 0.05,
      0.34,
      0.03,
    );
}

/** Mech mortar: a short box of wide tubes, one per shell in a salvo, on a
 * spade base with elevation arcs either side. */
export function mortar(f: Sculpt, { rating }: IModuleOptions): void {
  const n = rating ?? 1;
  const cols = Math.min(n, 2),
    w = 3.1,
    h = n > 2 ? 2.9 : 1.8,
    end = 3.75;
  rackBody(f, { n, cols, w, h, end });
  plate(f, 'spade', steel, 0.3, 2.9, 3.3, 0.24, 0.08, 0.04, -h * 0.5 - 0.1);
  for (const s of [-1, 1])
    f.block(
      'arc' + s,
      blue,
      [s * (w * 0.5 + 0.07), 2.3, 0],
      [0.13, 1.5, h * 0.78],
      0.03,
      0.35,
    );
}

/** Vehicular grenade launcher: one short wide tube on a squat box with an
 * ammunition hopper on top. */
export function grenade(f: Sculpt): void {
  const w = 2.1,
    h = 1.8,
    end = 3.55;
  rackBody(f, { n: 1, cols: 1, w, h, end });
  const step = Math.min(w - 0.033 - 0.28, h - 0.061 - 0.28);
  const bore = step * DEFAULT_BORE;
  sleeve(f, end - 0.1, end + 0.55, bore * 1.3, bore * 0.98);
  f.block(
    'hopper',
    steel,
    [0, 1.9, h * 0.5 + 0.3],
    [1.2, 1.1, 0.55],
    0.05,
    0.15,
  );
}

export const LAUNCHERS: Readonly<
  Record<string, (f: Sculpt, options: IModuleOptions) => void>
> = { mml, mrm, thunderbolt, narc, atm, torpedo, extended };
