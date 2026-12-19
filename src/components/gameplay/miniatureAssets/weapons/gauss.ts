/** @spec openspec/changes/artist-model-hotswap-no-procedural-fallback/specs/unit-sprite-system/spec.md */
import {
  M,
  type Sculpt,
} from '@/components/gameplay/miniatureWorkshop/sculpture/sculpt';

import { breech, muzzle, plate, shaft, type IModuleOptions } from './guns';
const { Frame: dark, Weapon: metal, Armor: paint } = M;

interface IGaussShape {
  readonly end: number;
  readonly r: number;
  readonly L: number;
  readonly w: number;
  readonly h: number;
  readonly small?: boolean;
}

/** Gauss weapons outside the reviewed four, by variant and size class. */
const GAUSS_SHAPES: Readonly<Record<string, (size: number) => IGaussShape>> = {
  magshot: () => ({ end: 5.3, r: 0.36, L: 1.8, w: 1.9, h: 1.75, small: true }),
  'silver-bullet': () => ({ end: 10.3, r: 0.69, L: 2.96, w: 3.44, h: 2.96 }),
  'improved-heavy': () => ({ end: 11.6, r: 0.86, L: 3.1, w: 3.6, h: 3.05 }),
  hyper: (size) =>
    size >= 3
      ? { end: 10.6, r: 0.74, L: 2.96, w: 3.44, h: 2.96 }
      : { end: 9.6, r: 0.64, L: 2.8, w: 3.2, h: 2.8 },
};

export function gauss(f: Sculpt, { variant, size }: IModuleOptions): void {
  const own =
    variant !== undefined && Object.hasOwn(GAUSS_SHAPES, variant)
      ? GAUSS_SHAPES[variant](size)
      : undefined;
  const small = variant === 'ap' || own?.small === true,
    light = variant === 'light',
    heavy = variant === 'heavy';
  const end = own
    ? own.end
    : small
      ? 6.45
      : light
        ? 9.21
        : heavy
          ? 11.37
          : 10.92;
  const r = own ? own.r : small ? 0.475 : light ? 0.599 : heavy ? 0.832 : 0.716;
  const L = own ? own.L : small ? 2.2 : 2.96;
  breech(
    f,
    L,
    own ? own.w : small ? 2.35 : 3.44,
    own ? own.h : small ? 2.15 : 2.96,
  );
  const start = L + 0.03,
    stop = end - 1.29;
  shaft(f, 'liner', metal, start, end - 1.12 * r, r, 0.04);
  const count = f.close ? (small ? 5 : 8) : small ? 2 : 4;
  const s = (stop - start - 0.35) / count;
  for (let i = 0; i < count; i++) {
    const t = start + 0.22 + s * i;
    shaft(
      f,
      'coil' + i,
      dark,
      t,
      t + 0.761 * s,
      r * 1.36,
      0.032,
      f.close ? 16 : 10,
    );
    if (f.close)
      shaft(
        f,
        'rib' + i,
        metal,
        t + 0.2 * s,
        t + 0.343 * s,
        r * 1.385,
        0.014,
        16,
      );
  }
  for (const side of [-1, 1]) {
    const lateral = f.frame('outer-' + side, [side * 1.67 * r, 0, 0]);
    plate(
      lateral,
      'rail',
      metal,
      L - 0.15,
      stop + 0.25,
      r * 0.72,
      r * 1.87,
      0.12,
      0.06,
    );
    plate(
      lateral,
      'channel',
      dark,
      L + 0.21,
      stop - 0.04,
      r * 0.87,
      r * 0.95,
      0.09,
      0.034,
    );
    if (f.close)
      plate(
        lateral,
        'stripe',
        paint,
        L + 0.47,
        stop - 0.21,
        r * 0.9,
        r * 0.31,
        0.042,
        0.022,
      );
  }
  for (const [j, y] of [start + 0.03, stop - 0.28].entries()) {
    plate(f, 'brace-' + j, dark, y, y + 0.34, r * 4.222, r * 3.12, 0.27, 0.065);
    if (f.close)
      plate(
        f,
        'collar-' + j,
        metal,
        y + 0.068,
        y + 0.198,
        r * 4.244,
        r * 3.178,
        0.251,
        0.031,
      );
  }
  shaft(f, 'sleeve', metal, stop - 0.11, end - 1.095 * r, r * 1.245, 0.061);
  if (variant === 'silver-bullet')
    f.lathe(
      'choke',
      dark,
      [0, stop - 0.9, 0],
      [0, end - r * 1.05, 0],
      [
        [0, r * 1.3],
        [0.45, r * 1.45],
        [0.8, r * 1.85],
        [1, r * 1.9],
      ],
      f.close ? 20 : 12,
    );
  if (variant === 'silver-bullet')
    shaft(f, 'choke-band', paint, stop - 0.95, stop - 0.7, r * 1.36, 0.02);
  muzzle(
    f,
    end,
    r * 1.297,
    0,
    variant === 'silver-bullet' ? 'scatter' : 'gauss',
  );
  if (own) gaussFittings(f, variant!, L, start, stop, r);
}

/** The tell of each added gauss weapon: a Magshot's side magazine, the
 * improved heavy rifle's power cables, the hyper-assault rifle's vented
 * shroud. The Silver Bullet's tell is its flared choke above. */
function gaussFittings(
  f: Sculpt,
  variant: string,
  L: number,
  start: number,
  stop: number,
  r: number,
): void {
  if (variant === 'magshot') {
    const drum = f.frame('magazine', [-1.05, 0, -0.1]);
    shaft(drum, 'body', paint, L - 1.2, L + 0.9, 0.3, 0.1, f.close ? 16 : 10);
  }
  if (variant === 'improved-heavy')
    for (const s of [-1, 1]) {
      const cable = f.frame('cable' + s, [s * r * 0.95, 0, r * 1.68]);
      shaft(cable, 'line', paint, L - 0.1, stop - 0.2, r * 0.13, 0.02, 8);
    }
  if (variant === 'hyper') {
    for (const s of [-1, 1])
      plate(
        f,
        'shroud' + s,
        paint,
        start + 0.45,
        stop - 0.45,
        r * 2.3,
        r * 0.28,
        0.06,
        0.03,
        s * r * 1.45,
      );
    if (f.close)
      for (let j = 0; j < 5; j++)
        for (const s of [-1, 1])
          f.block(
            'vent' + s + '-' + j,
            dark,
            [0, start + 0.8 + j * ((stop - start - 1.6) / 4), s * r * 1.6],
            [r * 1.6, 0.14, 0.05],
            0.01,
            0.05,
          );
  }
}

/** Rifle (Cannon): a plain tapered barrel with a bore evacuator, no brake. */
