/**
 * Preserve a flared plasma sleeve, paired light PPC liners and the two
 * optical plugs and three-bore HAG casting on a pitched QuadVee turret.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Vector3 } from 'three';

import type { ModuleStyle } from '@/components/gameplay/miniatureAssets/weapons';

import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { rosterStatus } from './rosters';
import type { IMeasuredMouth } from './stockPieces';
import type { IGalleryGeometry, IRemoval, IStripResult } from './types';

import {
  barrelFaces,
  seatedBarrel,
  section,
  type IBarrelAxis,
} from './barrelAxis';
import { barrelAxesAgree, pairedBarrel } from './barrels';
import { plasmaSleeve } from './plasmaSleeve';
import { printedPart } from './printedInsert';
import { pairedRemovals } from './registration';
import { distance } from './seats';
import { frontFace, supported } from './stripCandidates';
import { tripleLinerFace } from './stripJacket';
import { galleryBounds, stripMesh, type IStripMesh } from './stripMesh';
import { shellWitness, span, witnessedShell } from './stripShellGeometry';

type Body = IStripResult['surfaces'];
type Shell = IStripMesh['shells'][number];
type Strips = { readonly high: IStripResult; readonly low: IStripResult };
const ppc = 'ppc.light.s1',
  laser = 'laser.er.s1';
const TURRET_HAG = 'gauss.hyper.s2.r20';

export function turretHagTarget(root: IRemoval, style: ModuleStyle): boolean {
  return !root.rear && root.location === L.RIGHT_TORSO && style === TURRET_HAG;
}

function witness(
  root: IRemoval,
  shells: readonly Shell[],
  style: ModuleStyle,
  axis: IBarrelAxis,
): IRemoval {
  return {
    ...root,
    axis,
    sleeveWells: style === TURRET_HAG ? 3 : 1,
    stockPiece: { style, shells: shells.map(shellWitness) },
  };
}

function liner(mesh: IStripMesh, bare: IStripMesh, root: IRemoval) {
  const gun = printedPart(mesh, root);
  if (
    !gun ||
    witnessedShell(bare, shellWitness(gun)) ||
    span(gun, 1) < 2 * Math.max(root.width, root.height) ||
    gun.triangles.some((t) => mesh.protectedFaces.has(t))
  )
    return;
  return gun;
}

function plasma(original: Body, strip: IStripResult, studio: boolean) {
  const roots = strip.removals.filter((r) => r.location === L.RIGHT_ARM);
  const [root] = roots;
  if (
    roots.length !== 1 ||
    root.openings ||
    root.stockPiece ||
    (studio ? !root.axis : root.axis || !root.supportAxis)
  )
    return;
  const mesh = stripMesh(original, G.Upper);
  const bare = stripMesh(strip.surfaces, G.Upper);
  const gun = liner(mesh, bare, root);
  if (!gun) return;
  const axis = plasmaSleeve(mesh, bare, gun, root, strip.surfaces);
  if (!axis) return;
  const sleeve = witness(root, [gun], 'ppc.plasma.s2', axis);
  return {
    ...strip,
    removals: strip.removals.map((r) => (r === root ? sleeve : r)),
  };
}

/** A light PPC's rear shaft remains visible through a slot in the cuff.
 * The measured tip alone would leave the rear of that channel empty. */
function ppcPair(original: Body, strip: IStripResult) {
  const roots = strip.removals.filter((r) => r.location === L.LEFT_ARM);
  if (roots.length !== 2 || roots.some((r) => r.stockPiece || r.openings))
    return;
  const [a, b] = roots.map((r) => r.axis);
  if (
    !a ||
    !b ||
    distance(a.frame.forward, b.frame.forward) > 0.025 ||
    Math.abs(a.width - b.width) > 0.05 * a.width ||
    Math.abs(a.reach - b.reach) > 0.05 * a.reach
  )
    return;
  const mesh = stripMesh(original, G.Upper),
    bare = stripMesh(strip.surfaces, G.Upper);
  const replacements = new Map<IRemoval, IRemoval>();
  for (const root of roots) {
    const gun = liner(mesh, bare, root);
    if (!gun || !root.axis || span(gun, 1) < 4 * root.axis.reach) return;
    replacements.set(root, witness(root, [gun], ppc, root.axis));
  }
  return {
    ...strip,
    removals: strip.removals.map((r) => replacements.get(r) ?? r),
  };
}

/** Revisit all three front slices on the unmodified print. The barrel
 * center is intentionally behind a web of armor between the openings. */
function turretFace(
  mesh: IStripMesh,
  main: Shell,
  root: IRemoval,
  height: number,
  forward: Vector3,
) {
  const shape = {
    kind: 'shell' as const,
    shell: main.id,
    lo: main.lo,
    hi: main.hi,
  };
  const support = frontFace(
    mesh,
    shape,
    root.center[0],
    root.center[2],
    1,
  ).shell;
  if (support === undefined) return;
  const sample = tripleLinerFace(mesh, shape, support, 1, height);
  if (
    !sample ||
    distance(sample.assembly.center, root.center) > 1e-5 ||
    sample.assembly.width !== root.width ||
    sample.assembly.height !== root.height ||
    sample.assembly.reach !== root.reach
  )
    return;
  const faces = barrelFaces(mesh, shape, 1);
  if (!faces.length) return;
  const end = faces.reduce(
    (d, t) => Math.max(d, ...t.map((v) => v.dot(forward))),
    -Infinity,
  );
  const holes = sample.faces
    .map((f) => {
      const point = new Vector3(...f.center);
      point.y += (end - point.dot(forward)) / forward.y;
      return { point, radius: f.radius };
    })
    .sort((a, b) => a.point.x - b.point.x);
  const [left, lower, right] = holes.map((h) => h.point);
  if (
    lower.z >= Math.min(left.z, right.z) ||
    Math.abs(left.z - right.z) > 0.1 * root.width
  )
    return;
  const horizontal = right.clone().sub(left).normalize();
  const up = horizontal.clone().cross(forward).normalize();
  const middle = left.clone().add(lower).add(right).divideScalar(3);
  const shaft = {
    forward,
    right: horizontal,
    up,
    middle,
    width: root.width,
    height: root.height,
  };
  // The opposite turret lens only suggests a direction. The long HAG
  // jacket must independently follow the same line over its buried span.
  for (const portion of [0.1, 0.45, 0.75]) {
    const cut = section(
      faces,
      forward,
      end - portion * span(main, 1),
      horizontal,
      up,
    );
    if (
      !cut ||
      Math.abs(cut.width - root.width) > 0.2 * root.width ||
      Math.abs(cut.height - root.height) > 0.2 * root.height ||
      Math.hypot(cut.x - middle.dot(horizontal), cut.z - middle.dot(up)) >
        0.16 * root.width
    )
      return;
  }
  const axis = seatedBarrel(mesh, sample.assembly, faces, shaft, middle);
  if (axis) return { axis, holes };
}

export function turretMouths(
  mesh: IStripMesh,
  main: Shell,
  root: IRemoval,
  original: Body,
): IMeasuredMouth[] | undefined {
  if (!root.axis || root.sleeveWells !== 3) return;
  const { frame } = root.axis;
  const observation = turretFace(
    mesh,
    main,
    root,
    galleryBounds(original).height,
    new Vector3(...frame.forward),
  );
  if (!observation || !barrelAxesAgree(root.axis, observation.axis)) return;
  return observation.holes.map(({ point, radius }) => ({
    origin: point.toArray(),
    direction: frame.forward,
    radius,
  }));
}

/** The two square lenses are keyed along the diagonal of the pod. Use
 * that line as up and check the cross section at three different depths,
 * including the simplified print, before seating each plug by its own ray. */
function turret(original: Body, strip: IStripResult, basis: IBarrelAxis) {
  const mesh = stripMesh(original, G.Upper),
    bare = stripMesh(strip.surfaces, G.Upper);
  const removed = mesh.shells.filter(
    (s) => !witnessedShell(bare, shellWitness(s)),
  );
  const roots = strip.removals
    .filter((r) => r.location === L.LEFT_TORSO)
    .sort((a, b) => b.center[2] - a.center[2]);
  const hag = strip.removals.find((r) => r.location === L.RIGHT_TORSO);
  if (
    roots.length !== 2 ||
    !hag ||
    hag.rear ||
    hag.kind !== 'shell' ||
    hag.capTriangles
  )
    return;
  const height = galleryBounds(original).height;
  const forward = new Vector3(...basis.frame.forward);
  const up = new Vector3(...roots[0].center)
    .sub(new Vector3(...roots[1].center))
    .projectOnPlane(forward)
    .normalize();
  if (up.z < 0.7 || up.x < 0.4) return;
  const right = forward.clone().cross(up);
  const replacements = new Map<IRemoval, IRemoval>();
  const left = new Set<Shell>();
  for (const root of roots) {
    const shell = liner(mesh, bare, root);
    if (!shell || left.has(shell)) return;
    left.add(shell);
    const fit = supported(
      mesh,
      { kind: 'shell', shell: shell.id, lo: shell.lo, hi: shell.hi },
      1,
      height,
    );
    if (!fit) return;
    const faces = barrelFaces(mesh, fit, 1);
    const end = faces.reduce(
      (d, t) => Math.max(d, ...t.map((v) => v.dot(forward))),
      -Infinity,
    );
    if (
      Math.abs(end - new Vector3(...basis.frame.origin).dot(forward)) >
      0.01 * root.width
    )
      return;
    const slice = (t: number) =>
      section(faces, forward, end - t * span(shell, 1), right, up);
    const mid = slice(0.4);
    if (!mid || Math.abs(mid.width - mid.height) > 0.08 * mid.width) return;
    for (const t of [0.12, 0.78]) {
      const edge = slice(t);
      if (
        !edge ||
        Math.hypot(edge.x - mid.x, edge.z - mid.z) > 0.03 * mid.width ||
        Math.abs(edge.width - mid.width) > 0.05 * mid.width ||
        Math.abs(edge.height - mid.height) > 0.05 * mid.height
      )
        return;
    }
    const middle = forward
      .clone()
      .multiplyScalar(end)
      .addScaledVector(right, mid.x)
      .addScaledVector(up, mid.z);
    const axis = seatedBarrel(
      mesh,
      fit,
      faces,
      { ...mid, forward, right, up, middle },
      middle,
    );
    if (!axis) return;
    replacements.set(root, witness(root, [shell], laser, axis));
  }
  const pieces = removed
    .filter((s) => !left.has(s))
    .sort((a, b) => span(b, 1) - span(a, 1));
  const [main, ...rods] = pieces;
  if (
    !main ||
    main.lo[0] <= 0 ||
    (rods.length !== 0 && rods.length !== 3) ||
    pieces.reduce((n, s) => n + s.triangles.length, 0) !==
      hag.removedTriangles ||
    rods.some((s) =>
      s.lo.some((v, i) => v <= main.lo[i] || s.hi[i] >= main.hi[i]),
    )
  )
    return;
  const observed = turretFace(mesh, main, hag, height, forward);
  if (!observed) return;
  replacements.set(hag, witness(hag, pieces, TURRET_HAG, observed.axis));
  return {
    ...strip,
    removals: strip.removals.map((r) => replacements.get(r) ?? r),
  };
}

/** Do not transfer the geometry to a related loadout or a different
 * appearance. Both original strips must identify every measured shaft. */
export function pairedStockProfiles(
  input: {
    readonly stockId?: string;
    readonly geometry: IGalleryGeometry;
    readonly status: ReturnType<typeof rosterStatus>;
    readonly studio: Body;
    readonly board: Body;
  },
  base: Strips,
): Strips | undefined {
  const { stockId, geometry, status, studio, board } = input;
  if (
    geometry.rigid ||
    status.issues ||
    base.high.warnings.length ||
    base.low.warnings.length
  )
    return;
  const has = (location: L, style: ModuleStyle, n: number) =>
    status.weapons.filter(
      (w) =>
        w.location === location &&
        w.style === style &&
        w.isRearMounted === false,
    ).length === n;
  let high: IStripResult | undefined, low: IStripResult | undefined;
  if (
    stockId === 'initiate-ini-04' &&
    geometry.configuration === C.BIPED &&
    has(L.LEFT_ARM, ppc, 2)
  ) {
    high = ppcPair(studio, base.high);
    low = high && ppcPair(board, base.low);
  } else if (
    geometry.configuration === C.BIPED &&
    has(L.RIGHT_ARM, 'ppc.plasma.s2', 1) &&
    status.weapons.filter((w) => w.location === L.RIGHT_ARM).length === 1
  ) {
    high = plasma(studio, base.high, true);
    low = high && plasma(board, base.low, false);
  } else if (
    stockId === 'notos-a' &&
    geometry.configuration === C.QUADVEE &&
    status.requested === 3 &&
    has(L.LEFT_TORSO, laser, 2) &&
    has(L.RIGHT_TORSO, TURRET_HAG, 1)
  ) {
    if (
      [base.high, base.low].some(
        (s) =>
          s.removals.length !== 3 ||
          s.removals.some((r) => r.openings || r.stockPiece),
      )
    )
      return;
    const pair = Array.from(
      pairedRemovals(base.high.removals, base.low.removals),
    ).find(([b, a]) => a.location === L.LEFT_TORSO && pairedBarrel(b, a));
    if (!pair || !pair[1].axis) return;
    high = turret(studio, base.high, pair[1].axis);
    low = high && turret(board, base.low, pair[1].axis);
  }
  if (!high || !low) return;
  const paired = pairedRemovals(high.removals, low.removals);
  if (
    paired.size !== high.removals.length ||
    paired.size !== low.removals.length
  )
    return;
  for (const [b, a] of paired)
    if (
      a.stockPiece &&
      (a.stockPiece.style !== b.stockPiece?.style || !pairedBarrel(b, a))
    )
      return;
  return { high, low };
}
