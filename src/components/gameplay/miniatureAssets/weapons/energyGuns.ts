/** @spec openspec/changes/artist-model-hotswap-no-procedural-fallback/specs/unit-sprite-system/spec.md */
import {
  M,
  type Sculpt,
} from '@/components/gameplay/miniatureWorkshop/sculpture/sculpt';

import { breech, muzzle, plate, shaft, type IModuleOptions } from './guns';
const { Armor: blue, Frame: graphite, Weapon: steel } = M;

export function laser(f: Sculpt, { size, variant }: IModuleOptions): void {
  const er = variant === 'er',
    heavy = variant === 'heavy' || variant === 'improved-heavy';
  const L = 1.83 + 0.32 * size;
  const end = 3.77 + size * 1.175 + (er ? 0.92 : 0);
  const r = (0.53 + size * 0.103) * (heavy ? 1.11 : 1);
  breech(f, L, 2.5 + size * 0.26, 1.96 + 0.21 * size);
  const y = L + 0.11;
  f.lathe(
    'sleeve',
    steel,
    [0, y, 0],
    [0, end - 0.2, 0],
    [
      [0, r * 1.42],
      [0.095, r * 1.42],
      [0.16, r * 1.16],
      [0.57, r * 0.93],
      [0.8, r * 0.85],
      [1, r * 0.85],
    ],
    f.close ? 24 : 12,
  );
  shaft(f, 'insulator', graphite, y + 0.15, y + 0.46, r * 1.465, 0.042);
  const n = f.close ? (er ? 5 : 3) : 2;
  for (let i = 0; i < n; i++) {
    const t = y + 0.52 + i * (((end - y - 0.99) * 0.5) / n);
    shaft(
      f,
      'fin-' + i,
      i === 0 ? blue : steel,
      t,
      t + (f.close ? 0.115 : 0.16),
      r * ((i === 0 ? 1.393 : 1.31) - i * 0.04),
      0.026,
      f.close ? 16 : 10,
    );
  }
  const lensR = r * (heavy ? 0.43 : 0.345);
  const front = end - 0.86;
  shaft(f, 'nose', graphite, front, end - 0.19, r * 1.025, 0.075);
  shaft(f, 'marking', blue, front + 0.08, front + 0.205, r * 1.035, 0.021);
  muzzle(f, end, r * 1.075, lensR, 'laser');
  if (heavy) radiators(f, y, front, r, variant === 'improved-heavy');
  if (variant === 're-engineered') capacitors(f, y, front, r);
  // Bombast: a large charge drum around the rear of the sleeve.
  if (variant === 'bombast') {
    shaft(f, 'charge', blue, y + 0.42, y + 1.42, r * 1.72, 0.06);
    for (const [i, t] of [y + 0.5, y + 1.22].entries())
      shaft(f, 'charge-ring' + i, steel, t, t + 0.12, r * 1.78, 0.02);
  }
}

/** Re-engineered lasers: two capacitor cells along the sleeve's flanks. */
function capacitors(f: Sculpt, y: number, front: number, r: number): void {
  for (const s of [-1, 1]) {
    const cell = f.frame('cell' + s, [s * r * 1.28, 0, -r * 0.3]);
    shaft(cell, 'can', steel, y + 0.25, front - 0.1, r * 0.38, 0.04, 12);
    shaft(cell, 'cap', blue, front - 0.1, front + 0.08, r * 0.32, 0.02, 12);
    shaft(cell, 'band', blue, y + 0.4, y + 0.55, r * 0.41, 0.02, 12);
  }
}

/** Heavy lasers: flat radiator fins either side of the sleeve. The improved
 * heavy adds coolant lines over the top and a painted collar. */
function radiators(
  f: Sculpt,
  y: number,
  front: number,
  r: number,
  improved: boolean,
): void {
  const count = f.close ? 4 : 3;
  const pitch = (front - y - 0.95) / count;
  for (const s of [-1, 1])
    for (let j = 0; j < count; j++)
      f.block(
        'radiator' + s + '-' + j,
        j === 0 ? blue : steel,
        [s * r * 1.42, y + 0.72 + j * pitch, -r * 0.05],
        [r * 0.52, pitch * 0.55, r * 1.75],
        0.02,
        0.05,
      );
  if (!improved) return;
  for (const s of [-1, 1]) {
    const line = f.frame('coolant' + s, [s * r * 0.48, 0, r * 1.2]);
    shaft(line, 'pipe', steel, y + 0.1, front + 0.35, r * 0.13, 0.02, 8);
  }
  shaft(f, 'collar', blue, front - 0.35, front - 0.08, r * 1.2, 0.02);
}

export function ppc(f: Sculpt, { size, variant }: IModuleOptions): void {
  const er = variant === 'er';
  const snub = variant === 'snub';
  const L = 2.43 + 0.12 * size;
  const end = snub ? 6.26 : 6.43 + size * 1.26 + (er ? 1.14 : 0);
  const r = 0.71 + 0.125 * size;
  breech(f, L, 2.93 + 0.228 * size, 2.77 + size * 0.19);
  const start = L + 0.1,
    stop = end - 1.42;
  shaft(f, 'barrel', graphite, start, stop + 0.69, r * 0.96, 0.068);
  shaft(f, 'clamp', steel, start - 0.03, start + 0.38, r * 1.36, 0.078);
  const n = f.close ? (er ? 7 : 5) : 3;
  for (let i = 0; i < n; i++) {
    const p = (stop - start - 0.58) / n,
      y = start + 0.44 + i * p;
    const a = r * (1.23 - (0.12 * i) / n);
    shaft(
      f,
      'inductor-' + i,
      steel,
      y,
      y + 0.66 * p,
      a,
      0.041,
      f.close ? 18 : 10,
    );
    if (f.close)
      shaft(
        f,
        'insulator-' + i,
        graphite,
        y + 0.44 * p,
        y + 0.59 * p,
        a + 0.009,
        0.012,
        18,
      );
  }
  for (const side of [-1, 1]) {
    const x = side * r * 1.23;
    const guard = f.frame('rail' + side, [x, 0, 0]);
    plate(
      guard,
      'beam',
      graphite,
      start - 0.12,
      stop + 0.3,
      r * 0.31,
      r * 0.65,
      0.072,
      0.063,
    );
    if (f.close)
      plate(
        guard,
        'fin',
        steel,
        start - 0.03,
        stop + 0.16,
        r * 0.235,
        r * 0.47,
        0.034,
        0.028,
      );
    if (f.close) {
      shaft(guard, 'cap', steel, stop + 0.19, stop + 0.36, r * 0.124, 0.021, 8);
      for (const [i, y] of [start + 0.24, stop - 0.14].entries())
        guard.block(
          'bridge-' + i,
          steel,
          [0, y, 0],
          [r * 0.46, 0.23, r * 0.77],
          0.045,
          0.09,
        );
    }
  }
  f.lathe(
    'concentrator',
    steel,
    [0, stop - 0.18, 0],
    [0, end - 0.3, 0],
    [
      [0, 1.12 * r],
      [0.17, 1.2 * r],
      [0.32, 1.2 * r],
      [0.4, 1.04 * r],
      [0.8, 0.99 * r],
      [0.88, 1.09 * r],
      [1, 1.09 * r],
    ],
    f.close ? 24 : 12,
  );
  shaft(f, 'band', graphite, stop + 0.34, stop + 0.63, r * 1.094, 0.055);
  if (f.close)
    shaft(f, 'line', blue, stop + 0.39, stop + 0.48, r * 1.102, 0.011);
  muzzle(f, end, r * 1.12, 0.36 * r, 'ppc');
}

export function mg(f: Sculpt): void {
  plate(f, 'shoe', graphite, 0, 1.8, 1.71, 1.53, 0.26, 0.095);
  plate(f, 'shroud', steel, 0.53, 2.03, 1.54, 1.34, 0.19, 0.04);
  plate(f, 'ridge', blue, 0.25, 1.71, 1.065, 0.26, 0.092, 0.035, 0.74);
  plate(f, 'flange', graphite, 1.84, 2.22, 1.274, 1.11, 0.26, 0.061);
  shaft(f, 'sleeve', steel, 2.1, 3.12, 0.494, 0.047, 12);
  shaft(f, 'barrel', graphite, 2.6, 5.86, 0.304, 0.036, f.close ? 16 : 10);
  for (let i = 0; i < (f.close ? 5 : 2); i++)
    shaft(
      f,
      'rib-' + i,
      steel,
      3.17 + i * 0.238,
      3.27 + i * 0.238,
      0.38,
      0.012,
      10,
    );
  shaft(f, 'brace', steel, 4.91, 5.12, 0.375, 0.025, 12);
  muzzle(f, 6.13, 0.443, 0, 'machine');
  if (f.close)
    for (const s of [-1, 1]) {
      f.block(
        'feed-' + s,
        steel,
        [s * 0.84, 1.1, 0],
        [0.19, 0.94, 0.57],
        0.055,
        0.12,
      );
      for (let j = 0; j < 3; j++)
        f.block(
          'feed-notch-' + s + '-' + j,
          graphite,
          [s * 0.93, 0.88 + j * 0.22, 0],
          [0.07, 0.112, 0.37],
          0.01,
          0.04,
        );
    }
}
