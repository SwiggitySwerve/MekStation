/**
 * Flamer, Arrow IV and Streak, ported unchanged from the weapon study, and
 * the rocket launcher, redrawn as one sleeved pack on 2026-12-18.
 * @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md
 */
import {
  M,
  type P,
  type Sculpt,
} from '@/components/gameplay/miniatureWorkshop/sculpture/sculpt';

import { breech, muzzle, plate, shaft, type IModuleOptions } from './guns';
import { cells, rack, rackShape, roundedSection } from './racks';

const { Frame: dark, Armor: blue, Weapon: steel } = M;

export function flamer(
  f: Sculpt,
  { variant, recessedNozzle }: IModuleOptions,
): void {
  // Extended range: the duct, bell and pilot reach further forward.
  const reach = variant === 'er' ? 1.1 : 0;
  breech(f, 2.26, 2.66, 2.15);
  shaft(f, 'root', steel, 2.33, 3.13, 0.927, 0.103);
  // The duct and bell are capped solids. On a refitted gun end both
  // inside the retaining band, behind the hollow portion of the crown.
  // Keep the original positions when reproducing published assemblies.
  const bandEnd = 4.94 + reach;
  const throat = bandEnd - 0.06;
  shaft(
    f,
    'duct',
    dark,
    2.61,
    recessedNozzle ? throat : 5.32 + reach,
    0.662,
    0.029,
  );
  for (let j = 0; j < 6; j++) {
    const frame = f.frame('guard-' + j, [0, 0, 0], { roll: j * 60 });
    frame.rail(
      'leaf',
      steel,
      [0, 2.92, 0.78],
      [0, 4.83, 1.117],
      0.267,
      0.385,
      0.047,
      [1, 0, 0],
    );
  }
  f.lathe(
    'bell',
    dark,
    [0, 4.05 + reach, 0],
    [0, recessedNozzle ? throat : 5.44 + reach, 0],
    [
      [0, 0.633],
      [0.29, 0.93],
      [0.57, 1.068],
      [1, 1.07],
    ],
    f.close ? 20 : 12,
  );
  shaft(f, 'band', steel, 4.64 + reach, bandEnd, 1.19, 0.038);
  muzzle(f, 5.56 + reach, 1.139, 0, 'flamer');
  const pilot = f.frame('pilot', [0, 0, -1.172]);
  shaft(pilot, 'line', steel, 2.05, 5.85 + reach, 0.211, 0.017, 10);
  shaft(pilot, 'jet', dark, 5.37 + reach, 5.943 + reach, 0.255, 0.041, 10);
  if (reach) shaft(f, 'wrap', blue, 4.88, 5.1, 0.74, 0.02);
}

export function arrow(f: Sculpt): void {
  plate(f, 'heel', dark, 0, 1.34, 2.85, 2.85, 0.27, 0.075);
  plate(f, 'socket', steel, 0.39, 1.19, 3.54, 3.54, 0.41, 0.083);
  plate(f, 'container', dark, 1.08, 6.48, 3.75, 3.75, 0.34, 0.091);
  plate(f, 'armor', blue, 1.23, 6.09, 3.91, 3.91, 0.69, 0.071);
  for (const [k, y] of [1.6, 5.53].entries())
    plate(f, 'strap' + k, steel, y, y + 0.291, 3.973, 3.973, 0.473, 0.037);
  const r = 1.712;
  shaft(f, 'collar', steel, 6.35, 6.63, 1.845, 0.05, 16);
  shaft(f, 'case', dark, 6.46, 6.69, 1.736, 0.042, 16);
  muzzle(f, 7.92, r, 0, 'arrow');
  for (const side of [-1, 1]) {
    const rail = f.frame('guide' + side, [side * 1.71, 0, 0]);
    plate(rail, 'cheek', steel, 6.06, 8.03, 0.46, 1.19, 0.109, 0.08);
    if (f.close)
      for (let i = 0; i < 3; i++)
        rail.block(
          'grip' + i,
          dark,
          [side * 0.21, 6.53 + i * 0.494, 0],
          [0.082, 0.226, 0.835],
          0.027,
          0.08,
        );
    f.block(
      'spine' + side,
      dark,
      [side * 0.86, 3.71, 1.929],
      [0.304, 3.48, 0.117],
      0.04,
      0.05,
    );
  }
}

export function streak(f: Sculpt, opts: IModuleOptions): void {
  rack(f, opts);
  const { end: y, h } = rackShape(opts),
    z = h / 2;
  // The taller LRM box seats the seeker lower, inside its size class.
  const sub = f.frame('seeker', [
    0,
    0,
    z + (opts.variant === 'lrm' ? -0.06 : 0.12),
  ]);
  plate(sub, 'hood', dark, y - 1.62, y - 0.22, 1.28, 0.693, 0.178, 0.073);
  shaft(sub, 'eye-ring', steel, y - 0.338, y - 0.053, 0.286, 0.04, 12);
  shaft(sub, 'lens', M.Eye, y - 0.096, y - 0.031, 0.158, 0.017, 12);
}

/** Rocket launcher: a light disposable pack. One thin steel sleeve with
 * corners rounded to the tube radius wraps the rockets, five abreast; their
 * mouths are one flush face of round bores, one per rocket, and two raised
 * clamp bands hold the sleeve to the bulkhead. It has the outline of a
 * bundle in a skin, with no armoured box, housings or framed face, unlike
 * an LRM or MRM. */
export function rocket(f: Sculpt, { rating }: IModuleOptions): void {
  const n = rating!;
  const cols = 5,
    rows = Math.ceil(n / cols);
  const pitch = 0.72,
    r = 0.34;
  const w = (cols - 1) * pitch + 2 * r,
    h = (rows - 1) * pitch + 2 * r;
  const stop = 4.23 + 0.08 * n,
    from = 1.36;
  plate(f, 'saddle', steel, 0, 1.37, 2.65, Math.min(h * 0.9, 2.3), 0.21, 0.086);
  plate(f, 'bulkhead', blue, 0.81, 1.49, w + 0.3, h + 0.3, 0.32, 0.058);
  const steps = f.close ? 4 : 1;
  /** A rounded band between two stations, bevelled at both ends. */
  const hoop = (
    name: string,
    paint: M,
    y0: number,
    y1: number,
    grow: number,
    bevel: number,
  ) => {
    const ring = (y: number, inset: number) =>
      roundedSection(
        w + 2 * (grow - inset),
        h + 2 * (grow - inset),
        r + grow - inset,
        steps,
      ).map(([x, z]): P => [x, y, z]);
    f.loft(
      name,
      paint,
      bevel
        ? [
            ring(y0, bevel),
            ring(y0 + bevel, 0),
            ring(y1 - bevel, 0),
            ring(y1, bevel),
          ]
        : [ring(y0, 0), ring(y1, 0)],
      true,
    );
  };
  // The face is as deep as one cell's bore; the sleeve meets its back.
  const step = Math.min(w / cols, h / rows);
  const back = stop - step * 0.52;
  hoop('sleeve', steel, from, back + 0.01, 0, 0);
  cells(f, { n, cols, width: w, height: h, depth: stop, corner: r });
  for (const [k, y] of [from + 0.55, stop - 1.05].entries()) {
    hoop('band' + k, blue, y, y + 0.36, 0.06, f.close ? 0.03 : 0);
    if (f.close)
      for (const side of [-1, 1])
        f.block(
          'latch' + k + side,
          steel,
          [side * (w * 0.5 + 0.09), y + 0.18, 0],
          [0.08, 0.22, Math.min(0.5, h * 0.4)],
          0.02,
          0.05,
        );
  }
}
