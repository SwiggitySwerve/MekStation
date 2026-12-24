import { type AddPart } from '../mesh';
import {
  barrel,
  beam,
  box,
  eachSide,
  mx,
  side,
  slab,
  sx,
  xdrum,
} from '../shapes';
import { place } from '../solids';
import { ARM, HALF_WIDTH, SHOULDER } from './layout';

export function arms(part: AddPart): void {
  const x = 32.2;
  const right = { back: -16, front: 13, half: 6.2, base: 50.5, top: 63.5 };
  const left = { back: -9, front: 10, half: 5.8, base: 50.8, top: 62.2 };
  eachSide((s, tag) => {
    const m = mx(s);
    const { back, front, half, base, top } = s > 0 ? right : left;
    const span = (r: number) => sx(s, x - r, x + r);
    const low = 71.2;
    const face = 6.5;
    // The joint reaches into the side socket. The sloped cap stops short
    // of the inner edge, leaving a visible seam and a broad front plate.
    part(
      'shoulder' + tag,
      xdrum(m([ARM + 2, SHOULDER.y, SHOULDER.z]), 4.6, 5.4, s, 12),
    );
    part(
      'pauldron' + tag,
      side(s, [
        [ARM + 0.55, -7, 81],
        [ARM + 0.55, 4, 81],
        [28, -7, 82.6],
        [28, 4, 82.6],
        [HALF_WIDTH, -8, 78.8],
        [HALF_WIDTH, 5, 78.8],
        [HALF_WIDTH, -8, low + 1],
        [HALF_WIDTH, 5, low + 1],
        [38.2, -8, low],
        [38.2, face, low],
        [26, -8, low],
        [26, face, low],
        [27.4, face, 80.4],
        [38.6, face, 78.8],
        [ARM + 0.55, -8, 73],
        [ARM + 0.55, 4, 73],
      ]),
    );
    part(
      'shoulder-rail' + tag,
      box(...sx(s, 28, 37.6), -5.5, 3.4, 78, 83.6, 0.6),
    );
    part(
      'upper-arm' + tag,
      beam(
        m([x, -4.6, low + 2]),
        m([x, -6, top - 3]),
        [8.4, 7.6],
        [7.4, 6.8],
        1.2,
      ),
    );
    part('elbow' + tag, xdrum(m([x, -8, 52]), 5, 10.6, s, 12));
    part(
      'housing' + tag,
      slab(
        [
          [base, ...span(half - 0.4), back + 3, front],
          [base + 1, ...span(half), back, front],
          [top - 1.2, ...span(half), back, front],
          [top, ...span(half - 0.8), back + 3, front - 0.4],
        ],
        0.3,
      ),
    );
    if (s > 0) {
      part('clamp', box(...span(half + 0.7), -8, -3, base - 1, top - 0.9, 0.5));
      part(
        'breech',
        box(
          ...span(half - 2),
          back - 4.5,
          back + 2,
          base + 1.5,
          top - 1.5,
          1.1,
        ),
      );
    }
    const reach = front - 4;
    part(
      'forearm' + tag,
      beam(m([x, -9, 48.6]), m([x, reach + 1, 46.6]), [8.4, 7], [7, 6], 1.2),
    );
    part(
      'fist' + tag,
      slab(
        [
          [42.4, ...span(3), reach + 0.4, reach + 6],
          [44, ...span(4), reach - 0.6, reach + 7],
          [48.4, ...span(4), reach - 0.6, reach + 7],
          [50, ...span(3.4), reach, reach + 6],
        ],
        1,
      ),
    );
    for (const dz of [44, 46.6])
      part(
        'knuckles' + dz + tag,
        box(...span(3), reach + 5.8, reach + 7.6, dz, dz + 2, 0.35),
      );
  });
  // The stock PPC starts three units inside the flat housing. Its 16.58
  // length is the medium PPC at 100-high print scale.
  part(
    'WEAPON-ppc',
    place(barrel(2, 16.58, 1.62, 0.68, 16), {
      at: [x, right.front - 3, (right.base + right.top) / 2],
    }),
  );
}
