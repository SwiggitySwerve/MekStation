/**
 * Particle and plasma weapons outside the reviewed PPC: a plasma rifle or
 * cannon (magnetic bottle chamber, short vented barrel) and the TSEMP
 * cannon (capacitor cells and a flared emitter horn). Built on the PPC's
 * breech and muzzle.
 * @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md
 */
import {
  M,
  type Sculpt,
} from '@/components/gameplay/miniatureWorkshop/sculpture/sculpt';

import { breech, muzzle, shaft, type IModuleOptions } from './guns';

const { Armor: blue, Frame: graphite, Weapon: steel } = M;

function plasma(f: Sculpt, { size }: IModuleOptions): void {
  const big = size >= 3;
  const L = big ? 2.8 : 2.5;
  breech(f, L, big ? 3.5 : 3.1, big ? 3.2 : 2.9);
  const R = big ? 1.45 : 1.18,
    c0 = L + 0.05,
    c1 = c0 + (big ? 2.6 : 2.2);
  f.lathe(
    'chamber',
    blue,
    [0, c0, 0],
    [0, c1, 0],
    f.close
      ? [
          [0, R * 0.72],
          [0.12, R * 0.96],
          [0.25, R],
          [0.7, R],
          [0.88, R * 0.8],
          [1, R * 0.52],
        ]
      : [
          [0, R * 0.75],
          [0.2, R],
          [0.72, R],
          [1, R * 0.55],
        ],
    f.close ? 24 : 12,
  );
  const coils = f.close ? 3 : 2;
  for (let i = 0; i < coils; i++) {
    const y = c0 + 0.45 + (i * (c1 - c0 - 1.1)) / (coils - 1);
    shaft(f, 'coil-' + i, steel, y, y + 0.2, R * 1.03, 0.03, f.close ? 24 : 12);
  }
  const r = big ? 0.62 : 0.5,
    end = big ? 8.6 : 7.2;
  shaft(f, 'barrel', graphite, c1 - 0.2, end - 0.4, r, 0.05);
  const vents = f.close ? 4 : 2;
  for (let i = 0; i < vents; i++) {
    const y = c1 + 0.25 + i * ((end - c1 - 1.4) / vents);
    shaft(f, 'vent-' + i, steel, y, y + 0.2, r * 1.38, 0.03, f.close ? 16 : 10);
  }
  muzzle(f, end, r * 1.3, 0.42 * r, 'ppc');
}

function emp(f: Sculpt): void {
  const L = 2.9;
  breech(f, L, 3.6, 3.2);
  shaft(f, 'barrel', graphite, L + 0.1, 7.6, 0.68, 0.06);
  for (const s of [-1, 1])
    for (const t of [-1, 1]) {
      const cell = f.frame('cell' + s + t, [s * 1.0, 0, t * 0.72]);
      shaft(cell, 'can', steel, L + 0.3, 6.0, 0.33, 0.05, f.close ? 14 : 8);
      shaft(cell, 'cap', blue, 6.0, 6.25, 0.3, 0.04, f.close ? 14 : 8);
    }
  for (const [i, y] of [L + 0.5, 5.6].entries())
    shaft(f, 'yoke-' + i, graphite, y, y + 0.3, 1.5, 0.05, f.close ? 24 : 12);
  f.lathe(
    'horn',
    steel,
    [0, 6.85, 0],
    [0, 8.75, 0],
    f.close
      ? [
          [0, 0.72],
          [0.35, 0.86],
          [0.65, 1.15],
          [0.88, 1.48],
          [1, 1.6],
        ]
      : [
          [0, 0.72],
          [0.55, 1.055],
          [1, 1.6],
        ],
    f.close ? 24 : 12,
  );
  muzzle(f, 9.3, 1.7, 0.55, 'ppc');
}

export const PPC_VARIANTS: Readonly<
  Record<string, (f: Sculpt, options: IModuleOptions) => void>
> = { plasma, emp };
