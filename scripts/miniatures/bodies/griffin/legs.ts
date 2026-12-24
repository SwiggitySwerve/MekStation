import { lerp, type AddPart, type Vec3 } from '../mesh';
import { box, eachSide, slab, xdrum, zdrum } from '../shapes';
import { CHEST_BASE, WAIST } from './layout';
import { bell } from './torso';

function foot([x, y, z]: Vec3, tag: string, part: AddPart): void {
  part(
    'arch' + tag,
    slab(
      [
        [2.2, x - 4.6, x + 4.6, y - 6, y + 9],
        [z - 0.4, x - 4, x + 4, y - 4.6, y + 4.6],
      ],
      1,
    ),
  );
  const toe = [x - 7, x + 7, y + 3.4, y + 16] as const;
  const heel = [x - 5.4, x + 5.4, y - 10.6, y - 3.4] as const;
  part(
    'toe' + tag,
    slab(
      [
        [0, ...toe],
        [2.6, ...toe],
        [6.4, x - 5.4, x + 5.4, toe[2], y + 9],
      ],
      2.2,
    ),
  );
  part(
    'heel' + tag,
    slab(
      [
        [0, ...heel],
        [2.6, ...heel],
        [5.6, x - 4.2, x + 4.2, y - 7.4, heel[3]],
      ],
      1.4,
    ),
  );
}

export function landingGear(part: AddPart): void {
  const hip = 45;
  const bottom = 52;
  const top = CHEST_BASE + 0.4;
  part('bearing', zdrum([0, 0, (top + bottom) / 2], 8.6, top - bottom, 16));
  part('waist-band', zdrum([0, 0, WAIST], 9.3, 2.2, 16));
  part(
    'pelvis',
    slab(
      [
        [hip - 2.4, -3.8, 3.8, -5, 5],
        [hip + 1, -6.2, 6.2, -7, 7],
        [bottom + 0.6, -8.4, 8.4, -7, 7],
      ],
      1.6,
    ),
  );
  part(
    'apron',
    slab(
      [
        [hip - 1, -4, 4, 4, 8.2],
        [bottom - 0.4, -6, 6, 5, 8.8],
      ],
      0.8,
    ),
  );

  eachSide((s, tag) => {
    const knee: Vec3 = [14 * s, s > 0 ? 4.6 : 9.6, 29.4];
    const ankle: Vec3 = [18.6 * s, s > 0 ? -5.6 : 3.6, 9];
    const [kx, ky, kz] = knee;
    const [ax, ay, az] = ankle;
    const [x, y] = lerp(knee, ankle, 0.55);
    const thigh = 12.2 * s;
    part('hip' + tag, xdrum([10.4 * s, 0, hip], 5, 9, s, 12));
    part(
      'thigh' + tag,
      slab(
        [
          [hip - 0.6, thigh - 6, thigh + 6, -5, 6.4],
          [hip - 4, thigh - 6.4, thigh + 6.4, -6.6, 8.6],
          [kz + 2, kx - 5.6, kx + 5.6, ky - 4.6, ky + 4.6],
        ],
        1.6,
      ),
    );
    part('knee' + tag, xdrum(knee, 5, 13.6, s, 12));
    part(
      'knee-block' + tag,
      box(kx - 5.6, kx + 5.6, ky, ky + 6.6, kz - 4, kz + 4.4, 0.55),
    );
    part(
      'shin' + tag,
      slab(
        [
          [kz - 3.8, kx - 6, kx + 6, ky - 5, ky + 3.4],
          [13, x - 4.6, x + 4.6, y - 5, y + 3.4],
          [az + 0.6, ax - 4.6, ax + 4.6, ay - 3.6, ay + 4.6],
        ],
        1.2,
      ),
    );
    const face = ky + 4.6;
    part(
      'shin-guard' + tag,
      slab(
        [
          [kz - 4.7, x - 6.8, x + 6.8, ky - 2, face],
          [15.6, x - 5.6, x + 5.6, ky - 5, face],
          [11.6, x - 4.6, x + 4.6, ky - 7, ky - 2],
        ],
        1,
      ),
    );
    part(
      'calf-jet' + tag,
      slab(
        [
          [26, x - 3.6, x + 3.6, ky - 9, ky - 3.5],
          [18, x - 4.4, x + 4.4, ay - 9.6, ay - 0.5],
          [14, x - 4.4, x + 4.4, ay - 9.6, ay - 0.5],
        ],
        1.2,
      ),
    );
    part('calf-bell' + tag, bell([x, ay - 6, 10.3], 3.5, 4.5));
    part('ankle' + tag, xdrum(ankle, 3.8, 9.6, s, 12));
    foot(ankle, tag, part);
  });
}
