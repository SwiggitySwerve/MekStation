/**
 * An armored control box below a nested chest laser can score as a weapon
 * on the simplified print. Recover the box only with a complete mirrored
 * pair of real collars and their recessed inserts on both meshes.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Vector3 } from 'three';

import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import { rackShape } from '@/components/gameplay/miniatureAssets/weapons/racks';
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

import type { IGalleryRoster, rosterStatus } from './rosters';
import type { IGalleryGeometry, IRemoval, IStripResult } from './types';

import { batteryArms } from './armBatteryProof';
import { barrelFaces, roundRing, section } from './barrelAxis';
import { pairedBarrel } from './barrels';
import { selectsExactly } from './cutsShell';
import { printedPart } from './printedInsert';
import { stripGalleryWeapons } from './strip';
import { frontFace, removalShortfall } from './stripCandidates';
import { stripMesh, StripEdits, type IStripMesh } from './stripMesh';
import { span } from './stripShellGeometry';
import { ShellContacts } from './stripSupports';

type Shell = IStripMesh['shells'][number];
const sides = [L.LEFT_TORSO, L.RIGHT_TORSO];
const rack = rackShape({ variant: 'lrm', size: 3, rating: 20 });
const forward = new Vector3(0, 1, 0),
  right = new Vector3(1, 0, 0),
  up = new Vector3(0, 0, 1);

/** Require a long, straight sleeve tapering to a round mouth, plus an
 * independently supported inset directly behind the center of that rim. */
function port(
  mesh: IStripMesh,
  links: ShellContacts,
  hull: Shell,
  outer: Shell,
) {
  const w = span(outer, 0),
    h = span(outer, 2),
    length = span(outer, 1);
  if (
    outer.lo[0] * outer.hi[0] <= 0 ||
    w <= 0 ||
    length < 3 * h ||
    h <= w ||
    h > 1.35 * w ||
    outer.hi[1] <= 0
  )
    return;
  const neighbors = links.neighbors(outer.id);
  if (neighbors.length !== 2 || !neighbors.includes(hull.id)) return;
  const inner = mesh.shells[neighbors.find((n) => n !== hull.id)!];
  const seated = links.neighbors(inner.id);
  if (
    seated.length !== 2 ||
    !seated.includes(hull.id) ||
    !inner.lo.every((v, i) => v > outer.lo[i] && inner.hi[i] < outer.hi[i]) ||
    Math.abs(span(inner, 0) - span(inner, 2)) > w * 0.04
  )
    return;
  const faces = barrelFaces(mesh, { kind: 'shell', shell: outer.id }, 1);
  const end = outer.hi[1];
  const at = (ratio: number) =>
    section(faces, forward, outer.lo[1] + length * ratio, right, up);
  const back = at(0.25),
    mid = at(0.75),
    nose = at(0.99);
  if (!back || !mid || !nose || nose.width >= w || nose.height >= h) return;
  const rim = roundRing(
    [...new Set(faces.flat())].filter(
      (p) =>
        p.y === end &&
        Math.abs(Math.hypot(p.x - back.x, p.z - back.z) - w / 4) < w * 0.002,
    ),
    Math.PI + 0.01,
  );
  if (
    !rim ||
    [back, mid, nose].some(
      (s) => Math.hypot(s.x - rim.x, s.z - rim.z) > 0.03 * w,
    )
  )
    return;
  const { x, z } = rim;
  const hit = frontFace(mesh, undefined, x, z, 1);
  if (
    hit.shell !== inner.id ||
    end - hit.depth < 0.45 * w ||
    end - hit.depth > w ||
    Math.hypot(
      (inner.lo[0] + inner.hi[0]) / 2 - x,
      (inner.lo[2] + inner.hi[2]) / 2 - z,
    ) >
      0.03 * w
  )
    return;
  return {
    x,
    z,
    end,
    nose,
    w,
    h,
    faces: [...outer.triangles, ...inner.triangles],
  };
}

/** Keep the low panel with its torso. A default lateral clip would leave
 * half the controls attached to the center of the miniature. */
function measure(strip: IStripResult, box: IRemoval) {
  const mesh = stripMesh(strip.surfaces, G.Upper);
  const links = new ShellContacts(mesh);
  const hulls = mesh.shells.filter(
    (s) =>
      s.lo[0] < 0 &&
      s.hi[0] > 0 &&
      s.triangles.some((t) => mesh.materialByTriangle[t] === M.Eye),
  );
  if (hulls.length !== 1) return;
  const [hull] = hulls;
  const parts = mesh.shells
    .flatMap((s) => port(mesh, links, hull, s) ?? [])
    .sort((a, b) => a.x - b.x);
  if (parts.length !== 2) return;
  const [left, rightPort] = parts;
  if (
    left.x >= -left.w ||
    rightPort.x <= rightPort.w ||
    Math.hypot(
      left.x + rightPort.x,
      left.z - rightPort.z,
      left.end - rightPort.end,
      left.w - rightPort.w,
      left.h - rightPort.h,
    ) >
      left.w * 0.03
  )
    return;
  const edits = new StripEdits(mesh);
  if (!edits.remove(parts.flatMap((p) => p.faces))) return;
  const surfaces = edits.apply(strip.surfaces),
    bare = stripMesh(surfaces, G.Upper);
  const roots: IRemoval[] = [];
  for (const [i, { x, z, end, nose, w, h, faces }] of parts.entries()) {
    const hit = frontFace(bare, undefined, x, z, 1);
    const reach = end - hit.depth;
    if (
      hit.triangle === undefined ||
      hit.shell === undefined ||
      bare.protectedFaces.has(hit.triangle) ||
      !bare.shells[hit.shell].triangles.some(
        (t) => bare.materialByTriangle[t] === M.Eye,
      ) ||
      reach < 1.5 * w ||
      reach > 3 * w
    )
      return;
    roots.push({
      location: sides[i],
      rear: false,
      kind: 'shell',
      center: [x, hit.depth, z],
      width: w,
      height: h,
      reach,
      removedTriangles: faces.length,
      capTriangles: 0,
      maxPlugScale: w / rack.w,
      axis: {
        frame: {
          origin: [x, end, z],
          forward: forward.toArray(),
          up: up.toArray(),
          scale: 1,
        },
        width: nose.width,
        height: nose.height,
        reach,
      },
    });
  }
  const control = bare.shells.filter(
    (s) =>
      s.hi[2] < left.z - left.h &&
      s.hi[0] < 0 &&
      s.lo[1] > 0 &&
      Math.hypot(
        (s.lo[0] + s.hi[0]) / 2 - box.center[0],
        (s.lo[2] + s.hi[2]) / 2 - box.center[2],
        span(s, 0) - box.width,
        span(s, 2) - box.height,
      ) <
        box.width * 0.12 &&
      s.triangles.every((t) => bare.materialByTriangle[t] === M.Armor),
  );
  if (control.length !== 1) return;
  const [panel] = control;
  const owner = new ShellContacts(bare).neighbors(panel.id);
  if (
    owner.length !== 1 ||
    !bare.shells[owner[0]].triangles.some(
      (t) => bare.materialByTriangle[t] === M.Eye,
    )
  )
    return;
  const cut: ISectionCut = {
    section: S.LEFT_TORSO,
    group: G.Upper,
    mode: SectionCutMode.REMOVE_SHELLS,
    bounds: { lo: panel.lo, hi: panel.hi },
    plane: { point: panel.lo, normal: [0, 1, 0] },
  };
  if (!selectsExactly(surfaces, bare, cut, control)) return;
  return {
    roots,
    cut,
    strip: {
      surfaces,
      removals: [...strip.removals, ...roots],
      warnings: strip.warnings.filter((w) => !missing.includes(w)),
    },
  };
}

const missing = sides.map((location) =>
  removalShortfall({ location, rear: false }, 0, 1),
);

type Ports = NonNullable<ReturnType<typeof measure>>;

export function pairedLinerPorts(
  high: IStripResult,
  low: IStripResult,
  geometry: IGalleryGeometry,
  status: ReturnType<typeof rosterStatus>,
  original: IStripResult['surfaces'],
  loadout: IGalleryRoster['loadout'],
): { studio: Ports; board: Ports } | undefined {
  if (
    status.weapons.length !== 4 ||
    sides.some(
      (location) =>
        !status.weapons.some(
          (w) =>
            w.location === location &&
            w.isRearMounted === false &&
            w.style === 'laser.er.s2',
        ),
    ) ||
    high.removals.length !== 2 ||
    low.removals.length !== 3 ||
    !missing.every((w) => high.warnings.includes(w)) ||
    !low.warnings.includes(missing[1])
  )
    return;
  const box = low.removals.find((r) => r.location === L.LEFT_TORSO);
  if (!box || box.axis || box.stockPiece || box.openings || box.twin) return;
  // Repeat only the arm cuts, then require that subtracting the single
  // independently identified board panel reproduces the initial strip.
  const restored = stripGalleryWeapons(
    original,
    geometry,
    loadout.filter((m) => m.location && batteryArms.includes(m.location)),
  );
  if (restored.warnings.length || restored.removals.length !== 2) return;
  const mesh = stripMesh(restored.surfaces, G.Upper);
  const panel = printedPart(mesh, box);
  const edits = new StripEdits(mesh);
  if (!panel || !edits.remove(panel.triangles)) return;
  const replay = edits.apply(restored.surfaces);
  // The geometric digest deliberately excludes color and motion ownership.
  if (
    replay.length !== low.surfaces.length ||
    replay.some(
      (s, i) =>
        s.group !== low.surfaces[i].group ||
        s.material !== low.surfaces[i].material,
    ) ||
    surfaceDigest(replay) !== surfaceDigest(low.surfaces)
  )
    return;
  const studio = measure(high, box),
    board =
      studio &&
      measure(
        {
          ...low,
          surfaces: restored.surfaces,
          removals: low.removals.filter((r) => r !== box),
        },
        box,
      );
  if (
    !studio ||
    !board ||
    board.roots.some((r, i) => !pairedBarrel(r, studio.roots[i]))
  )
    return;
  return { studio, board };
}
