import type { V3 } from '@/components/gameplay/tabletop/mechMeshGround';

/**
 * Flamer variants drawn by their own generator: the heavy flamer (the
 * flamer scaled up, with twin fuel tanks) and the fluid gun (a slim spray
 * duct under a domed pressure tank, with a flat fan nozzle).
 * @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md
 */
import {
  M,
  type P,
  type Sculpt,
} from '@/components/gameplay/miniatureWorkshop/sculpture/sculpt';

import { breech, muzzle, shaft, type IModuleOptions } from './guns';
import { flamer } from './special';

const { Armor: blue, Frame: graphite, Weapon: steel } = M;

function heavy(f: Sculpt, { recessedNozzle }: IModuleOptions): void {
  const big = f.map(
    'heavy',
    (p: P): V3 => [p[0] * 1.2, p[1] * 1.12, p[2] * 1.2],
  );
  flamer(big, { size: 2, recessedNozzle });
  for (const s of [-1, 1]) {
    const tank = f.frame('tank' + s, [s * 1.58, 0, -0.35]);
    shaft(tank, 'body', blue, 0.45, 3.5, 0.4, 0.18, f.close ? 16 : 10);
    shaft(tank, 'strap', steel, 1.2, 1.38, 0.43, 0.02, f.close ? 16 : 10);
    shaft(tank, 'strap2', steel, 2.6, 2.78, 0.43, 0.02, f.close ? 16 : 10);
  }
}

function fluid(f: Sculpt): void {
  breech(f, 2.0, 2.4, 2.0);
  shaft(f, 'root', steel, 2.05, 2.75, 0.62, 0.06, f.close ? 16 : 10);
  shaft(f, 'duct', graphite, 2.4, 5.2, 0.34, 0.03, f.close ? 16 : 10);
  const tank = f.frame('tank', [0, 0, 1.22]);
  shaft(tank, 'body', blue, 0.5, 3.3, 0.48, 0.22, f.close ? 20 : 12);
  shaft(tank, 'gauge', steel, 3.3, 3.45, 0.16, 0.02, 8);
  f.block('feed', steel, [0, 3.15, 0.75], [0.26, 0.26, 0.7], 0.04, 0.1);
  for (const s of [-1, 1])
    f.block(
      'fan' + s,
      steel,
      [s * 0.5, 5.25, 0],
      [0.55, 0.42, 0.16],
      0.03,
      0.06,
    );
  muzzle(f, 5.55, 0.42, 0, 'machine');
}

export const FLAMER_VARIANTS: Readonly<
  Record<string, (f: Sculpt, options: IModuleOptions) => void>
> = { heavy, fluid };
