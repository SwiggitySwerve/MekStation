import { ShapeUtils, Vector2 } from 'three';

import type { Mesh, Triangle, Vec3, AddPart } from '../mesh';

import { block, place, outward } from '../solids';
interface IFrame {
  out: Vec3;
  back: number;
  face: number;
}
const HOLE: Vec3 = [2.24, 3.04, 0.55];
function oct(x: number, z: number, [w, h, c]: Vec3, y: number): Vec3[] {
  return [
    [-w / 2 + c, -h / 2],
    [w / 2 - c, -h / 2],
    [w / 2, -h / 2 + c],
    [w / 2, h / 2 - c],
    [w / 2 - c, h / 2],
    [-w / 2 + c, h / 2],
    [-w / 2, h / 2 - c],
    [-w / 2, -h / 2 + c],
  ].map(([a, b]) => [x + a, y, z + b]);
}
/** Closed octagonal frame in the x-z plane, from y = back to y = face, with a bevelled front rim. */
function frame(x: number, z: number, { out, back, face }: IFrame) {
  const bevel = 0.16,
    small = ([w, h, c]: Vec3): Vec3 => [
      w - bevel * 2,
      h - bevel * 2,
      c - bevel * 0.4,
    ];
  const loops = [
    oct(x, z, out, back),
    oct(x, z, out, face - bevel),
    oct(x, z, small(out), face),
    oct(x, z, HOLE, face),
    oct(x, z, HOLE, back),
  ];
  const tris: Mesh = [];
  for (let n = 0; n < loops.length; n++) {
    const a = loops[n],
      b = loops[(n + 1) % loops.length];
    for (let i = 0; i < 8; i++) {
      const j = (i + 1) % 8;
      tris.push([a[i], a[j], b[j]], [a[i], b[j], b[i]]);
    }
  }
  return outward(tris);
}

/** Our two-tube missile rack: an octagonal case with two wide octagonal wells, one closed shell. */
function rack(x: number, z: number, face: number, back: number) {
  const [w, h, c, r, d] = [2.1, 2.9, 0.55, 0.5, 0.85];
  const tris: Mesh = [],
    quad = (a: Vec3, b: Vec3, p: Vec3, q: Vec3) =>
      tris.push([a, b, p], [a, p, q]);
  const rear = oct(x, z, [w, h, c], back),
    front = oct(x, z, [w, h, c], face);
  for (let i = 0; i < 8; i++) {
    const j = (i + 1) % 8;
    quad(rear[i], front[i], front[j], rear[j]);
  }
  for (let i = 1; i < 7; i++) tris.push([rear[0], rear[i], rear[i + 1]]);
  const wells = [-h * 0.22, h * 0.22].map((dz) =>
    Array.from({ length: 8 }, (_, i): Vec3 => {
      const t = ((i + 0.5) / 8) * 2 * Math.PI;
      return [x + r * Math.cos(t), face, z + dz + r * Math.sin(t)];
    }),
  );
  const flat = (p: Vec3) => new Vector2(p[0], p[2]),
    points = [...front, ...wells[0], ...wells[1]];
  for (const f of ShapeUtils.triangulateShape(
    front.map(flat),
    wells.map((l) => l.map(flat)),
  )) {
    const t: Triangle = [points[f[0]], points[f[1]], points[f[2]]];
    const facesFront =
      (t[1][2] - t[0][2]) * (t[2][0] - t[0][0]) -
        (t[1][0] - t[0][0]) * (t[2][2] - t[0][2]) >
      0;
    tris.push(facesFront ? t : [t[0], t[2], t[1]]);
  }
  for (const rim of wells) {
    const floor = rim.map(([a, , b]): Vec3 => [a, face - d, b]);
    for (let i = 0; i < 8; i++) {
      const j = (i + 1) % 8;
      quad(rim[j], rim[i], floor[i], floor[j]);
    }
    for (let i = 1; i < 7; i++) tris.push([floor[0], floor[i + 1], floor[i]]);
  }
  return outward(tris);
}

/** Lift out the upper printed boxes, cover the moulded lower panels and
 * put a removable pair of deep wells inside each octagonal rim. */
export function racks(
  part: AddPart,
  x: number,
  z: number,
  tag: string,
  side: number,
) {
  part(
    'upper-rim' + tag,
    frame(x, z, { out: [3.25, 4.05, 0.85], back: 2.6, face: 4.3 }),
  );
  part('WEAPON-upper-rack' + tag, rack(x, z, 4.45, 3.37));
  const low = side * 4.3;
  part(
    'rack-plate' + tag,
    place(block(2.7, 1.4, 3.55, 0.3), { at: [low, 3.6, 30.13] }),
  );
  part(
    'lower-rim' + tag,
    frame(low, 30.13, { out: [2.9, 3.75, 0.75], back: 3, face: 4.47 }),
  );
  part('WEAPON-lower-rack' + tag, rack(low, 30.13, 4.62, 3.6));
}
