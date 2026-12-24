/** Cuts are in the kit's assembly frame, in millimetres. All pieces share
 * the same origin. Normalising them separately would move the joints. */
import { trimProtrusion } from '../../mounts/trim';
import { TrimMode, type ITrimBox } from '../../mounts/trimTypes';
import { bounds, shells } from '../measure';
import {
  weldKey,
  type Triangle,
  fromIndexed,
  lerp,
  mapVertices,
  toIndexed,
  type Mesh,
  type Vec3,
} from '../mesh';
import { keepBehind, planeCut } from '../printCut';
import { place } from '../solids';

export const faceFront = (mesh: Mesh) =>
  mapVertices(mesh, ([x, y, z]) => [-x, -y, z]);
export const middle = (mesh: Mesh) => {
  const { lo, hi } = bounds(mesh);
  return lerp(lo, hi, 0.5);
};

/** Keep the two caps the trim kernel creates, one on each side. */
export function split(
  mesh: Mesh,
  normal: Vec3,
  distance: number,
  box: ITrimBox = { lo: [-100, -100, -100], hi: [100, 100, 100] },
) {
  const result = trimProtrusion(
    {
      ...toIndexed(mesh),
      shells: [{ id: 0, triangles: mesh.map((_, i) => i) }],
    },
    {
      shell: 0,
      plane: { point: planeCut(normal, distance)[0], normal },
      box,
      mode: TrimMode.Split,
    },
  );
  const all = fromIndexed(result);
  return { body: all.slice(0, result.split), piece: all.slice(result.split) };
}

export function headCut(mesh: Mesh) {
  const floor = 36.45;
  const { body, piece } = split(mesh, [0, 0, 1], floor, {
    lo: [-3, -10, 36],
    hi: [3, 10, 45],
  });
  const top = keepBehind(
    keepBehind(piece, [2.25, 0, 0], [1, 0, 0]),
    [-2.25, 0, 0],
    [-1, 0, 0],
  );
  // Sink just the bottom of the narrower cap so the two shells never weld.
  return {
    body,
    head: mapVertices(top, ([x, y, z]) => [
      x,
      y,
      Math.abs(z - floor) < 0.001 ? z - 0.2 : z,
    ]),
  };
}

export function shoulders(mesh: Mesh) {
  const socket = 8.35;
  const { body, piece } = split(mesh, [1, 0, 0], socket);
  return {
    torso: keepBehind(body, [-socket, 0, 0], [-1, 0, 0]),
    ball: place(piece, { at: [0.06, 0, 0] }),
    socket,
  };
}

/** A cut also crosses the adjacent armour. Take away the opposed caps
 * where it goes back together, matching the stored vertices exactly. */
function join(a: Mesh, b: Mesh, axis: number, value: number) {
  const key = (t: Triangle) => t.map(weldKey).sort().join('|');
  const onPlane = (t: Triangle) =>
    t.every((p) => Math.abs(p[axis] - value) < 0.00001);
  const faces = new Set(b.filter(onPlane).map(key));
  const shared = new Set(
    a.filter((t) => onPlane(t) && faces.has(key(t))).map(key),
  );
  return [...a, ...b].filter((t) => !onPlane(t) || !shared.has(key(t)));
}

export const LEG_SPLIT = 14;
export function hips(mesh: Mesh) {
  const deck = keepBehind(mesh, [0, 0, 24.38], [0, 0, 1]);
  // The feet extend farther inboard than the hip bearings.
  const { body, piece } = split(deck, [0, 0, 1], LEG_SPLIT);
  const lower = shells(body);
  const leg = (upper: Mesh, side: number) => {
    const below = lower
      .filter((s) => side * (s.lo[0] + s.hi[0]) > 0)
      .flatMap((s) => s.mesh);
    return place(join(upper, below, 2, LEG_SPLIT), { at: [side * 0.07, 0, 0] });
  };
  const right = split(piece, [1, 0, 0], 3.95);
  const left = split(right.body, [-1, 0, 0], 3.95);
  return {
    pelvis: left.body,
    right: leg(right.piece, 1),
    left: leg(left.piece, -1),
  };
}

/** The sloping front also passes through this plane. Only the small
 * closed pieces flanking it are guns. */
export function chestCut(
  mesh: Mesh,
  face: number,
  high: boolean,
  count: number,
) {
  const { body, piece } = split(mesh, [0, 1, 0], face);
  const guns: Mesh[] = [],
    kept: Mesh = [];
  for (const s of shells(piece)) {
    const [x, , z] = middle(s.mesh);
    if (
      s.size[0] < 4 &&
      s.size[2] < 4 &&
      Math.abs(x) > 2 &&
      (high ? z > 32 : z < 32)
    )
      guns.push(s.mesh);
    else kept.push(...s.mesh);
  }
  if (guns.length !== count)
    throw Error(
      'Blackjack chest: expected ' + count + ' guns, found ' + guns.length,
    );
  return { body: join(body, kept, 1, face), guns };
}
/** An arm's projecting pieces, from bottom to top, inner to outer on the
 * twin flamers. Measure the gun axes from the pieces lifted off this arm. */
export const ARM_FACE = 4.55;
export function forearm(mesh: Mesh, count: number) {
  const { body, piece } = split(mesh, [0, 1, 0], ARM_FACE);
  const guns = shells(piece)
    .map((s) => s.mesh)
    .sort((a, b) => {
      const [x, , z] = middle(a),
        [u, , v] = middle(b);
      return Math.abs(z - v) < 1 ? x - u : z - v;
    });
  if (guns.length !== count)
    throw Error(
      'Blackjack arm: expected ' + count + ' guns, found ' + guns.length,
    );
  return { body, guns };
}
