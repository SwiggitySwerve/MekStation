/**
 * The backs of the drawn guns. A gun wider than the armor under it can have
 * corners which stand in the air. Where armor lies close behind every one, the
 * seat gets a longer heel; what still hangs is measured. This runs once, on
 * the final seats: it never chooses or moves one.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { isDeepStrictEqual } from 'node:util';
import { Ray, Triangle, Vector3 } from 'three';

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { MountLevel } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import type { ModuleStyle } from '@/components/gameplay/miniatureAssets/weapons';
import type { IGunSizing } from '@/components/gameplay/miniatureAssets/weaponSize';
import type { ISeatHardpoint } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import { heelSurface } from '@/components/gameplay/miniatureAssets/seatParts';
import {
  dot,
  type FrameVec3,
} from '@/components/gameplay/miniatureHierarchy/frames';

import type { IHangingGun } from '../hangingGuns';
import type { IStripMesh } from './stripMesh';

import { assembleCustomMount, seatHardware, valueKey } from '../meshMemory';
import { meshTree } from '../mounts/checks';
import { lensGiver } from './coveredLengths';
import { trySeat, type GalleryTable, type Loadout } from './refine';
import { stripMesh } from './stripMesh';
import { createGalleryVerifier } from './verify';

type Tree = ReturnType<typeof meshTree>;

// Looked up once: Jest's test environments make each global read dear.
const { abs, atan2, PI, sqrt } = Math;

/** Each vertex as seen from the point that `inside` asks about: x, y, z and
 * its distance. Written anew by every call. */
let seen = new Float64Array(0);

/** A back corner farther than this in front of the armor is a fault, in body
 * units: about one hundredth of a mech's height. */
export const HANG_LIMIT = 0.5;
/** The longest heel. A deeper one is a stalk, not the foot of a gun. */
export const HEEL_LIMIT = 1.2;
/** How far a heel ends behind the deepest armor under it. */
const HEEL_SINK = 0.05;
/** A corner this close to armor rests on it. */
const TOUCH = 0.02;

interface IScene {
  readonly body: readonly IMiniatureSurface[];
  readonly level: MountLevel;
  readonly tonnage: number;
}

/** One or more guns on a seat, as a loadout draws them. */
interface IDrawnSeat {
  readonly seat: ISeatHardpoint;
  readonly styles: readonly ModuleStyle[];
  readonly sizing: IGunSizing;
  readonly instanceIds: readonly string[];
  /** A gun alone here which is as long as a flush lens elsewhere. */
  readonly lens: boolean;
}

type IGap = Pick<IHangingGun, 'gap' | 'open'>;

function drawnSeats(
  table: GalleryTable,
  loadout: Loadout,
  { level, tonnage }: IScene,
): IDrawnSeat[] {
  const seats: Omit<IDrawnSeat, 'instanceIds' | 'lens'>[] = [];
  const { placements } = assembleCustomMount(
    {
      assetId: table.chassisId,
      bodySurfaces: [],
      table,
      level,
      loadout,
      tonnage,
    },
    (seat, styles, at, sizing) => {
      // A gun on the side or the top of a limb rests on that side instead.
      if (styles.length && !seat.extraPoint?.side)
        seats.push({ seat, styles: [...styles], sizing });
      return seatHardware(seat, styles, at, sizing);
    },
  );
  return seats.map((drawn) => ({
    ...drawn,
    lens: lensGiver(drawn.seat.id, table.hardpoints, placements) !== undefined,
    instanceIds: placements
      .filter((p) => p.hardpointId === drawn.seat.id)
      .map((p) => p.instanceId),
  }));
}

/** The outline of the back of what is drawn: where the walls of its heel end. */
function backCorners(
  gun: readonly IMiniatureSurface[],
  forward: FrameVec3,
  depth: number,
  { group }: ISeatHardpoint,
): FrameVec3[] {
  const { positions, normals } = heelSurface(gun, forward, depth, group);
  const at = (list: Float32Array, i: number): FrameVec3 => [
    list[i],
    list[i + 1],
    list[i + 2],
  ];
  const starts = Array.from({ length: positions.length / 3 }, (_, i) => 3 * i);
  const back = starts.reduce(
    (low, i) => Math.min(low, dot(at(positions, i), forward)),
    Infinity,
  );
  const corners = new Map<string, FrameVec3>();
  for (const i of starts) {
    const p = at(positions, i);
    const wall = Math.abs(dot(at(normals, i), forward)) < 0.5;
    if (wall && dot(p, forward) - back < 1e-3)
      corners.set(p.map((v) => Math.round(v * 1000)).join(), p);
  }
  return Array.from(corners.values());
}

function touches(node: Tree, at: Vector3, scratch = new Vector3()): boolean {
  if (node.box.distanceToPoint(at) > TOUCH) return false;
  if (node.items)
    return node.items.some(
      ({ pts }) =>
        new Triangle(...pts).closestPointToPoint(at, scratch).distanceTo(at) <=
        TOUCH,
    );
  return touches(node.l!, at, scratch) || touches(node.r!, at, scratch);
}

/** Distance to the first surface on a ray. */
function firstHit(node: Tree, ray: Ray, hit = new Vector3()): number {
  if (!ray.intersectsBox(node.box)) return Infinity;
  if (node.items)
    return node.items.reduce(
      (near, { pts }) =>
        ray.intersectTriangle(...pts, false, hit)
          ? Math.min(near, hit.distanceTo(ray.origin))
          : near,
      Infinity,
    );
  return Math.min(firstHit(node.l!, ray, hit), firstHit(node.r!, ray, hit));
}

/** Distance to the nearest surface, where it is less than `limit`. */
function nearest(
  node: Tree,
  at: Vector3,
  limit = Infinity,
  scratch = new Vector3(),
): number {
  if (node.box.distanceToPoint(at) >= limit) return limit;
  if (node.items)
    return node.items.reduce((near, { pts }) => {
      const to = new Triangle(...pts).closestPointToPoint(at, scratch);
      const distance = to.distanceTo(at);
      // A triangle without area has no nearest point: the distance is NaN.
      return distance < near ? distance : near;
    }, limit);
  return nearest(node.r!, at, nearest(node.l!, at, limit, scratch), scratch);
}

/** Whether a point is inside closed armor, by the solid angle around it. Shells
 * overlap and some are turned inside out, so no single hit can tell. The
 * inner wall of a hollow print, as on the Eyrie, cancels its outer one out. A
 * back in that hollow is behind closed armor, so each shell counts alone too. */
function inside(
  { positions, indices, shells }: IStripMesh,
  { x, y, z }: Vector3,
): boolean {
  // Plain numbers, and each vertex measured once: a body has some 27,000
  // triangles here, and each vertex is a corner of about six.
  if (seen.length < (4 * positions.length) / 3)
    seen = new Float64Array((8 * positions.length) / 3);
  const v = seen;
  for (let p = 0, i = 0; p < positions.length; p += 3, i += 4) {
    const dx = positions[p] - x,
      dy = positions[p + 1] - y,
      dz = positions[p + 2] - z;
    v[i] = dx;
    v[i + 1] = dy;
    v[i + 2] = dz;
    v[i + 3] = sqrt(dx * dx + dy * dy + dz * dz);
  }
  // Half the solid angle of a full sphere is 2 pi.
  const around = (angle: number) => abs(angle) > PI;
  let total = 0;
  for (const { triangles } of shells) {
    let angle = 0;
    for (const t of triangles) {
      const a = 4 * indices[3 * t],
        b = 4 * indices[3 * t + 1],
        c = 4 * indices[3 * t + 2];
      const ax = v[a],
        ay = v[a + 1],
        az = v[a + 2],
        la = v[a + 3];
      const bx = v[b],
        by = v[b + 1],
        bz = v[b + 2],
        lb = v[b + 3];
      const cx = v[c],
        cy = v[c + 1],
        cz = v[c + 2],
        lc = v[c + 3];
      const across =
        la * lb * lc +
        (ax * bx + ay * by + az * bz) * lc +
        (bx * cx + by * cy + bz * cz) * la +
        (cx * ax + cy * ay + cz * az) * lb;
      const volume =
        ax * (by * cz - bz * cy) +
        ay * (bz * cx - bx * cz) +
        az * (bx * cy - by * cx);
      angle += atan2(volume, across);
    }
    if (around(angle)) return true;
    total += angle;
  }
  return around(total);
}

/** The gap behind each gun on a seat. A printed bay's leaning plate has no
 * flat back and is part of the bay. */
type Hang = (drawn: IDrawnSeat, heelDepth?: number) => IGap[];

const rests = ({ gap, open }: IGap) => !open && gap === 0;
const hangs = ({ gap, open }: IGap) => open || gap > HANG_LIMIT;

function createHang({ body, level }: IScene): Hang {
  const armor = new Map<
    ISeatHardpoint['group'],
    { mesh: IStripMesh; tree: Tree }
  >();
  // Most variants of a mech share their guns.
  const known = new Map<string, IGap[]>();
  return ({ seat, styles, sizing }, depth = seat.heelDepth ?? 0) => {
    const key = valueKey([seat, styles, sizing, depth]);
    const before = known.get(key);
    if (before) return before;
    // The heel is what is measured, so it is not armor here.
    const { heelDepth: _, ...bare } = seat;
    const { supports, weapons, slotFrames } = seatHardware(
      bare,
      styles,
      level,
      sizing,
    );
    let own = armor.get(seat.group);
    if (!own) {
      const armorOf = body.filter((s) => s.group === seat.group);
      const mesh = stripMesh(armorOf, seat.group);
      armor.set(seat.group, (own = { mesh, tree: meshTree(armorOf) }));
    }
    const held = [
      own,
      { mesh: stripMesh(supports, seat.group), tree: meshTree(supports) },
    ];
    const gaps = weapons.map((gun, i) => {
      const { forward } = slotFrames?.[i] ?? seat.anchor.rest;
      const back = new Vector3(...forward).negate();
      const heel = styles.length === 1 ? depth : 0;
      const corners = backCorners(gun, forward, heel, seat).map((corner) => {
        const at = new Vector3(...corner);
        const least = (to: (tree: Tree) => number) =>
          Math.min(...held.map(({ tree }) => to(tree)));
        if (
          held.some(({ tree }) => touches(tree, at)) ||
          held.some(({ mesh }) => inside(mesh, at))
        )
          return { gap: 0, open: false };
        const ray = new Ray(at, back);
        const gap = least((tree) => firstHit(tree, ray));
        return Number.isFinite(gap)
          ? { gap, open: false }
          : { gap: least((tree) => nearest(tree, at)), open: true };
      });
      return {
        gap: Math.max(0, ...corners.map((c) => c.gap)),
        open: corners.some((c) => c.open),
      };
    });
    known.set(key, gaps);
    return gaps;
  };
}

/** A heel belongs to the mesh it was measured on. Seats which one detail
 * level takes from the other come without it. */
export const unheeled = (seats: readonly ISeatHardpoint[]): ISeatHardpoint[] =>
  seats.map(({ heelDepth: _, ...seat }) => seat);

/** The guns of each loadout whose back stands in the air. `asPrinted` are the
 * instances the artist's own pieces are drawn for. */
export function hangingBacks(
  table: GalleryTable,
  loadouts: readonly Loadout[],
  scene: IScene,
  asPrinted: (loadout: number) => readonly string[] = () => [],
): IHangingGun[][] {
  const hang = createHang(scene);
  return loadouts.map((loadout, n) =>
    drawnSeats(table, loadout, scene).flatMap((drawn) =>
      hang(drawn).flatMap((found, i) => {
        const gun = drawn.instanceIds[i];
        return hangs(found) && !asPrinted(n).includes(gun)
          ? [{ gun, seat: drawn.seat.id, ...found }]
          : [];
      }),
    ),
  );
}

/** The seats whose gun is as short as a lens elsewhere and does not rest on
 * the armor. A gun which stands out so little is a loose plate wherever a gap
 * shows behind it, so it may not have that length there. */
export function hoveringLenses(
  table: GalleryTable,
  loadouts: readonly Loadout[],
  scene: IScene,
): string[] {
  const hang = createHang(scene);
  const hovering = loadouts
    .flatMap((loadout) => drawnSeats(table, loadout, scene))
    .filter((drawn) => drawn.lens && !hang(drawn).every(rests));
  return Array.from(new Set(hovering.map(({ seat }) => seat.id)));
}

/** Gives each seat with a hanging stock gun the heel which carries every stock
 * gun there into the armor, where that is short and changes no other check. A
 * gun as short as a lens gets one for any gap, in a trial build too. */
export function withHeels(
  table: GalleryTable,
  stock: readonly Loadout[],
  trials: readonly Loadout[],
  scene: IScene,
): GalleryTable {
  const hang = createHang(scene);
  const on = (loadouts: readonly Loadout[]) =>
    loadouts.flatMap((loadout) => drawnSeats(table, loadout, scene));
  const drawn = [...on(stock), ...on(trials).filter((d) => d.lens)].filter(
    ({ styles }) => styles.length === 1,
  );
  const rows = [...trials, ...stock];
  let checks:
    | {
        fit: Parameters<typeof trySeat>[0];
        verifier: ReturnType<typeof createGalleryVerifier>;
        sections: string[];
      }
    | undefined;
  for (const seat of table.hardpoints) {
    const guns = drawn.filter((d) => d.seat.id === seat.id);
    if (!guns.length || seat.heelDepth !== undefined) continue;
    const gaps = guns.map((d) => ({ ...hang(d)[0], lens: d.lens }));
    const heelDepth = Math.max(...gaps.map((g) => g.gap)) + HEEL_SINK;
    if (
      !gaps.some((g) => (g.lens ? !rests(g) : hangs(g))) ||
      gaps.some((g) => g.open) ||
      heelDepth > HEEL_LIMIT ||
      !guns.every((d) => hang(d, heelDepth).every(rests))
    )
      continue;
    if (!checks) {
      const { body, level, tonnage } = scene;
      const verifier = createGalleryVerifier(body, table, level, tonnage);
      const issues = rows.map((row) => verifier.checkLoadout(row, table));
      checks = {
        verifier,
        fit: { table, issues, moved: [] },
        sections: verifier.checkSections(table),
      };
    }
    const { fit, verifier, sections } = checks;
    const heeled = { ...seat, heelDepth };
    const trial = trySeat(fit, rows, verifier.checkLoadout, seat, heeled);
    if (
      trial &&
      isDeepStrictEqual(trial.issues, fit.issues) &&
      isDeepStrictEqual(verifier.checkSections(trial.table), sections)
    )
      checks.fit = trial;
  }
  return checks?.fit.table ?? table;
}
