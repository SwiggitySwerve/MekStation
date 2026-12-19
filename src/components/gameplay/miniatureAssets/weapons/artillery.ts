/**
 * Tube artillery (Sniper, Thumper and similar): a long slim barrel in a
 * recoil cradle, twin recuperator cylinders and a double-baffle brake.
 * Larger classes draw longer, heavier guns.
 * @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md
 */
import {
  M,
  type Sculpt,
} from '@/components/gameplay/miniatureWorkshop/sculpture/sculpt';

import { breech, muzzle, plate, shaft, type IModuleOptions } from './guns';

const { Armor: blue, Frame: graphite, Weapon: steel } = M;

export function fieldGun(f: Sculpt, { size }: IModuleOptions): void {
  const big = size >= 3;
  const L = big ? 3.2 : 2.8,
    end = big ? 11.6 : 9.6,
    r = big ? 0.5 : 0.42;
  breech(f, L, big ? 3.6 : 3.2, big ? 3.0 : 2.7);
  plate(f, 'cradle', graphite, L - 0.1, L + 2.5, r * 3.3, r * 2.5, 0.14, 0.05);
  f.lathe(
    'barrel',
    steel,
    [0, L + 0.1, 0],
    [0, end - 1.1, 0],
    [
      [0, r * 1.28],
      [0.12, r * 1.2],
      [0.3, r],
      [1, r * 0.88],
    ],
    f.close ? 20 : 12,
  );
  for (const z of [-1, 1]) {
    const cylinder = f.frame('recuperator' + z, [0, 0, z * r * 1.55]);
    shaft(cylinder, 'can', steel, L + 0.2, L + 3.1, r * 0.42, 0.04, 12);
    shaft(cylinder, 'cap', blue, L + 3.1, L + 3.3, r * 0.36, 0.02, 12);
  }
  shaft(f, 'collar', blue, L + 2.55, L + 2.75, r * 1.45, 0.02);
  shaft(f, 'brake-tube', graphite, end - 1.25, end - 0.3, r * 1.02, 0.03);
  for (const [i, y] of [end - 1.2, end - 0.72].entries())
    plate(f, 'baffle' + i, steel, y, y + 0.24, r * 3.2, r * 1.5, 0.08, 0.03);
  muzzle(f, end, r * 1.18, 0, 'ac');
}
