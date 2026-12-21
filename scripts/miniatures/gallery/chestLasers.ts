/**
 * Three laser mouths on a continuous chest casting. They may share a
 * tapered base or have a paint seam across one of the three shafts.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import { applyFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import {
  SectionCutMode,
  type ISectionCut,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { rosterStatus } from './rosters';
import type { IGalleryGeometry, IRemoval, IStripResult } from './types';

import { barrelAxis, type IBarrelAxis } from './barrelAxis';
import { pairedBarrel } from './barrels';
import { pairedRemovals } from './registration';
import { distance } from './seats';
import {
  clearTrimBox,
  frontFace,
  removalShortfall,
  sliceHardware,
  supported,
  type ISlicePiece,
} from './stripCandidates';
import {
  galleryBounds,
  galleryEyes,
  stripMesh,
  type IStripMesh,
} from './stripMesh';
import { countOpenSeams } from './verifySeams';

interface IPlan {
  readonly axis: IBarrelAxis;
  readonly piece: ISlicePiece;
}
const side = (r: IRemoval) => r.location === L.LEFT_TORSO;
const target = { location: L.LEFT_TORSO, rear: false };
const split = 'strip-open-boundary:' + target.location + ':front';

function measure(mesh: IStripMesh, p: ISlicePiece, height: number) {
  if (p.protected || p.crossings < 6) return;
  const c = supported(mesh, { ...p, kind: 'trim' }, 1, height);
  const axis = c && barrelAxis(mesh, c, 1);
  if (
    !c ||
    !axis ||
    axis.frame.forward[1] < 0.995 ||
    Math.abs(axis.width - axis.height) > axis.width * 0.25
  )
    return;
  const [x, , z] = axis.frame.origin;
  const hit = frontFace(mesh, undefined, x, z, 1);
  if (
    hit.shell !== p.shell ||
    !Number.isFinite(hit.depth) ||
    hit.depth > p.hi[1] - 0.2 * axis.height
  )
    return;
  return axis;
}

/** Two existing collars determine the plane of the third. Accept the
 * remaining tip only if all three independent bores form a triangle. */
function triangle(
  mesh: IStripMesh,
  roots: readonly IRemoval[],
  height: number,
  slice: (d: number) => ISlicePiece[],
) {
  const [a, b] = roots;
  if (!a.axis || !b.axis || a.center[1] !== b.center[1]) return;
  const layer = slice(a.center[1]);
  const tips = layer.filter(
    (p) =>
      p.crossings >= 6 &&
      p.hi[0] < 0 &&
      Math.abs(p.hi[1] - a.axis!.frame.origin[1]) < a.width * 0.05,
  );
  if (tips.length !== 1 || !clearTrimBox(tips[0], layer)) return;
  const piece = tips[0],
    axis = measure(mesh, piece, height);
  if (!axis) return;
  const all = [a.axis, b.axis, axis];
  const w = axis.width;
  if (
    all.some(
      (q, i) =>
        Math.abs(q.width - w) > 0.08 * w ||
        Math.abs(q.height - axis.height) > 0.08 * w ||
        Math.abs(q.reach - axis.reach) > 0.06 * w ||
        Math.abs(q.frame.origin[1] - axis.frame.origin[1]) > 0.05 * w ||
        Math.abs(q.frame.origin[0]) < w * 1.8 ||
        Math.abs(q.frame.origin[0]) > height * 0.2 ||
        Math.abs(distance(q.frame.origin, all[(i + 1) % 3].frame.origin) - w) >
          0.18 * w,
    )
  )
    return;
  return [{ axis, piece }];
}

/** Look for two touching collars over a third, recessed one. The
 * shafts become distinct just in front of their common base. Measure
 * them there, then locate the actual casting behind each bore floor. */
function column(
  mesh: IStripMesh,
  height: number,
  slice: (d: number) => ISlicePiece[],
) {
  const step = height / 160;
  for (let d = height * 0.06; d < height * 0.2; d += step) {
    const layer = slice(d);
    const tips = layer.filter(
      (p) =>
        p.lo[0] > -height * 0.21 &&
        p.hi[0] < -height * 0.07 &&
        p.lo[2] > height * 0.54 &&
        p.hi[2] < height * 0.84 &&
        p.hi[1] - d > step &&
        p.hi[0] - p.lo[0] > 0.025 * height &&
        p.hi[0] - p.lo[0] < 0.06 * height,
    );
    if (tips.length !== 3 || tips.some((t) => !clearTrimBox(t, layer)))
      continue;
    tips.sort((a, b) => b.lo[2] - a.lo[2]);
    const axes = tips.map((p) => measure(mesh, p, height));
    if (!axes.every((a) => !!a)) continue;
    const [u, m, l] = axes.map((a) => a.frame.origin);
    const w = axes[0].width;
    if (
      axes.some(
        (a) =>
          Math.abs(a.width - w) > 0.25 * w ||
          Math.abs(a.frame.origin[0] - u[0]) > 0.1 * w,
      ) ||
      Math.abs(u[1] - m[1]) > 0.07 * w ||
      m[1] - l[1] < 0.2 * w ||
      m[1] - l[1] > 0.6 * w ||
      Math.abs(u[2] - m[2] - w) > 0.3 * w ||
      Math.abs(m[2] - l[2] - 2 * w) > 0.65 * w
    )
      return;
    const floor = ([x, , z]: readonly number[]) =>
      frontFace(mesh, undefined, x, z, 1).depth;
    const base = (depth: number, x: number, z: number) => {
      const parts = slice(depth - step / 2);
      return parts.find(
        (p) =>
          !p.protected &&
          p.crossings >= 6 &&
          p.lo[0] < x &&
          p.hi[0] > x &&
          p.lo[2] < z &&
          p.hi[2] > z &&
          clearTrimBox(p, parts),
      );
    };
    const top = base(Math.min(floor(u), floor(m)), u[0], u[2]);
    const low = base(floor(l), l[0], l[2]);
    if (
      !top ||
      !low ||
      top.lo[2] >= m[2] ||
      top.hi[1] !== tips[0].hi[1] ||
      low.hi[1] !== tips[2].hi[1] ||
      top.lo[2] <= low.hi[2] ||
      [top, low].some((p) => p.hi[0] - p.lo[0] > 1.4 * w) ||
      top.hi[2] - top.lo[2] > 2.6 * w ||
      low.hi[2] - low.lo[2] > 1.4 * w
    )
      return;
    const lower = measure(mesh, low, height);
    if (!lower || distance(lower.frame.origin, l) > 0.12 * w) return;
    const mid = (tips[0].ring.lo[2] + tips[1].ring.hi[2]) / 2;
    const pad = height * 0.0001;
    const first = {
      ...top,
      lo: [top.lo[0], top.lo[1], mid + pad] as [number, number, number],
    };
    const next = {
      ...top,
      hi: [top.hi[0], top.hi[1], mid - pad] as [number, number, number],
    };
    return [
      { piece: first, axis: axes[0] },
      { piece: next, axis: axes[1] },
      { piece: low, axis: lower },
    ];
  }
}

/** The exact-position capper closes an artist edge with different
 * subdivisions on each paint face. Reject new seams or missing backing. */
function stripBank(strip: IStripResult): IStripResult | undefined {
  const roots = strip.removals.filter(side);
  const issue = removalShortfall(target, roots.length, 3);
  if (
    !strip.warnings.includes(issue) ||
    (roots.length !== 0 &&
      (roots.length !== 2 || !strip.warnings.includes(split))) ||
    roots.some((r) => r.kind !== 'trim' || r.rear || !r.axis || r.openings)
  )
    return;
  const { height } = galleryBounds(strip.surfaces);
  const { eye } = galleryEyes(strip.surfaces, G.Upper);
  if (!eye.has) return;
  const mesh = stripMesh(strip.surfaces, G.Upper);
  const carriers = mesh.shells.filter(
    (p) =>
      p.lo[0] < 0 &&
      p.hi[0] > 0 &&
      p.triangles.some((t) => mesh.materialByTriangle[t] === M.Eye),
  );
  if (carriers.length !== 1) return;
  const eligible = new Uint8Array(mesh.shells.length).fill(1);
  const slice = (d: number) => sliceHardware(mesh, d, 1, eligible);
  const plans: IPlan[] | undefined = roots.length
    ? triangle(mesh, roots, height, slice)
    : column(mesh, height, slice);
  if (!plans) return;
  let surfaces = strip.surfaces;
  const removals = [...strip.removals];
  const cuts: ISectionCut[] = [];
  for (const {
    axis,
    piece: { lo, hi, shell },
  } of plans) {
    if (
      shell !== carriers[0].id ||
      lo[1] <= 0 ||
      hi[0] >= 0 ||
      !(hi[2] < eye.lo[2] || hi[0] < eye.lo[0])
    )
      return;
    const { frame, width, height: h } = axis;
    const reach = (frame.origin[1] - lo[1]) / frame.forward[1];
    const center = applyFrame(frame, [0, -reach, 0]);
    const pad = height * 0.0001;
    const cut: ISectionCut = {
      section: S.LEFT_TORSO,
      group: G.Upper,
      mode: SectionCutMode.CLIP_AND_CAP,
      clipBounds: true,
      plane: { point: center, normal: [0, 1, 0] },
      bounds: {
        lo: [lo[0] - pad, lo[1] - pad, lo[2] - pad],
        hi: [hi[0] + pad, hi[1] + pad, hi[2] + pad],
      },
    };
    // The bounded clip reaches every upper shell. Protect even a small
    // adjacent detail whose own cut could close without leaving a seam.
    const bounds = cut.bounds!;
    if (
      mesh.shells.some(
        (s) =>
          s.id !== shell &&
          s.lo.every((v, i) => v <= bounds.hi[i] && s.hi[i] >= bounds.lo[i]),
      )
    )
      return;
    const result = segmentBodySurfaces(surfaces, [cut.section], [cut]);
    if (!result.capTriangles || !result.removedTriangles) return;
    cuts.push(cut);
    surfaces = result.surfaces;
    removals.push({
      ...target,
      kind: 'trim',
      axis: { ...axis, reach },
      center,
      width,
      height: h,
      reach,
      capTriangles: result.capTriangles,
      removedTriangles: result.removedTriangles,
    });
  }
  const bare = stripMesh(surfaces, G.Upper);
  if (
    bare.shells.length !== mesh.shells.length ||
    countOpenSeams(strip.surfaces, surfaces, cuts) ||
    removals
      .filter(side)
      .some(
        ({ center: [x, y, z] }) =>
          Math.abs(frontFace(bare, undefined, x, z, 1).depth - y) >
          height * 1e-5,
      )
  )
    return;
  return {
    surfaces,
    removals,
    warnings: strip.warnings.filter((w) => w !== issue && w !== split),
  };
}

/** Neither a roster match nor one good print proves a complete battery. */
export function pairedChestLasers(
  stripped: { high: IStripResult; low: IStripResult },
  geometry: IGalleryGeometry,
  status: ReturnType<typeof rosterStatus>,
): { high: IStripResult; low: IStripResult } | undefined {
  if (geometry.rigid || geometry.configuration !== C.BIPED || status.issues)
    return;
  const guns = status.weapons.filter((w) => w.location === target.location);
  if (
    guns.length !== 3 ||
    guns.some((w) => w.isRearMounted !== false || w.style !== guns[0].style) ||
    !['laser.er.s2', 'laser.s2'].includes(guns[0].style) ||
    status.weapons.some(
      (w) => w.location === L.CENTER_TORSO && !w.isRearMounted,
    )
  )
    return;
  const high = stripBank(stripped.high);
  const low = high && stripBank(stripped.low);
  if (!high || !low) return;
  const pairs = pairedRemovals(
    high.removals.filter(side),
    low.removals.filter(side),
  );
  if (
    pairs.size === 3 &&
    [...pairs].every(([board, studio]) => pairedBarrel(board, studio))
  )
    return { high, low };
}
