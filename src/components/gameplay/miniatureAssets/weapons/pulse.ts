/**
 * One central lens. Wide twin banks change the outline on the visible half
 * of the barrel. Ported unchanged from the weapon study.
 * @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md
 */
import {
  M,
  type Sculpt,
} from '@/components/gameplay/miniatureWorkshop/sculpture/sculpt';

import { breech, muzzle, plate, shaft, type IModuleOptions } from './guns';

export function pulse(f: Sculpt, { size, variant }: IModuleOptions): void {
  const end =
      4.89 +
      size * 0.83 +
      (variant === 'x-pulse' ? 0.66 : variant === 'er' ? 0.92 : 0),
    r = 0.54 + 0.106 * size;
  const L = 2.18 + 0.13 * size;
  breech(f, L, 2.83 + size * 0.21, 2.31 + size * 0.19);
  const y = L + 0.07;
  shaft(f, 'body', M.Frame, y, end - 0.24, r * 1.026, 0.046);
  shaft(f, 'shoe', M.Weapon, y - 0.02, y + 0.61, r * 1.43, 0.056);
  const start = y + 0.44,
    stop = end - 0.95;
  const count = f.close ? (variant === 'x-pulse' ? 6 : 4) : 3;
  const step = (stop - start) / count;
  for (const s of [-1, 1]) {
    const a = f.frame('flank' + s, [s * r * 0.95, 0, 0]);
    plate(
      a,
      'core',
      M.Weapon,
      y + 0.14,
      stop + 0.16,
      r * 0.84,
      r * 1.07,
      0.092,
      0.065,
    );
    for (let j = 0; j < count; j++) {
      const dy = start + step * j;
      const at = a.frame('bank-' + j, [s * r * 0.32, 0, 0]);
      plate(
        at,
        'rib',
        j === count - 1 ? M.Armor : M.Weapon,
        dy,
        dy + step * 0.72,
        r * 0.92,
        r * (1.87 - (0.42 * j) / count),
        r * 0.156,
        0.034,
      );
    }
  }
  f.lathe(
    'sleeve',
    M.Weapon,
    [0, stop - 0.21, 0],
    [0, end - 0.21, 0],
    [
      [0, 0.93 * r],
      [0.17, 1.18 * r],
      [0.32, 1.18 * r],
      [0.5, r],
      [1, r],
    ],
    f.close ? 24 : 12,
  );
  shaft(f, 'line', M.Frame, stop + 0.23, stop + 0.43, 1.16 * r, 0.019);
  muzzle(f, end, r * 1.115, 0.414 * r, 'pulse');
  // Extended range: a longer focusing barrel with a painted focus ring.
  if (variant === 'er')
    shaft(f, 'focus', M.Armor, stop + 0.52, stop + 0.68, 1.12 * r, 0.02);
  // Variable speed: three stepped focus collars ahead of the banks.
  if (variant === 'vsp')
    for (let k = 0; k < 3; k++)
      shaft(
        f,
        'stage-' + k,
        k === 1 ? M.Weapon : M.Armor,
        stop - 0.1 + k * 0.3,
        stop + 0.14 + k * 0.3,
        r * (1.46 - 0.12 * k),
        0.02,
      );
}
