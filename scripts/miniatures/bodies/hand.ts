/**
 * A blocky five-finger hand hanging from a wrist, palm toward the body and
 * fingers curled. Each digit is kept shorter fore and aft than the gallery
 * stripper's smallest barrel, so it is not read as a gun.
 */
import { type AddPart, type Point2, type Vec3 } from './mesh';
import { beam, box, mx, slab, sx, zdrum, type Side } from './shapes';
import { hull } from './solids';

/** Half a finger's width. */
const HALF = 0.75;
/** From one finger to the next, fore to aft. */
const PITCH = 1.7;

/** `wrist` is the right-hand wrist joint; s = -1 mirrors it to the left. */
export function hand(wrist: Vec3, s: Side, part: AddPart): void {
  const mirrored = mx(s);
  const [wx, wy, wz] = wrist;
  const at = (dx: number, dy: number, dz: number): Vec3 =>
    mirrored([wx + dx, wy + 0.6 + dy, wz + dz]);
  part('wrist', zdrum(at(0, -0.2, -0.6), 2.4, 2.6, 8));
  // The palm's lower edge and the knuckle guard share this fore and aft span.
  const fore = [wy - 2.8, wy + 3.8] as const;
  part(
    'palm',
    slab(
      [
        [wz - 6, ...sx(s, wx - 1.3, wx + 2.3), ...fore],
        [wz - 3, ...sx(s, wx - 1.9, wx + 2.8), wy - 3, wy + 4],
        [wz - 1.2, ...sx(s, wx - 1.5, wx + 1.9), wy - 2.2, wy + 3.2],
      ],
      0.8,
    ),
  );
  part(
    'knuckle-guard',
    box(...sx(s, wx + 1.8, wx + 3.4), ...fore, wz - 6.2, wz - 3.2, 0.5),
  );
  for (let i = 0; i < 4; i++) {
    const dy = (i - 1.5) * PITCH;
    const short = i === 0 || i === 3 ? 0.35 : 0;
    // Each group of [x, z] side outline points is written on both faces.
    const digit = (...groups: Point2[][]) =>
      hull(
        groups.flatMap((group) =>
          [-HALF, HALF].flatMap((y) => group.map(([x, z]) => at(x, dy + y, z))),
        ),
      );
    part(
      `finger${i}-base`,
      digit(
        [
          [0.2, -5.2],
          [2.4, -5.2],
        ],
        [
          [-0.2, -8.6 + short],
          [2, -9 + short],
        ],
      ),
    );
    part(
      `finger${i}-tip`,
      digit([
        [0.6, -7.6 + short],
        [1, -9.2 + short],
        [-2.2, -7.4 + short],
        [-2.2, -8.8 + short],
      ]),
    );
  }
  part(
    'thumb-base',
    beam(at(-0.6, 2.6, -2.8), at(-2.1, 3.6, -5.4), [2.1, 2.1], [2, 2], 0.4),
  );
  part(
    'thumb-tip',
    beam(at(-1.9, 3.5, -4.9), at(-2.5, 2.4, -7.4), [1.9, 1.9], [1.6, 1.6], 0.4),
  );
}
