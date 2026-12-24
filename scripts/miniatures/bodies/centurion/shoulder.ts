import type { AddPart, Mesh, Point2, Vec3 } from '../mesh';

import { at, tile } from '../sculpt';
import { box, xdrum, type Side } from '../shapes';
import { place } from '../solids';
import { armour, cover, onSide, slot } from './kit';

export const SHOULDER: Vec3 = [22.4, -1.8, 80.8];

/** Tall faceted guard with a raised outer edge, a step on its front face and
 * the slotted disc of the shoulder below. Made for the unit's right. */
export function shoulder(add: AddPart, s: Side): void {
  const side = onSide(s);
  const part: AddPart = (name, m) =>
    add(name, side(place(m, { at: SHOULDER })));
  part(
    'guard',
    armour(
      [
        [-6, 1.4, 9],
        [6, 1.4, 10.4],
        [-6, 4.8, 8.9],
        [6.1, 5, 10.2],
        [-6.2, 9, 5],
        [5.9, 9.4, 5.8],
        [-5.8, 6.2, 0.8],
        [4.9, 6.4, 0.6],
        [-5.6, 1.4, 0.8],
        [4.6, 1.4, 0.6],
      ],
      { cuts: [at([-3.6, 0, 5], [1, 0, 0.05])] },
    ),
  );
  part(
    'guard-step',
    armour([
      [-5.2, 7.8, 1.2],
      [3.9, 8, 1],
      [-4.8, 8.2, -1.6],
      [3.4, 8.4, -1.8],
      [-4.2, 6.2, -4.2],
      [2.8, 6.2, -4.4],
      [-5.2, 3, 1.2],
      [3.9, 3, 1],
      [-4.2, 3, -4.2],
      [2.8, 3, -4.4],
    ]),
  );
  part(
    'guard-roof',
    armour(
      [
        [-6, 1.9, 8.9],
        [6, 1.9, 10.3],
        [-5.8, -6.8, 7.6],
        [5.7, -6.8, 8.9],
        [-5.6, -8.6, 4.6],
        [5.4, -8.6, 5.6],
        [-5.6, -6.6, 4.4],
        [5.4, -6.6, 5.2],
        [-6, 1.9, 6.2],
        [5.6, 1.9, 7],
      ],
      { cuts: [at([0, -2.6, 0], [0, 1, 0])] },
    ),
  );
  // The raised outer edge runs over the disc and down on both sides of it.
  const edge = (outline: readonly Point2[]): Mesh =>
    armour([
      ...outline.map(([y, z]): Vec3 => [4.7, y, z]),
      ...outline.map(([y, z]): Vec3 => [6.9, y * 0.97, z * 0.97]),
    ]);
  part(
    'guard-rim',
    edge([
      [4.2, 11],
      [-6.4, 9.6],
      [-5.2, 6.3],
      [4, 6.4],
    ]),
  );
  part(
    'guard-rim-front',
    edge([
      [4.5, 11],
      [9.9, 6],
      [7.3, 0.4],
      [5.8, 0.4],
      [4.4, 6.5],
    ]),
  );
  part(
    'guard-rim-rear',
    edge([
      [-6.7, 9.5],
      [-9.1, 5.2],
      [-7.9, 0.4],
      [-5.8, 0.4],
      [-5.5, 6.4],
    ]),
  );
  part('guard-lug-front', box(-2.8, -1, 2.4, 4, 9, 10.3, 0.3));
  part('guard-lug-rear', box(-2.8, -1, -6, -4.4, 7.6, 9.3, 0.3));
  part(
    'frame-guard-notch',
    tile([-0.4, 7.6, 2.7], [0, 1, -1.3], 2.4, 1.1, 0.12, 0.25),
  );
  // Rear step, so the guard is closed from behind.
  part(
    'guard-back',
    armour([
      [-5.2, -7.6, 4.8],
      [3.6, -7.6, 5.2],
      [-4.8, -7.8, 0.6],
      [2.6, -7.8, 0.6],
      [-4.4, -6, -2.4],
      [2, -6, -2.4],
      [-5.2, -3, 4.8],
      [3.6, -3, 5.2],
      [-4.4, -3, -2.4],
      [2, -3, -2.4],
    ]),
  );
  part('drum', xdrum([1, 0, 0], 5.9, 11, 1, 32));
  part('disc', cover([6.3, 0, 0], [1, 0, 0], 5.3, 1.1));
  part('frame-slot', slot([6.3, 0, 0], [1, 0, 0], 2.9, 1.1));
}
