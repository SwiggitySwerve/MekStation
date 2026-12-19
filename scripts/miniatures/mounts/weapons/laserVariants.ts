/**
 * Lasers drawn by their own generator: the variable-speed pulse laser (the
 * pulse body with stepped focus collars), the laser anti-missile system (the
 * AMS turret with one emitter) and the binary laser (blazer) cannon, two
 * full emitters on one breech.
 * @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md
 */
import {
  M,
  type Sculpt,
} from '@/components/gameplay/miniatureWorkshop/sculpture/sculpt';

import { breech, muzzle, plate, shaft, type IModuleOptions } from './guns';
import { amsMount, amsSensor } from './machineGuns';
import { pulse } from './pulse';

const { Armor: blue, Frame: graphite, Weapon: steel } = M;

function laserAms(f: Sculpt): void {
  amsMount(f);
  shaft(f, 'emitter', steel, 2.2, 3.95, 0.36, 0.04, f.close ? 16 : 10);
  for (let k = 0; k < (f.close ? 3 : 2); k++)
    shaft(
      f,
      'fin-' + k,
      k === 0 ? blue : graphite,
      2.5 + k * 0.42,
      2.62 + k * 0.42,
      0.5,
      0.02,
      f.close ? 16 : 10,
    );
  muzzle(f, 4.55, 0.42, 0.2, 'laser');
  amsSensor(f);
}

function blazer(f: Sculpt): void {
  const L = 3.0,
    end = 9.0,
    r = 0.6;
  breech(f, L, 3.95, 2.7);
  plate(f, 'bridge', blue, L + 0.25, L + 0.85, 3.35, 1.2, 0.2, 0.05);
  plate(f, 'bridge-front', steel, end - 2.3, end - 2.0, 3.0, 0.9, 0.2, 0.04);
  for (const s of [-1, 1]) {
    const b = f.frame('emitter' + s, [s * 0.88, 0, 0]);
    b.lathe(
      'sleeve',
      steel,
      [0, L + 0.1, 0],
      [0, end - 0.2, 0],
      [
        [0, r * 1.42],
        [0.06, r * 1.42],
        [0.12, r * 1.16],
        [0.57, r * 0.93],
        [0.8, r * 0.85],
        [1, r * 0.85],
      ],
      f.close ? 24 : 12,
    );
    const n = f.close ? 4 : 2;
    for (let i = 0; i < n; i++) {
      const t = L + 1.1 + i * ((end - L - 3.4) / n);
      shaft(
        b,
        'fin-' + i,
        i === 0 ? blue : steel,
        t,
        t + (f.close ? 0.12 : 0.16),
        r * (1.33 - i * 0.04),
        0.026,
        f.close ? 16 : 10,
      );
    }
    shaft(b, 'nose', graphite, end - 0.86, end - 0.19, r * 1.025, 0.06);
    shaft(b, 'marking', blue, end - 0.78, end - 0.65, r * 1.035, 0.02);
    muzzle(b, end, r * 1.075, r * 0.36, 'laser');
  }
}

export const LASER_VARIANTS: Readonly<
  Record<string, (f: Sculpt, options: IModuleOptions) => void>
> = { vsp: pulse, ams: laserAms, blazer };
