import type { AddPart, Mesh, Vec3 } from '../mesh';

import { at, loft, plates, sym, tile } from '../sculpt';
import { mx, xdrum, yaw, type Side } from '../shapes';
import { place } from '../solids';

export function foot(part: AddPart, c: string, [x, y]: Vec3, s: Side): void {
  const put = (name: string, mesh: Mesh) =>
    part(c + name, place(yaw(mesh, 0, 0, s > 0 ? 5 : -12), { at: [x, y, 0] }));
  put(
    'ankle',
    plates(
      loft([
        [6.6, -4.8, 4.8, -4.5, 5.8, 1],
        [8.4, -5.2, 5.2, -5.6, 5.8, 1],
        [14.2, -5.2, 5.2, s > 0 ? -5.6 : -1.5, 5.8, 1],
      ]),
      { bevel: 0.33 },
    ),
  );
  put(
    'heel',
    plates(
      sym([
        [4.8, -11.6, 0],
        [4.8, -11.6, 3.6],
        [5.5, -7.6, 7.8],
        [6.4, -5.8, 7.8],
        [6.4, -5.8, 0],
        [6.4, 4, 0],
        [6.4, 3, 7.8],
        [4.2, 6.6, 8.4],
        [4.2, 8.2, 0],
      ]),
      {
        cuts: [at([0, -5, 4], [0, 1, 0.44])],
        gap: 0.2,
        depth: 0.38,
        bevel: 0.33,
      },
    ),
  );
  put('frame-hinge', xdrum([0, -1.1, 10.4], 2.55, 11.8, s));
  // The heel carries the ankle pin between two raked flanges.
  for (const k of [1, -1] as const) {
    put(
      'heel-cheek' + k,
      plates(
        (
          [
            [4.9, -7.2, 1.2],
            [6.85, -6.2, 1.4],
            [4.9, 2.8, 1.2],
            [6.85, 2.2, 1.4],
            [4.9, -4.2, 8.9],
            [6.55, -3.8, 7.5],
            [4.9, 1, 8.9],
            [6.55, 0.6, 7.5],
          ] as const
        ).map(mx(k)),
        { bevel: 0.28 },
      ),
    );
  }
  put(
    'instep',
    plates(
      loft([
        [5, -4.8, 4.8, 2, 10.6, 0.8],
        [8, -4.8, 4.8, 2, 9.6, 0.8],
        [10.2, -3.6, 3.6, 2, 7.6, 0.8],
      ]),
      { bevel: 0.33 },
    ),
  );
  for (const k of [1, -1] as const) {
    const toe: Vec3[] = [
      [1.7, 2, 0],
      [7, 2, 0],
      [1.7, 2, 8.6],
      [7, 2, 6.6],
      [1.7, 7.6, 8.6],
      [7, 6.4, 6.6],
      [1.7, 17.8, 2.1],
      [5.5, 17.1, 2.1],
      [6.5, 12.5, 4.5],
      [1.7, 17.8, 0],
      [5.5, 17.1, 0],
      [6.5, 12.5, 0.8],
      [1.7, 16.4, 3.65],
      [5.85, 15.7, 3.65],
    ];
    put(
      'toe' + k,
      plates(toe.map(mx(k)), {
        cuts: [at([0, 15.6, 1.5], [0, 1, -0.28])],
        gap: 0.15,
        depth: 0.29,
        bevel: 0.27,
      }),
    );
  }
  put('clasp', tile([0, 9.6, 7.3], [0, 1, 0.35], 3, 1.9, 0.7, 0.18));
  put(
    'bridge',
    plates(
      loft([
        [0.5, -2.1, 2.1, 4, 14.9, 0.6],
        [3.5, -2.1, 2.1, 4, 14.9, 0.6],
        [6.4, -3, 3, 4, 7.5, 0.8],
      ]),
      { bevel: 0.33 },
    ),
  );
}
