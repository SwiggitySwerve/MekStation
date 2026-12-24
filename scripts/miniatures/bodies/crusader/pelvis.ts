import type { AddPart, Mesh } from '../mesh';

import { at, tile, X } from '../sculpt';
import { box, yaw, zdrum } from '../shapes';
import { armour, facing, shell } from './form';

/** A plated belt over a long pointed shield, turned a little on the waist. */
export function pelvis(base: AddPart): void {
  base('ct-frame-waist', zdrum([0, 0, 62.4], 8.2, 6, 20));
  const turned: AddPart = (name, m: Mesh) =>
    base('ct-' + name, yaw(m, 0, 0, 8));
  for (let i = 0; i < 12; i++)
    turned(
      'frame-waist-rib-' + (i + 1),
      yaw(box(-1, 1, 7.6, 8.7, 60.4, 64, 0.25), 0, 0, i * 30 + 15),
    );
  turned(
    'pelvis',
    shell([
      [41.9, -2.9, 2.9, -4.6, 3.4, 1.2],
      [46, -5, 5, -6, 5, 1.6],
      [54.5, -7, 7, -7.4, 7.6, 1.8],
      [60.4, -7.2, 7.2, -7.2, 7, 1.8],
      [61.6, -6.4, 6.4, -5.8, 6, 1.6],
    ]),
  );
  turned(
    'belt',
    shell(
      [
        [54.9, -7.6, 7.6, 2, 10.6, 1.4],
        [57.2, -7.7, 7.7, 2, 10.9, 1.4],
        [61.3, -5.4, 5.4, 2, 8, 1.3],
      ],
      [X(-3), X(3)],
    ),
  );
  turned(
    'belt-panel',
    tile([-1, 9.75, 58.9], [0, 1, 0.7], 2.9, 2.2, 0.35, 0.3),
  );
  turned('shield', armour(facingPoints(), [X(1.6), X(-3.6)]));
  turned(
    'shield-rail',
    shell(
      [
        [44.6, -4.9, -3.1, 4, 9, 0.4],
        [46, -5.6, -3.5, 4, 10, 0.45],
        [51.6, -6.7, -4.6, 5, 10.7, 0.45],
        [52.6, -6.6, -4.9, 6, 10, 0.4],
      ],
      [],
      0.22,
    ),
  );
  turned(
    'tail',
    shell(
      [
        [44.6, -3.8, 3.8, -8, -3, 1],
        [54.4, -6.2, 6.2, -10.2, -3, 1.3],
        [60.4, -5.6, 5.6, -9, -3, 1.2],
      ],
      [at([0, -9, 55.2], [0, 0, 1]), X(-2.2), X(2.2)],
    ),
  );
  turned(
    'frame-crotch',
    facing([
      [-5, -3.4, 3.4, 40.6, 46, 1],
      [4.4, -2.8, 2.8, 40.4, 46, 1],
      [6.2, -2.2, 2.2, 41.4, 45, 0.7],
    ]),
  );
}

const facingPoints = () => {
  const out: [number, number, number][] = [];
  for (const [z, w, y] of [
    [42.6, 2.9, 7.1],
    [44.6, 4, 8.4],
    [54.6, 6.9, 9.9],
  ])
    out.push(
      [w, y, z],
      [-w, y, z],
      [w + 0.4, y - 1.6, z],
      [-w - 0.4, y - 1.6, z],
      [w, 3, z],
      [-w, 3, z],
    );
  return out;
};
