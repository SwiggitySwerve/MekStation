/**
 * Struts that make shells of a limb one shell. The gallery takes a lost limb
 * away shell by shell, each by where its middle lies: a shell that stands
 * apart may stay behind, hanging in the air.
 */
import { insideOf } from '../attach';
import { shells, weldCorners } from '../measure';
import {
  add,
  dot,
  lerp,
  mul,
  sub,
  unit,
  weldKey,
  type AddPart,
  type Mesh,
  type Vec3,
} from '../mesh';
import { keepBehind, type Cut } from '../printCut';
import { hull } from '../solids';

const corners = (mesh: Mesh): readonly Vec3[] => weldCorners(mesh).points;

/** Adds struts to the body once every one of them shares a corner with each of
 * the shells it holds together, as they are in the body. */
export function addStruts(
  part: AddPart,
  name: string,
  struts: Mesh,
  ...held: Mesh[]
): void {
  const ends = held.map((mesh) => new Set(mesh.flat().map(weldKey)));
  const loose = shells(struts).filter(
    ({ mesh }) =>
      !ends.every((keys) => mesh.flat().some((p) => keys.has(weldKey(p)))),
  );
  if (loose.length)
    throw Error(`Stinger: ${loose.length} struts of ${name} miss a shell`);
  part(name, struts);
}

const gap = (p: Vec3, q: Vec3): number => Math.hypot(...sub(p, q));

/** The shortest link between two shells, sharing one corner with each. */
export function tie(a: Mesh, b: Mesh): Mesh {
  const ends = corners(b);
  let best: { d: number; p: Vec3; q: Vec3 } | undefined;
  for (const p of corners(a))
    for (const q of ends) {
      const d = gap(p, q);
      // Closer than this the link has no body of its own.
      if (d > 0.1 && (!best || d < best.d)) best = { d, p, q };
    }
  if (!best) throw Error('Nothing to tie');
  const middle = lerp(best.p, best.q, 0.5);
  return hull([
    best.p,
    best.q,
    add(middle, [0.35, 0, 0.2]),
    add(middle, [0, 0.35, -0.2]),
  ]);
}

export interface IWeld {
  /** Most struts: there are fewer when no more corners fit. */
  readonly count: number;
  /** Longest strut. */
  readonly reach: number;
  /** Least distance between the ends of two struts. */
  readonly apart: number;
  /** Corners that thicken a strut, round its middle. */
  readonly thicken: (middle: Vec3) => Vec3[];
}

/** Join two shells that cross, by struts inside the overlap. Each runs from a
 * corner of one shell, buried in the other, to a corner of the other. They are
 * long and thick, so the board model keeps them; it drops a mere tie. */
export function weld(
  a: Mesh,
  b: Mesh,
  { count, reach, apart, thicken }: IWeld,
): Mesh {
  const buried = (mesh: Mesh, other: Mesh): Vec3[] =>
    corners(mesh).filter(insideOf(other));
  const [from, to] = [buried(a, b), buried(b, a)];
  const out: Mesh = [];
  const used: Vec3[] = [];
  const free = (p: Vec3): boolean => used.every((u) => gap(u, p) >= apart);
  for (let n = 0; n < count; n++) {
    let best: { d: number; p: Vec3; q: Vec3 } | undefined;
    for (const p of from.filter(free))
      for (const q of to) {
        const d = gap(p, q);
        if (d <= reach && (!best || d > best.d) && free(q)) best = { d, p, q };
      }
    if (!best) break;
    const { p, q } = best;
    used.push(p, q);
    out.push(...hull([p, q, ...thicken(lerp(p, q, 0.5))]));
  }
  if (!out.length) throw Error('Shells to weld do not overlap');
  return out;
}

/** Struts of a limb: they bend toward the middle of the body. */
export const inward = ([x, y, z]: Vec3): Vec3[] => [
  [x - 2 * Math.sign(x), y, z + 1],
  [x, y + 1, z - 2],
];

/** Struts of a lip round a tube: they bend toward its axis, so that none shows
 * outside. */
export const towardAxis =
  (origin: Vec3, axis: Vec3) =>
  (middle: Vec3): Vec3[] => {
    const d = unit(axis);
    const on = add(origin, mul(d, dot(sub(middle, origin), d)));
    const at = lerp(middle, on, 0.6);
    return [
      add(at, [0, 0, 0.8]),
      add(at, [0.8, 0, -0.5]),
      add(at, [-0.8, 0, -0.5]),
    ];
  };

export interface ITube {
  /** The artist's tube, and where it is cut short inside its new end. */
  readonly tube: Mesh;
  readonly cut: Cut;
  readonly parent: Mesh;
  /** How the tube is held to its parent. */
  readonly root: IWeld;
  /** Our own end piece, and how it is held to the tube. */
  readonly end: { readonly name: string; readonly mesh: Mesh };
  readonly rim: IWeld;
}

/** Cut a tube of the artist's short, put an end of our own on it and hold both
 * to the limb. `names` are the tube's name and its side. */
export function fitTube(
  part: AddPart,
  [name, tag]: readonly [string, string],
  { tube, cut, parent, root, end, rim }: ITube,
): void {
  const short = keepBehind(tube, ...cut);
  part(name + tag, short);
  addStruts(
    part,
    `${name}-weld${tag}`,
    weld(short, parent, root),
    short,
    parent,
  );
  part(`${name}-${end.name}${tag}`, end.mesh);
  addStruts(
    part,
    `${name}-${end.name}-weld${tag}`,
    weld(end.mesh, short, rim),
    end.mesh,
    short,
  );
}
