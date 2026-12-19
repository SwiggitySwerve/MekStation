/**
 * Imaginary miniature silhouettes in module units, ported unchanged from
 * the weapon study.
 * @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md
 */
import {
  M,
  type Sculpt,
} from '@/components/gameplay/miniatureWorkshop/sculpture/sculpt';

import { breech, muzzle, plate, shaft, type IModuleOptions } from './guns';

const { Frame: dark, Weapon: metal, Armor: paint } = M;

const acRadius: Record<number, number> = {
  2: 0.43,
  5: 0.56,
  10: 0.77,
  20: 1.04,
};
const acEnd: Record<number, number> = { 2: 10.36, 5: 9.84, 10: 9.37, 20: 8.68 };

export function autocannon(
  f: Sculpt,
  { rating, variant, size }: IModuleOptions,
): void {
  // Unrated cannon ids are rifles (Rifle, Cannon), not autocannons.
  if (rating === undefined) return rifle(f, size);
  const n = rating;
  const scatter = variant === 'lb-x';
  const light = variant === 'light',
    hyper = variant === 'hyper-velocity';
  // ProtoMech AC/4 has no reviewed bore; it takes a size between AC/2 and AC/5.
  const r = (acRadius[n] ?? 0.5) * (light ? 0.86 : hyper ? 0.8 : 1),
    end =
      (acEnd[n] ?? 7.4) -
      (scatter ? 0.46 : 0) -
      (light ? 2.1 : 0) +
      (hyper ? 1.5 : 0);
  const L = 2.64 + r * 0.77,
    w = 2.76 + r * 0.78;
  breech(f, L, w, 2.19 + r * 0.89);
  shaft(f, 'buffer', dark, L + 0.04, L + 0.87, 1.43 * r, 0.075);
  shaft(f, 'bearing', metal, L + 0.06, L + 0.46, 1.51 * r, 0.068);
  const shoulder = end - (scatter ? 1.37 : 1.004) * r;
  f.lathe(
    'tube',
    metal,
    [0, L + 0.41, 0],
    [0, shoulder, 0],
    [
      [0, r * 1.21],
      [0.18, r * 1.21],
      [0.32, r * 0.88],
      [0.85, r * 0.86],
      [1, r * 0.9],
    ],
    f.close ? 20 : 12,
  );
  for (const s of [-1, 1]) {
    const a = f.frame('side-' + s, [s * r * 1.18, 0, -0.28 * r]);
    plate(
      a,
      'slide',
      dark,
      L - 0.18,
      L + 1.42,
      0.44 * r + 0.28,
      0.72 * r + 0.17,
      0.122,
      0.05,
    );
    shaft(a, 'piston', metal, L + 0.22, L + 1.64, r * 0.194 + 0.059, 0.037, 10);
  }
  shaft(f, 'strap', dark, L + 1.24, L + 1.58, r * 1.37, 0.045);
  if (f.close)
    for (const k of [0, 1])
      shaft(
        f,
        'ridge-' + k,
        metal,
        L + 0.72 + k * 0.3,
        L + 0.856 + k * 0.3,
        1.31 * r,
        0.027,
        18,
      );
  if (scatter) {
    f.lathe(
      'choke',
      dark,
      [0, end - 2.15, 0],
      [0, shoulder + 0.076, 0],
      [
        [0, 1.035 * r],
        [0.12, 1.17 * r],
        [0.52, 1.33 * r],
        [0.63, 1.51 * r],
        [1, 1.53 * r],
      ],
      f.close ? 18 : 12,
    );
    for (let j = 0; j < 8; j++) {
      const frame = f.frame('slot' + j, [0, 0, 0], { roll: j * 45 });
      frame.rail(
        'land',
        metal,
        [0, end - 1.92, r * 1.13],
        [0, end - 0.35, r * 1.53],
        0.189,
        0.136,
        0.025,
        [1, 0, 0],
      );
    }
    muzzle(f, end, 1.665 * r, 0, 'scatter');
  } else {
    const y = end - r * 1.37 - 0.46;
    shaft(f, 'brake-seat', dark, y - 0.2, shoulder + 0.036, 1.095 * r, 0.051);
    const brake = f.frame('brake', [0, 0, 0]);
    // A light autocannon has a blast shroud in place of the brake ears.
    for (const side of light ? [] : [-1, 1]) {
      const x = r * 1.227 * side;
      const ear = brake.frame('ear' + side, [x, 0, 0]);
      plate(
        ear,
        'plate',
        metal,
        y,
        end - 0.35,
        r * 0.635,
        r * 1.18,
        0.093,
        0.062,
      );
      if (f.close)
        for (const i of [0, 1, 2]) {
          ear.block(
            'notch' + i,
            dark,
            [side * r * 0.317, y + 0.17 * r + i * 0.445 * r, 0],
            [0.062, 0.153 * r, 0.814 * r],
            0.02,
            0.08,
          );
        }
    }
    muzzle(f, end, 1.156 * r, 0, 'ac');
    if (variant === 'ultra') ultraJacket(f, L + 1.72, y - 0.32, r);
    if (light) {
      shaft(f, 'shroud', metal, y - 0.3, end - 0.3, r * 1.3, 0.04);
      for (let k = 0; k < 3; k++)
        shaft(
          f,
          'vent-' + k,
          dark,
          y + k * ((end - y - 0.4) / 3),
          y + 0.12 + k * ((end - y - 0.4) / 3),
          r * 1.34,
          0.01,
        );
    }
    // Hyper-velocity: stabiliser collars along the long tube.
    if (hyper)
      for (let k = 0; k < 3; k++) {
        const t = L + 2.0 + k * ((y - L - 2.6) / 2);
        shaft(
          f,
          'stabiliser-' + k,
          k === 0 ? paint : metal,
          t,
          t + 0.2,
          r * 1.32,
          0.02,
        );
      }
    // ProtoMech autocannon: a drum magazine on the left of the breech.
    if (variant === 'proto') {
      const drum = f.frame('drum', [-w * 0.5 - 0.05, 0, -0.2]);
      shaft(drum, 'body', paint, 0.5, L - 0.1, 0.32, 0.1, f.close ? 16 : 10);
    }
  }
}

/** Ultra autocannon: a slotted cooling jacket over the tube, coolant rods
 * along its flanks and a painted band ahead of the brake. */
function ultraJacket(f: Sculpt, from: number, to: number, r: number): void {
  shaft(f, 'jacket', dark, from, to, r * 1.04, 0.04, f.close ? 20 : 12);
  shaft(
    f,
    'band',
    paint,
    to - 0.36,
    to - 0.12,
    r * 1.1,
    0.02,
    f.close ? 20 : 12,
  );
  for (const s of [-1, 1]) {
    const rod = f.frame('coolant' + s, [s * r * 0.82, 0, r * 0.82]);
    shaft(rod, 'line', metal, from - 0.5, to - 0.4, 0.07 + r * 0.09, 0.02, 8);
  }
  if (f.close) {
    const count = Math.max(3, Math.floor((to - from - 0.6) / 0.6));
    for (let j = 0; j < count; j++)
      for (const a of [-55, 55]) {
        const cut = f.frame('cut-' + j + '-' + a, [0, 0, 0], { roll: a });
        cut.block(
          'slot',
          metal,
          [0, from + 0.25 + j * 0.6, r * 1.03],
          [r * 0.3, 0.2, 0.05],
          0.01,
          0.08,
        );
      }
  }
}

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
function rifle(f: Sculpt, size: number): void {
  const r = 0.42 + 0.08 * size,
    end = 7.8 + 0.8 * size,
    L = 2.5 + 0.2 * size;
  breech(f, L, 2.7 + 0.25 * size, 2.3 + 0.2 * size);
  shaft(f, 'collar', dark, L + 0.04, L + 0.7, r * 1.5, 0.06);
  f.lathe(
    'barrel',
    metal,
    [0, L + 0.3, 0],
    [0, end - 0.3, 0],
    [
      [0, r * 1.2],
      [0.15, r * 1.05],
      [1, r * 0.86],
    ],
    f.close ? 20 : 12,
  );
  const y = L + (end - L) * 0.55;
  f.lathe(
    'evacuator',
    metal,
    [0, y, 0],
    [0, y + 0.9, 0],
    [
      [0, r * 0.98],
      [0.25, r * 1.28],
      [0.75, r * 1.28],
      [1, r * 0.96],
    ],
    f.close ? 20 : 12,
  );
  shaft(f, 'band', paint, y + 0.35, y + 0.55, r * 1.31, 0.02);
  muzzle(f, end, r * 1.0, 0, 'ac');
}

export function rotary(f: Sculpt, { rating }: IModuleOptions): void {
  const n = rating!;
  const end = n === 5 ? 8.46 : 7.64,
    R = n === 5 ? 0.751 : 0.633,
    r = R * 0.375;
  breech(f, 2.67, 3.39, 3.16);
  shaft(f, 'drum', dark, 2.76, 3.88, R * 1.86, 0.12);
  shaft(f, 'ring', metal, 3.12, 3.64, R * 1.933, 0.061);
  shaft(f, 'spindle', dark, 3.55, end - 0.65, R * 0.45, 0.038);
  for (const [i, y] of [4.32, end - 1.16].entries()) {
    shaft(
      f,
      'clamp' + i,
      metal,
      y,
      y + 0.41,
      R * 1.652,
      0.05,
      f.close ? 24 : 12,
    );
    if (f.close)
      shaft(f, 'track' + i, dark, y + 0.135, y + 0.256, R * 1.667, 0.016);
  }
  for (let i = 0; i < 6; i++) {
    const phi = (i * Math.PI) / 3;
    const sub = f.frame('barrel-' + i, [
      Math.cos(phi) * R,
      0,
      Math.sin(phi) * R,
    ]);
    shaft(sub, 'pipe', metal, 3.436, end - 0.19, r, 0.023, f.close ? 12 : 8);
    muzzle(sub, end, r * 1.212, 0, 'rotary');
  }
}
