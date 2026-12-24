import { hand } from '../hand';
import { lerp, mapVertices, type AddPart, type Vec3 } from '../mesh';
import { beam, box, mx, side, sx, xdrum, type Side } from '../shapes';
import { HALF, doors } from './layout';

/** Forearm box: the same front, roof and outer wall on both arms. */
const FA = { x0: 20.6, x1: HALF, z0: 43.4, z1: 61.2, face: 14 };
const FAX = (FA.x0 + FA.x1) / 2;
const SHOULDER = { y: -3.4, z: 81 };
const ELBOW: Vec3 = [26, -6.4, 61];
const PLATE = { y: -1.6, x: 27.8, z: 71.2 };
const WRIST: Vec3 = [25.8, 1, 44.2];
const HAND = 0.8;
const CAP = { face: 4.6, z0: 74.8, z1: 87 };
export function arm(part: AddPart, s: Side): void {
  const sec = s > 0 ? 'ra' : 'la';
  const m = mx(s);
  part(
    sec + '-socket',
    xdrum([20.8 * s, SHOULDER.y, SHOULDER.z], 6.2, 2.8, s, 8),
  );
  // Shoulder cap: a plain blunt box, its outer top edge cut off.
  const cap: [number, number][] = [
    [21.2, CAP.z0],
    [HALF - 1, CAP.z0],
    [HALF - 0.7, CAP.z0 + 1.2],
    [HALF - 0.7, CAP.z1 - 2.8],
    [HALF - 2.8, CAP.z1],
    [21.2, CAP.z1],
  ];
  const cx = 26.6;
  const cz = (CAP.z0 + CAP.z1) / 2;
  part(
    sec + '-cap',
    side(s, [
      ...cap.map(([x, z]): Vec3 => [x, CAP.face, z]),
      ...cap.map(([x, z]): Vec3 => [x, -7.4, z]),
      ...cap.map(
        ([x, z]): Vec3 => [cx + (x - cx) * 0.8, -9.6, cz + (z - cz) * 0.72],
      ),
    ]),
  );
  part(
    sec + '-shoulder-rail',
    box(...sx(s, 22.1, 24), -6, 3.2, CAP.z1 - 0.9, CAP.z1 + 0.8, 0.42),
  );
  part(
    sec + '-cap-hinge',
    box(
      ...sx(s, 21.55, 23.35),
      CAP.face - 1,
      CAP.face + 0.48,
      CAP.z0 + 1.4,
      CAP.z1 - 1.4,
      0.36,
    ),
  );
  // Thin upper arm: a strut with one flat plate on its front.
  part(
    sec + '-upper',
    beam(m([25.4, -4.6, 77]), m(ELBOW), [5, 5.4], [5, 5.4], 1.2),
  );
  part(
    sec + '-upper-plate',
    box(
      ...sx(s, PLATE.x - 3.7, PLATE.x + 3.6),
      PLATE.y - 3.6,
      PLATE.y,
      PLATE.z - 3.3,
      PLATE.z + 3.3,
      0.5,
    ),
  );
  part(
    sec + '-elbow',
    xdrum(m([FAX, ELBOW[1], ELBOW[2] + 0.8]), 3.7, 9.4, s, 8),
  );
  // The forearm is a gun box: flat face, flat roof, flat outer wall.
  const rear = s > 0 ? -9.6 : -7;
  const ring = (y: number, k: number, z0 = FA.z0, z1 = FA.z1): Vec3[] => [
    [FA.x0 + k, y, z0],
    [FA.x1 - k, y, z0],
    [FA.x0, y, z0 + k],
    [FA.x1, y, z0 + k],
    [FA.x0, y, z1 - k],
    [FA.x1, y, z1 - k],
    [FA.x0 + k, y, z1],
    [FA.x1 - k, y, z1],
  ];
  const wall = FA.x1 - 0.85;
  part(
    sec + '-box',
    side(
      s,
      [
        ...ring(FA.face - 0.8, 0.2),
        ...ring(-1, 0.2),
        ...ring(rear, 1.6, FA.z0 + 6),
      ].map(([x, y, z]): Vec3 => [x > FAX ? x + wall - FA.x1 : x, y, z]),
    ),
  );
  // Flush outer armour. Both side saddles land well inside the large cover.
  const cover = (
    name: string,
    y0: number,
    y1: number,
    z0: number,
    z1: number,
  ) =>
    part(
      sec + '-' + name,
      box(...sx(s, wall - 0.9, FA.x1), y0, y1, z0, z1, 0.42),
    );
  cover('side-cover', -1.3, FA.face - 3.4, FA.z0 + 0.45, FA.z1 - 0.45);
  cover('hinge', FA.face - 3.1, FA.face - 1.75, FA.z0 + 1.8, FA.z1 - 1.8);
  cover('breech', rear + 1.5, -1.8, FA.z0 + 6.4, FA.z1 - 2.5);
  doors(part, sec + '-hatch', sx(s, FA.x0, FA.x1), FA.face, FA.z0, 51.6, FA.z1);
  // The outboard wall stays flat for a saddle. The trunnion and hinge
  // lie behind it, over the up-swept rear of the box.
  part(
    sec + '-trunnion',
    xdrum(m([FA.x1 - 0.6, ELBOW[1], ELBOW[2] + 0.8]), 2.55, 1.2, s, 8),
  );
  part(
    sec + '-cap-hub',
    xdrum(m([HALF - 0.6, -2.2, SHOULDER.z]), 3.4, 1.2, s, 8),
  );
  if (s > 0) {
    // Right: the missile arm. Its magazine runs back past the elbow.
    part(
      sec + '-magazine',
      side(
        s,
        [
          ...ring(-7.4, 1.6, 48, 65),
          ...ring(-14.6, 1.6, 50, 64.4),
          ...ring(-16.8, 3, 52, 62.6),
        ].map(([x, y, z]): Vec3 => [Math.min(x, HALF - 0.2), y, z]),
      ),
    );
    part(
      sec + '-magazine-band',
      side(
        s,
        [...ring(-10, 1.5, 48.2, 65.4), ...ring(-12.2, 1.5, 48.8, 65.2)].map(
          ([x, y, z]): Vec3 => [x < FAX ? x - 0.05 : x, y, z],
        ),
      ),
    );
  } else {
    // Left: the short gun arm, closed by a sloped elbow guard.
    part(
      sec + '-guard',
      side(s, [
        [21.8, -6, 50],
        [30.8, -6, 50],
        [21.8, -10.4, 54],
        [30.8, -10.4, 54],
        [21.8, -11.4, 61.6],
        [30.8, -11.4, 61.6],
        [21.8, -9.6, 65],
        [30.8, -9.6, 65],
      ]),
    );
  }
  const pivot = m(WRIST);
  hand(WRIST, s, (name, mesh) => {
    part(
      sec + '-' + name,
      mapVertices(mesh, (p) => lerp(pivot, p, HAND)),
    );
  });
}
