import type { AddPart, Point2, Vec3 } from '../mesh';

import { at, plates, sym, tile, X } from '../sculpt';
import { box, extrude, facePart } from '../shapes';
import { bolt, octagon, on, panel, rim, wing } from './forms';

/** Raised pack with two covered intakes, and the jet mouth below it. */
export function back(part: AddPart): void {
  for (const s of [1, -1] as const) {
    const n = s > 0 ? 'rt-' : 'lt-';
    const blade = wing(s, [
      [6, -6, 81.8],
      [13, -6, 81.6],
      [6, -10.2, 80.4],
      [12, -10.2, 80.4],
      [6, -10.8, 73.2],
      [11.8, -10.6, 73.6],
      [13.6, -7, 72.4],
      [6, -8, 71],
      [12.6, -6.4, 70.6],
    ]);
    part(n + 'back', blade);
    part(
      n + 'back-panel',
      on(blade, [0, -1, 0]).put(panel(3.6, 4.6, 0.35, 0.7), -s * 0.5, 0.2),
    );
    const low = wing(s, [
      [5, -5, 71.2],
      [12.6, -5, 71.2],
      [5, -9.8, 70.4],
      [11.2, -9, 70.4],
      [5, -9.4, 65.4],
      [10.4, -8.4, 65.4],
      [5, -5, 62.6],
      [9.6, -4.6, 62.6],
    ]);
    part(n + 'back-low', low);
    const port = on(low, [s * 0.15, -1, 0]);
    const x = -s * 0.7;
    part(
      n + 'frame-port',
      port.put(extrude(octagon(2.5, 2.5, 0.3), -1.8, 0.12, 0.06), x, 0.2),
    );
    part(
      n + 'port-rim',
      port.put(rim(octagon(3.4, 3.4, 0.7), 0.5, -0.4, 0.5, 0.15), x, 0.2),
    );
  }
  const pack = plates(
    sym([
      [5.6, -6, 82],
      [5.6, -11.4, 81],
      [6.2, -13, 79.4],
      [6.4, -13.4, 73.2],
      [5, -12.8, 70.2],
      [5.4, -6, 69.6],
    ]),
    { cuts: [at([0, -13, 79.4], [0, 0.5, 1])], gap: 0.32, bevel: 0.36 },
  );
  part('ct-pack', pack);
  const skin = on(pack, [0, -1, 0]);
  const oval = (w: number, h: number): Point2[] =>
    Array.from({ length: 16 }, (_, i): Point2 => {
      const a = ((i + 0.5) * Math.PI) / 8;
      const z = (w / 2) * Math.sin(a);
      return [(w / 2) * Math.cos(a), z + (Math.sign(z) * (h - w)) / 2];
    });
  for (const s of [1, -1]) {
    const tag = s > 0 ? '-right' : '-left';
    part(
      'ct-intake-rim' + tag,
      skin.put(rim(oval(4, 8), 0.5, -0.4, 0.55, 0.16), -s * 2.6, 0.4),
    );
    part(
      'ct-frame-intake' + tag,
      skin.put(extrude(oval(3.3, 7.3), -0.4, 0.1, 0.05), -s * 2.6, 0.4),
    );
    part(
      'ct-intake' + tag,
      skin.put(extrude(oval(2.3, 6.3), -0.4, 0.55, 0.3), -s * 2.6, 0.4),
    );
  }
  for (let i = 0; i < 3; i++)
    part(
      'ct-pack-rib-' + i,
      tile([-2.6 + i * 2.6, -9.2, 81.6], [0, -0.14, 1], 1.5, 2.2, 0.35, 0.2),
    );
  const housing = plates(
    sym([
      [5.2, -5, 70.4],
      [5.2, -11.4, 70.4],
      [5, -12.4, 68],
      [4.6, -12.2, 65.2],
      [4.4, -8.4, 61.4],
      [4.6, -5, 61.4],
    ]),
    { bevel: 0.36 },
  );
  part('ct-jet-housing', housing);
  // The nozzle opens down and back.
  const mouth = on(housing, [0, -0.75, -0.75]);
  part('ct-jet-rim', mouth.put(rim(octagon(8.2, 4.9, 1), 0.7, -0.5, 1.1, 0.2)));
  part(
    'ct-frame-jet',
    mouth.put(extrude(octagon(7, 3.7, 0.6), -2.2, 0.15, 0.08)),
  );
  part('ct-jet-vane', mouth.put(box(-0.3, 0.3, -0.3, 0.8, -1.9, 1.9, 0.12)));
  for (const s of [1, -1])
    part(
      'ct-jet-lug' + (s > 0 ? '-right' : '-left'),
      facePart([s * 3.2, -12.2, 68.6], [0, -1, 0.1], bolt(0.6, 0.4)),
    );
}

/** Eight-sided front shield, seat plate and the small tail between them. */
export function pelvis(part: AddPart): void {
  const front = plates(
    sym([
      [4.6, 5.6, 60.3],
      [5.4, 7.6, 58.4],
      [6.1, 8.4, 54.8],
      [5.6, 8, 48.6],
      [3.9, 6.4, 46.2],
      [6.6, 2, 58.8],
      [6.6, 2, 49],
      [4.4, 0, 46],
      [5.8, 0.6, 60.2],
    ]),
    { bevel: 0.45 },
  );
  part('ct-pelvis', front);
  const face = on(front, [0, 1, 0]);
  for (const s of [1, -1] as const)
    part(
      'ct-pelvis-bar' + (s > 0 ? '-right' : '-left'),
      face.put(
        extrude(
          [
            [s * 3, -1.9],
            [s * 3.9, -1.7],
            [s * 4.4, 1.6],
            [s * 3.5, 1.8],
          ],
          -0.4,
          0.5,
          0.18,
        ),
      ),
    );
  part('ct-pelvis-foot', face.put(panel(3.6, 1.5, 0.4, 0.4), 0, -3.4));
  part(
    'ct-buckle',
    plates(
      sym([
        [2, 8.6, 58],
        [2.4, 9.2, 54.8],
        [2, 6, 60.2],
        [2.4, 6, 54.6],
      ]),
      { bevel: 0.3, keep: [at([0, 9.2, 55], [0, 1, 0.2])] },
    ),
  );
  const seat = plates(
    sym([
      [5.4, 0.2, 60.2],
      [5.6, -6.2, 60.2],
      [6, -7.4, 58],
      [5, -6.8, 48.2],
      [5.6, 0.2, 47.6],
    ]),
    { bevel: 0.4 },
  );
  part('ct-seat', seat);
  const rear = on(seat, [0, -1, 0]);
  part('ct-seat-panel', rear.put(panel(6.4, 4.4, 0.4, 0.9), 0, 0.4));
  for (const x of [2.4, -2.4])
    part(
      'ct-seat-bolt' + (x > 0 ? '-0' : '-1'),
      rear.put(bolt(0.4, 0.7), x, 1.7),
    );
  part(
    'ct-tail',
    plates(
      sym([
        [3.8, 6, 47.6],
        [3.2, 5.4, 44.4],
        [4, -5, 48.6],
        [3, -4, 44.2],
      ] as Vec3[]),
      { cuts: [X(0)], gap: 0.3, bevel: 0.34 },
    ),
  );
}
