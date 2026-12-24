import type { AddPart, Mesh, Vec3 } from '../mesh';

import { alongLine } from '../plates';
import { fist, loft, tile, X, Z } from '../sculpt';
import { box, facePart, mirrorX, xdrum, type Side } from '../shapes';
import { armour, cover, onSide, panel, pin, slot } from './kit';
import { shoulder, SHOULDER } from './shoulder';

/** Upper arm laid from the elbow to the shoulder, with a padded front. */
function upperArm(part: AddPart, elbow: Vec3, s: Side): void {
  const top: Vec3 = [SHOULDER[0] * s, SHOULDER[1], SHOULDER[2]];
  const set = alongLine(elbow, top);
  const side = onSide(s);
  part(
    'upper',
    set(
      armour(
        loft([
          [2.4, -4.2, 4.2, -4, 4, 0.9],
          [4, -4.8, 4.8, -4.8, 4.6, 1],
          [8.4, -4.8, 4.8, -4.8, 4.6, 1],
          [11, -4.3, 4.3, -4.2, 4.2, 1],
        ]),
        { cuts: [Z(8.6)] },
      ),
    ),
  );
  part(
    'upper-pad',
    set(
      panel(
        [0, 4.6, 5.8],
        [0, 1, 0],
        [
          [-3.4, -2.6],
          [-3.4, 1.4],
          [-2.2, 2.7],
          [2.2, 2.7],
          [3.4, 1.4],
          [3.4, -2.6],
        ],
        0.9,
      ),
    ),
  );
  part(
    'frame-upper-notch',
    set(tile([0, 5.4, 4], [0, 1, 0], 1, 1.7, 0.16, 0.3)),
  );
  part(
    'upper-rear',
    set(
      panel(
        [0, -4.8, 5.8],
        [0, -1, 0],
        [
          [-3.2, -2.2],
          [-3.2, 1.6],
          [-2.2, 2.5],
          [2.2, 2.5],
          [3.2, 1.6],
          [3.2, -2.2],
        ],
        0.8,
      ),
    ),
  );
  part(
    'upper-side',
    set(
      side(
        panel(
          [4.8, 0, 6.2],
          [1, 0, 0],
          [
            [-2.8, -1.7],
            [-2.8, 1.9],
            [2.8, 1.9],
            [2.8, -1.7],
          ],
          0.45,
        ),
      ),
    ),
  );
  part('frame-elbow', xdrum(elbow, 3.2, 8.4, s, 24));
  for (const t of [1, -1] as const) {
    const face: Vec3 = [elbow[0] + 4.1 * t, elbow[1], elbow[2]];
    const tag = t === s ? 'outer' : 'inner';
    part('elbow-' + tag, cover(face, [t, 0, 0], 3.1, 0.9));
    part('frame-elbow-slot-' + tag, slot(face, [t, 0, 0], 1.8, 0.9));
  }
}

/** Level forearm on the unit's right, open at its eight-sided front face. */
export function gunArm(add: AddPart): void {
  const part: AddPart = (name, m) => add('ra-' + name, m);
  const x = SHOULDER[0] + 1.4;
  const elbow: Vec3 = [x, -2, 66.6];
  shoulder(part, 1);
  upperArm(part, elbow, 1);
  const set = alongLine([x, -6.4, 65.6], [x, 13.6, 65.6], [0, 0, 1]);
  part(
    'sleeve',
    set(
      armour(
        loft([
          [0, -3.4, 3.4, -3.6, 1.6, 1.2],
          [3, -4.6, 4.6, -4.9, 3.8, 1.6],
          [7, -4.8, 4.8, -5.1, 4.8, 1.8],
          [13.4, -4.8, 4.8, -5.1, 4.8, 1.8],
          [15.6, -4.5, 4.5, -4.6, 4.5, 2],
        ]),
        { cuts: [Z(4.6)] },
      ),
    ),
  );
  // Collar whose flat eight-sided face carries the cannon in one line.
  part(
    'collar',
    set(
      armour(
        loft([
          [14, -4.4, 4.4, -4.4, 4.4, 2.4],
          [18.6, -4.4, 4.4, -4.4, 4.4, 2.4],
          [20, -4, 4, -4, 4, 2.2],
        ]),
        { cuts: [Z(17)], bevel: 0.26 },
      ),
    ),
  );
  // Dark root of the barrel, one step inside the collar.
  part(
    'frame-root',
    set(
      armour(
        loft([
          [19, -3.75, 3.75, -3.7, 3.7, 2],
          [21.1, -3.75, 3.75, -3.7, 3.7, 2],
        ]),
        { bevel: 0.22 },
      ),
    ),
  );
  for (const t of [1, -1] as const) {
    const tag = t > 0 ? '-outer' : '-inner';
    const flank = (m: Mesh): Mesh => set(t > 0 ? m : mirrorX(m));
    part(
      'pod' + tag,
      flank(
        armour([
          [4, -5, 1.4],
          [5.4, -4.2, 1.8],
          [5.4, -0.6, 1.8],
          [5.4, 0.8, 5.4],
          [5.4, -1.4, 9.4],
          [5.4, -1.4, 13],
          [5.4, -4.2, 13.4],
          [4, 0, 1.4],
          [4, 1.6, 5.4],
          [4, -0.6, 9.6],
          [4, -0.6, 13.8],
          [4, -5, 14],
        ]),
      ),
    );
    for (const [i, [y, z]] of [
      [-1.1, 3.8],
      [-1.1, 6.4],
      [-2.9, 5.1],
      [-2.9, 7.7],
      [-2.9, 10.3],
    ].entries())
      part(
        `frame-pore${tag}-${i}`,
        flank(pin([5.4, y, z], [1, 0, 0], 0.55, 0.14)),
      );
    part('latch' + tag, flank(box(4.2, 5.6, 1.4, 3, 3.4, 5.8, 0.3)));
  }
  part(
    'spine',
    set(
      armour([
        [-1.8, 5.8, 8],
        [1.8, 5.8, 8],
        [-1.8, 5.8, 13],
        [1.8, 5.8, 13],
        [-2.2, 4, 6.2],
        [2.2, 4, 6.2],
        [-2.2, 4, 14.4],
        [2.2, 4, 14.4],
      ]),
    ),
  );
  part('skid', set(box(-2.4, 2.4, -5.8, -4, 6, 12.6, 0.5)));
}

/** Bent arm with a hand on the unit's left. */
export function handArm(add: AddPart): void {
  const part: AddPart = (name, m) => add('la-' + name, m);
  const elbow: Vec3 = [-26.2, -5.2, 67.4];
  const wrist: Vec3 = [-22, 10.4, 63.2];
  shoulder(part, -1);
  upperArm(part, elbow, -1);
  // Local -X is outboard here, +Y up.
  const set = alongLine(elbow, wrist, [0, 0, 1]);
  part(
    'gauntlet',
    set(
      armour(
        loft([
          [-3.8, -2.6, 2.6, -3, 2.6, 0.8],
          [-1, -4, 4, -4.6, 4, 1],
          [3, -4.3, 4.3, -5, 4.6, 1],
          [12, -4.3, 4.3, -5, 4.7, 1],
          [16.4, -3.8, 3.8, -4.4, 4.1, 1],
        ]),
        { cuts: [Z(2.4), Z(12.6)] },
      ),
    ),
  );
  for (const t of [1, -1] as const) {
    const tag = t < 0 ? '-outer' : '-inner';
    const flank = (m: Mesh): Mesh => set(t > 0 ? m : mirrorX(m));
    part(
      'plate' + tag,
      flank(
        panel(
          [4.3, -0.2, 8.6],
          [1, 0, 0],
          [
            [-2.9, -3],
            [-3.7, -2.2],
            [-3.7, 2.2],
            [-2.9, 3],
            [2.9, 3],
            [3.7, 2.2],
            [3.7, -2.2],
            [2.9, -3],
          ],
          0.5,
        ),
      ),
    );
    part(
      'frame-port' + tag,
      flank(tile([4.3, 0, 3.9], [1, 0, 0], 3.8, 1.5, 0.12, 0.3)),
    );
    part(
      'port-bar' + tag,
      flank(tile([4.3, 0, 3.9], [1, 0, 0], 3, 0.6, 0.3, 0.15)),
    );
    for (const y of [-2, 1.8])
      part(
        `stud${tag}-${y < 0 ? 'low' : 'high'}`,
        flank(
          facePart(
            [4.05, y, 14.5],
            [1, 0, 0.1],
            box(-0.8, 0.8, -0.6, 0.6, -0.8, 0.8, 0.35),
          ),
        ),
      );
  }
  part(
    'cuff-rail',
    set(
      armour(
        loft([
          [3.4, -2, 2, 4, 5.4, 0.4],
          [11.4, -2, 2, 4, 5.4, 0.4],
        ]),
        { cuts: [X(0)] },
      ),
    ),
  );
  fist(part, 'hand-', wrist, elbow, -1, 1.2);
}
