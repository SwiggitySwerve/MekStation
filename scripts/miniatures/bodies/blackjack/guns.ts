import type { Kit } from './kits';

import { bounds } from '../measure';
import {
  mapVertices,
  type AddPart,
  type Mesh,
  type Point2,
  type Vec3,
} from '../mesh';
import { eachSide, pairs } from '../shapes';
import { block, hull, lathe, place } from '../solids';
import { ARM_FACE, chestCut, forearm, middle, split } from './print';
import { racks } from './racks';

const SINK = 0.25;
function seat(
  mesh: Mesh,
  face: number,
  length: number,
  width = 1,
  height = width,
) {
  const [cx, , cz] = middle(mesh);
  return mapVertices(mesh, ([x, y, z]) => [
    cx + (x - cx) * width,
    face + (y - face) * length - SINK,
    cz + (z - cz) * height,
  ]);
}
function lip([inner, outer]: Point2, x: number, face: number, z: number) {
  return place(
    lathe(
      [
        [inner, 0],
        [outer, 0],
        [outer, 0.43],
        [outer - 0.12, 0.55],
        [inner, 0.55],
        [inner, 0],
      ],
      8,
    ),
    { rot: [0, 22.5, 0], at: [x, face - SINK, z] },
  );
}

/** Give the removable barrels a clear bore at both levels. The sleeve
 * follows the centre and length of the gun lifted from this kit. The long
 * barrel has the wider aperture so the heavier gun takes the top socket. */
function sleeve(mesh: Mesh, upper: boolean) {
  const [x, , z] = middle(mesh);
  const length = bounds(mesh).size[1] * (upper ? 1 : 1.4);
  const r = upper ? 1.38 : 0.94;
  const well = r * 0.72;
  return place(
    lathe(
      [
        [0, 0],
        [r, 0],
        [r, length],
        [well, length],
        [well, length * 0.45],
        [0, length * 0.45],
      ],
      12,
    ),
    { at: [x, ARM_FACE - SINK, z] },
  );
}

export function arms(kit: Kit, mesh: Mesh, ball: Mesh, part: AddPart) {
  const twin = kit === 'bj-1x';
  const count = twin ? 3 : kit === 'bj-2' || kit === 'bj-2r' ? 1 : 2;
  const { body, guns } = forearm(mesh, count);
  const pair = pairs(part);
  pair('shoulder-ball', ball);
  pair(
    'arm-plate',
    place(block(2.3, 4.2, 1.2, 0.35, { top: 0.82 }), {
      at: [10.85, -1.3, 37.05],
    }),
  );
  pair('forearm', body);
  if (twin) {
    const [x, , z] = middle(guns[1]);
    const x2 = middle(guns[2])[0];
    pair(
      'flamer-housing',
      place(block(5.3, 2.2, 2.65, 0.24), {
        at: [(x + x2) / 2, ARM_FACE - 1.1, z],
      }),
    );
  }
  guns.forEach((gun, i) => {
    const [x, , z] = middle(gun);
    if (twin && i > 0) {
      // Leave room between the two full-width flamer housings.
      pair(
        'WEAPON-flamer-' + i,
        place(seat(gun, ARM_FACE, 1.85, 1.3, 1), {
          at: [i === 1 ? -0.52 : 0.52, 0, 0],
        }),
      );
    } else {
      const upper = i === count - 1,
        name = upper ? 'upper' : 'lower';
      if (!twin)
        pair(
          name + '-lip',
          lip(upper ? [1.35, 1.75] : [0.85, 1.2], x, ARM_FACE, z),
        );
      pair('WEAPON-' + name, sleeve(gun, upper));
    }
  });
}

function cappedPort(x: number, tag: string, part: AddPart) {
  const z = 29.75;
  const oct = (r: number, y: number) =>
    Array.from({ length: 8 }, (_, i): Vec3 => {
      const a = ((i + 0.5) * Math.PI) / 4;
      return [x + r * Math.cos(a), y, z + r * Math.sin(a)];
    });
  part(
    'port' + tag,
    hull([...oct(1.27, 1.6), ...oct(1.16, 3.45), ...oct(0.9, 4)]),
  );
  part('rim' + tag, lip([0.78, 1.14], x, 4, z));
  part(
    'plug' + tag,
    hull([...oct(0.85, 3.8), ...oct(0.85, 4.25), ...oct(0.55, 4.45)]),
  );
}

export function chest(kit: Kit, mesh: Mesh, part: AddPart) {
  let torso = mesh;
  if (kit === 'bj-2') {
    eachSide((s, tag) => {
      const { body, piece } = split(torso, [0, 1, 0], 3.62, {
        lo: [s === 1 ? 5 : -9, 3, 32],
        hi: [s === 1 ? 9 : -5, 20, 38],
      });
      torso = body;
      const [x, , z] = middle(piece);
      racks(part, x, z, tag, s);
    });
    return torso;
  }
  const count =
    kit === 'bj-1db' || kit === 'bj-4' ? 0 : kit === 'bj-2r' ? 1 : 2;
  const ppc = kit === 'bj-5';
  function ports(n: number, high: boolean) {
    const face = high ? 4.45 : 4;
    const { body, guns } = chestCut(torso, face, high, n);
    torso = body;
    for (const gun of guns) {
      const [x, , z] = middle(gun);
      const name = (high ? 'high' : 'chest') + (x > 0 ? '-right' : '-left');
      part(
        name + '-rim',
        lip(
          high ? [0.88, 1.22] : ppc ? [0.92, 1.17] : [0.78, 1.14],
          x,
          face,
          z,
        ),
      );
      part(
        'WEAPON-' + name,
        seat(gun, face, high ? 1.2 : ppc ? 1 : 1.9, high || ppc ? 1 : 1.5),
      );
    }
  }
  if (count) ports(count, false);
  if (kit === 'bj-1dc') ports(2, true);
  if (count < 2) cappedPort(4, '-right', part);
  if (!count) cappedPort(-4, '-left', part);
  return torso;
}
