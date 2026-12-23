/**
 * Independent triangle tests on candidate weapons before material merging.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Ray, Vector3 } from 'three';

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { MountLevel } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import type { ModuleStyle } from '@/components/gameplay/miniatureAssets/weapons';
import type { IGunSizing } from '@/components/gameplay/miniatureAssets/weaponSize';
import type { IFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import type { ISeatHardpoint } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import { isCoverPlate } from '@/components/gameplay/miniatureAssets/coverPlate';
import { seatHardware } from '@/components/gameplay/miniatureAssets/seatHardware';
import { rotation } from '@/components/gameplay/miniatureHierarchy/frames';
import { isFiniteVec3 } from '@/components/gameplay/miniatureHierarchy/hardpointGeometry';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';

import type { IArtistStock, IMeasuredMouth } from './stockPieces';

import { crosses, meshTree, sweptSeats } from '../mounts/checks';
import { heldList, type HeldAssemblies } from './heldAssembly';
import { printedPartCheck } from './printedParts';

type Tree = ReturnType<typeof meshTree>;

interface IHardware {
  readonly seat: ISeatHardpoint;
  readonly styles: readonly ModuleStyle[];
  /** The size of a gun which follows another one of its loadout. Without
   * it the guns are drawn as if they were alone on the mech. */
  readonly sizing?: IGunSizing;
}

interface IPart {
  readonly id: string;
  readonly tree: Tree;
  readonly rays: readonly Ray[];
  /** A cover plate: the body's cut face, drawn with its seat. */
  readonly armour?: boolean;
}

interface ICheckedSeat {
  readonly seat: { id: string; parent: G };
  readonly mesh: readonly IMiniatureSurface[];
  readonly parts: readonly IPart[];
  readonly contacts: readonly Tree[];
  readonly supported: boolean;
  readonly issues: readonly string[];
}

function hits(ray: Ray, node: Tree, hit: Vector3): boolean {
  if (!ray.intersectsBox(node.box)) return false;
  if (node.items)
    return node.items.some(
      (t) => ray.intersectTriangle(...t.pts, false, hit) !== null,
    );
  return hits(ray, node.l!, hit) || hits(ray, node.r!, hit);
}

/** Probe along the bore from the frontmost rim and four inner points.
 * Sampling the whole module's center would miss offset guns sharing a seat.
 * This is a clearance sample, not proof that every molded tube is open. */
export function muzzleRays(
  mesh: readonly IMiniatureSurface[],
  frame: IFrame,
): Ray[] {
  const [right, forward, up] = rotation(frame).map((v) => new Vector3(...v));
  const v = new Vector3();
  let front = -Infinity;
  for (const { positions } of mesh)
    for (let i = 0; i < positions.length; i += 3)
      front = Math.max(front, v.fromArray(positions, i).dot(forward));
  if (!Number.isFinite(front)) return [];
  let x0 = Infinity,
    x1 = -Infinity,
    z0 = Infinity,
    z1 = -Infinity;
  for (const { positions } of mesh)
    for (let i = 0; i < positions.length; i += 3) {
      if (v.fromArray(positions, i).dot(forward) < front - 0.12 * frame.scale)
        continue;
      const x = v.dot(right),
        z = v.dot(up);
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      z0 = Math.min(z0, z);
      z1 = Math.max(z1, z);
    }
  const center = forward
    .clone()
    .multiplyScalar(front + 0.003 * frame.scale)
    .addScaledVector(right, (x0 + x1) / 2)
    .addScaledVector(up, (z0 + z1) / 2);
  const dx = (x1 - x0) / 4,
    dz = (z1 - z0) / 4;
  return sampleRays(center, forward, right, up, dx, dz);
}

function sampleRays(
  center: Vector3,
  forward: Vector3,
  right: Vector3,
  up: Vector3,
  dx: number,
  dz: number,
): Ray[] {
  return [
    [0, 0],
    [dx, 0],
    [-dx, 0],
    [0, dz],
    [0, -dz],
  ].map(
    ([x, z]) =>
      new Ray(
        center.clone().addScaledVector(right, x).addScaledVector(up, z),
        forward,
      ),
  );
}

/** Validate the measured plane before Three.js can default a missing
 * coordinate or discard an extra one at either verification boundary. */
export function measuredAperturePlane(
  mouth: IMeasuredMouth,
  frame: IFrame,
): { forward: Vector3; right: Vector3 } | undefined {
  if (
    !mouth ||
    !isFiniteVec3(mouth.origin) ||
    !isFiniteVec3(mouth.direction) ||
    !(mouth.radius > 0) ||
    !Number.isFinite(mouth.radius)
  )
    return;
  const forward = new Vector3(...mouth.direction);
  const right = forward.clone().cross(new Vector3(...frame.up));
  if (
    !(Math.abs(forward.lengthSq() - 1) < 1e-6) ||
    !(right.lengthSq() > 1e-6) ||
    !(forward.dot(new Vector3(...frame.forward)) > 0)
  )
    return;
  return { forward, right: right.normalize() };
}

/** A stepped or split bank may have armor between the visible apertures.
 * Probe each physical aperture in its own plane, including recessed rows.
 * The seat's up vector preserves roll around the measured firing axis. */
function apertureRays(mouths: readonly IMeasuredMouth[], frame: IFrame): Ray[] {
  return mouths.flatMap((mouth) => {
    const plane = measuredAperturePlane(mouth, frame);
    if (!plane) throw Error('Invalid measured firing aperture');
    const { forward, right } = plane;
    const up = right.clone().cross(forward);
    const center = new Vector3(...mouth.origin).addScaledVector(
      forward,
      0.003 * frame.scale,
    );
    return sampleRays(
      center,
      forward,
      right,
      up,
      mouth.radius / 2,
      mouth.radius / 2,
    );
  });
}

export const indices = (mesh: readonly IMiniatureSurface[]): number =>
  mesh.reduce((sum, s) => sum + s.indices.length, 0);

function checkSeat(
  { seat, styles }: Pick<IHardware, 'seat' | 'styles'>,
  level: MountLevel,
  hull: Tree,
  other: Tree,
  resolveHardware: IArtistStock['hardware'],
  sizing: IGunSizing,
): ICheckedSeat {
  const { supports, weapons, slotFrames, mouths } = resolveHardware(
    seat,
    styles,
    level,
    sizing,
  );
  const issues: string[] = [];
  const braces: IPart[] = supports.map((s, i) => ({
    id: seat.id + '[plate' + i + ']',
    tree: meshTree([s]),
    rays: [],
    armour: isCoverPlate(s),
  }));
  const guns: IPart[] = weapons.map((mesh, i) => ({
    id: seat.id + '[' + i + ']',
    tree: meshTree(mesh),
    rays:
      mouths && weapons.length === 1
        ? apertureRays(mouths, seat.anchor.rest)
        : muzzleRays(mesh, slotFrames?.[i] ?? seat.anchor.rest),
  }));
  if (
    braces.some((p) => !crosses(p.tree, hull)) ||
    (!styles.length && !braces.length)
  )
    issues.push((styles.length ? 'support:' : 'cover:') + seat.id);
  if (guns.length !== styles.length) issues.push('placement:' + seat.id);
  for (const gun of guns) {
    if (
      !gun.rays.length ||
      (!crosses(gun.tree, hull) &&
        !braces.some((p) => crosses(p.tree, gun.tree)))
    )
      issues.push('floating:' + gun.id);
  }
  const supported = issues.length === 0;
  const parts = [...guns, ...braces];
  const contacts = [
    ...braces,
    ...guns.filter((g) => !braces.some((b) => crosses(b.tree, g.tree))),
  ].map((p) => p.tree);
  if (parts.some((p) => crosses(p.tree, other)))
    issues.push('cross-group:' + seat.id);
  const hit = new Vector3();
  for (const gun of guns) {
    if (gun.rays.some((ray) => hits(ray, hull, hit) || hits(ray, other, hit)))
      issues.push('blocked:' + gun.id);
  }
  return {
    seat: { id: seat.id, parent: seat.group },
    mesh: [...supports, ...weapons.flat()],
    parts,
    contacts,
    supported,
    issues,
  };
}

/** Turning cannot change height. Avoid constructing six transformed trees
 * when the stationary and moving meshes have disjoint vertical intervals. */
function reaches(gear: ICheckedSeat, tree: Tree) {
  return gear.parts.some(
    ({ tree: { box } }) =>
      box.max.z >= tree.box.min.z && box.min.z <= tree.box.max.z,
  );
}

export type InspectSeat = (input: IHardware) => ICheckedSeat;
export interface IClearanceCheck {
  readonly resolveHardware: IArtistStock['hardware'];
  readonly sizing: IGunSizing;
  inspect: InspectSeat;
  check(
    hardware: readonly IHardware[],
    assembled: readonly IMiniatureSurface[],
    held?: HeldAssemblies,
  ): string[];
}

export function createClearanceCheck(
  body: readonly IMiniatureSurface[],
  level: MountLevel,
  sizing: IGunSizing,
  resolveHardware: IArtistStock['hardware'] = seatHardware,
): IClearanceCheck {
  const upper = body.filter((s) => s.group === G.Upper);
  const lower = body.filter((s) => s.group === G.Lower);
  const top = meshTree(upper),
    bottom = meshTree(lower);
  const prepared = { base: body };
  // The twist set is symmetric. Hold upper weapons still and turn the
  // unarmed lower body to test the inverse interaction as well.
  const inverse = { base: lower.map((s) => ({ ...s, group: G.Upper })) };
  // A new candidate may reuse an ID while moving, scaling or turning its
  // immutable seat. Keep the body trees and untouched seats warm.
  const cache = new WeakMap<ISeatHardpoint, Map<string, ICheckedSeat>>();
  const baseCount = indices(body);
  const inPrintedPart = printedPartCheck(sizing.chassisId, body);

  function inspect(input: IHardware): ICheckedSeat {
    let fits = cache.get(input.seat);
    if (!fits) cache.set(input.seat, (fits = new Map()));
    const size = input.sizing ?? sizing;
    const key = JSON.stringify([input.styles, size.twinReach]);
    const previous = fits.get(key);
    if (previous) return previous;
    const high = input.seat.group === G.Upper;
    const result = checkSeat(
      input,
      level,
      high ? top : bottom,
      high ? bottom : top,
      resolveHardware,
      size,
    );
    fits.set(key, result);
    return result;
  }

  function check(
    hardware: readonly IHardware[],
    assembled: readonly IMiniatureSurface[],
    tools?: HeldAssemblies,
  ): string[] {
    const placed = hardware.map(inspect);
    // Keep each physical tool separate so an intersection with its partner
    // is checked like any other collision, including during a torso twist.
    const seen = new Set<string>();
    for (const held of heldList(tools)) {
      const tree = meshTree(held.mesh);
      const supported = crosses(tree, top);
      const issues = supported ? [] : ['floating:' + held.key];
      if (seen.has(held.key)) issues.push('duplicate:' + held.key);
      seen.add(held.key);
      placed.push({
        seat: { id: held.key, parent: G.Upper },
        mesh: held.mesh,
        supported,
        parts: [{ id: held.key, tree, rays: [] }],
        contacts: [tree],
        issues,
      });
    }
    const issues = placed.flatMap((p) => p.issues);
    if (
      baseCount + placed.reduce((n, p) => n + indices(p.mesh), 0) !==
      indices(assembled)
    )
      issues.push('placement:mesh-count');
    const parts = placed.flatMap((p) =>
      p.parts.map((part) => ({ part, seat: p.seat.id })),
    );
    const hit = new Vector3();
    for (const [i, { part: a, seat }] of parts.entries()) {
      for (let j = i + 1; j < parts.length; j++) {
        const { part: b, seat: other } = parts[j];
        // Contact with one's own supporting hardware is intentional.
        if (seat === other && (!a.rays.length || !b.rays.length)) continue;
        // A neighbouring gun may touch a cover plate as it may touch the
        // body. A plate in front of its muzzle still blocks it.
        const onArmour =
          (a.armour && b.rays.length) || (b.armour && a.rays.length);
        if (!onArmour && crosses(a.tree, b.tree))
          issues.push('collision:' + a.id + '/' + b.id);
        if (a.rays.some((r) => hits(r, b.tree, hit)))
          issues.push('blocked:' + a.id);
        if (b.rays.some((r) => hits(r, a.tree, hit)))
          issues.push('blocked:' + b.id);
      }
    }
    // Only guns have muzzle rays; plates and held tools have none.
    const guns = parts.map((p) => p.part).filter((p) => p.rays.length);
    issues.push(...inPrintedPart(guns));
    if (upper.length && lower.length) {
      const arms = placed.filter((p) => p.seat.parent === G.Upper);
      const legs = placed.filter(
        (p) =>
          p.seat.parent === G.Lower &&
          (reaches(p, top) ||
            arms.some((arm) =>
              arm.parts.some((part) => reaches(p, part.tree)),
            )),
      );
      const lowArms = arms
        .filter((p) => reaches(p, bottom))
        .map((p) => ({
          ...p,
          seat: { id: p.seat.id, parent: G.Lower },
        }));
      if (legs.length)
        for (const t of sweptSeats(prepared, [...legs, ...arms]))
          issues.push('twist:' + t.seat + '@' + t.twistSteps);
      if (lowArms.length)
        for (const t of sweptSeats(inverse, lowArms))
          issues.push('twist:' + t.seat + '@' + -t.twistSteps);
    }
    return issues;
  }
  return { check, inspect, resolveHardware, sizing };
}
