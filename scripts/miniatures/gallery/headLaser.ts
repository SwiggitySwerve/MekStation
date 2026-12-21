/**
 * Separate a single measured head laser only when both levels expose the
 * same complete aperture and neither edit can touch the glass.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Vector3 } from 'three';

import type { IMiniatureMount } from '@/components/gameplay/miniatureWorkshop/loadout/types';

import { weaponModuleStyle } from '@/components/gameplay/miniatureAssets/weaponStyle';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import type { IArmStrips } from './armBatteryProof';
import type { IStripResult } from './types';

import { barrelAxis } from './barrelAxis';
import { barrelAxesAgree, pairedBarrel } from './barrels';
import { coversCircle } from './barrelSections';
import { panelTopology } from './chestWells';
import { trimChinSleeve } from './chinSleeve';
import { trimLaserSleeve } from './forearmLaser';
import { fillSocket } from './recessedArmSocket';
import {
  retainedHeadOptic,
  singleHeadWeapon,
  type IHeadOptic,
} from './retainedHeadOptic';
import {
  barrelShape,
  frontFace,
  removalShortfall,
  supported,
} from './stripCandidates';
import { onCenterRoof } from './stripCenterRoof';
import { acrossVisor, visibleLens } from './stripChin';
import { galleryBounds, galleryEyes, stripMesh, StripEdits } from './stripMesh';
import { attachedOnlyTo, span } from './stripShellGeometry';
import { wellGraph } from './stripWells';
import { diskRim } from './stripWellsPatch';

/** The dome slopes across the measured bore. Isolate the inner walls and
 * floor, then require a closed circular outer lip above the visor. */
function dome(strip: IStripResult, optic: IHeadOptic) {
  const { surfaces } = strip;
  const mesh = stripMesh(surfaces, optic.group);
  const { eye } = galleryEyes(surfaces, optic.group);
  if (mesh.shells.length !== 1 || !eye.has) return;
  const graph = wellGraph(mesh);
  const { points, incident } = graph;
  const { corners } = panelTopology(graph);
  const { frame, reach } = optic;
  const origin = new Vector3(...frame.origin);
  const forward = new Vector3(...frame.forward);
  const up = new Vector3(...frame.up);
  const right = forward.clone().cross(up);
  const radius = optic.width / 2;
  const local = new Map<number, Vector3>();
  const neighbors = new Set<number>();
  for (const [i, p] of points.entries()) {
    if (p.distanceToSquared(origin) > 4 * radius ** 2) continue;
    const v = p.clone().sub(origin);
    const q = new Vector3(v.dot(right), v.dot(forward), v.dot(up));
    if (Math.hypot(q.x, q.z) > radius * 1.015 || Math.abs(q.y) > radius * 1.5)
      continue;
    if (p.z <= eye.hi[2]) return;
    local.set(i, q);
    for (const f of incident[i]) {
      if (mesh.materialByTriangle[f] !== M.Helmet) return;
      neighbors.add(f);
    }
  }
  const faces = new Set(
    [...neighbors].filter((f) => corners(f).every((v) => local.has(v))),
  );
  const plane = { normal: forward, shell: 0, d: forward.dot(origin) };
  const support = new Set<number>();
  // Only disk discovery can read the adjacent protected lip. The edit
  // below can remove the verified interior and nothing else.
  const view = (allowed: ReadonlySet<number>) => ({
    ...mesh,
    protectedFaces: new Set(
      [...mesh.protectedFaces].filter((f) => !allowed.has(f)),
    ),
  });
  const rim = diskRim(
    { ...graph, mesh: view(neighbors) },
    plane,
    faces,
    radius * 0.65,
    support,
  );
  if (!rim || rim.length < 8 || rim.length !== support.size) return;
  const lip = rim.map((i) => local.get(i)!);
  if (
    !coversCircle(
      lip.map((p) => Math.atan2(p.z, p.x)),
      Math.PI / 4,
    )
  )
    return;
  const normal = new Vector3();
  for (const [i, a] of lip.entries()) {
    const b = lip[(i + 1) % lip.length];
    const cross = a.clone().cross(b);
    if (Math.abs(Math.hypot(a.x, a.z) - radius) > radius * 0.02 || cross.y <= 0)
      return;
    normal.add(cross);
  }
  normal.normalize();
  if (
    normal.y < 0.8 ||
    lip.some((p) => Math.abs(p.dot(normal)) > radius * 0.05)
  )
    return;
  const allowed = view(faces);
  const edits = new StripEdits(allowed);
  const root = fillSocket(
    { ...graph, mesh: allowed },
    edits,
    L.HEAD,
    {
      origin,
      forward,
      up,
      reach,
      radius,
      rim,
      plane,
      well: { faces, depth: reach },
      flatFloor: true,
    },
    support,
  );
  if (root) return { body: edits.apply(surfaces), root };
}

/** A single square laser casing projects through the sloped roof behind
 * a forward canopy. Trace the upper and lower edges back to the same
 * glass-bearing casting. Its lower edge sets the first clear trim plane. */
function roofSleeve({ surfaces, removals }: IStripResult) {
  if (removals.some((r) => r.location === L.HEAD)) return;
  const { eye, headGroup } = galleryEyes(surfaces, G.Upper);
  if (!eye.has || headGroup !== G.Upper) return;
  const mesh = stripMesh(surfaces, headGroup);
  const { height } = galleryBounds(surfaces);
  const roof = mesh.shells.filter(
    ({ id, lo, hi }) =>
      onCenterRoof({ kind: 'shell', shell: id, lo, hi }, eye) &&
      acrossVisor(eye, lo[0], hi[0]),
  );
  if (roof.length !== 1) return;
  const [s] = roof;
  const part = { kind: 'shell' as const, shell: s.id, lo: s.lo, hi: s.hi };
  const width = span(s, 0);
  if (
    !barrelShape(part, height) ||
    s.lo[1] >= 0 ||
    span(s, 1) < 3 * width ||
    Math.abs(width - span(s, 2)) > 0.02 * width ||
    s.triangles.some((t) => mesh.materialByTriangle[t] !== M.Armor)
  )
    return;
  const lens = supported(mesh, part, 1, height);
  if (
    lens?.support === undefined ||
    !mesh.shells[lens.support].triangles.some(
      (t) => mesh.materialByTriangle[t] === M.Eye,
    ) ||
    !attachedOnlyTo(mesh, s, [lens.support]) ||
    !visibleLens(mesh, lens, undefined, [0.2, Math.SQRT1_2 / 2])
  )
    return;
  const axis = barrelAxis(mesh, lens, 1);
  if (!axis || axis.frame.forward[1] < 0.999999) return;
  const edge = (z: number) => frontFace(mesh, part, lens.center[0], z, 1);
  const bottom = edge(s.lo[2]),
    top = edge(s.hi[2]);
  if (
    bottom.shell !== lens.support ||
    top.shell !== lens.support ||
    top.depth >= lens.center[1] ||
    bottom.depth <= lens.center[1] ||
    bottom.depth - top.depth < width / 2 ||
    bottom.depth - top.depth > width
  )
    return;
  return { mesh, s, axis, depth: bottom.depth };
}

function fitHeadLasers(
  high: IStripResult,
  low: IStripResult,
  loadout: readonly IMiniatureMount[],
) {
  const a = retainedHeadOptic(high);
  if (a) {
    const b = retainedHeadOptic(low);
    if (
      !b ||
      a.group !== G.Upper ||
      b.group !== a.group ||
      a.recessed !== b.recessed ||
      !barrelAxesAgree(a, b)
    )
      return;
    const fit = a.recessed ? dome : trimChinSleeve;
    const studio = fit(high, a);
    return studio && { studio, board: fit(low, b) };
  }
  if (
    !loadout.some(
      (m) =>
        m.location === L.HEAD &&
        !m.isRearMounted &&
        weaponModuleStyle(m) === 'laser.er.s1',
    )
  )
    return;
  const upper = roofSleeve(high),
    lower = upper && roofSleeve(low);
  if (!upper || !lower) return;
  // Simplification moves the backing slope. Keep the common length
  // exposed on both prints and preserve the rest as a closed collar.
  const depth = Math.max(upper.depth, lower.depth);
  const fit = (strip: IStripResult, { mesh, s, axis }: typeof upper) => {
    const reach = axis.frame.origin[1] - depth;
    if (reach < axis.height / 4 || reach > axis.height) return;
    return trimLaserSleeve(mesh, strip.surfaces, L.HEAD, s, { ...axis, reach });
  };
  const studio = fit(high, upper);
  return studio && { studio, board: fit(low, lower) };
}

/** The caller passes only identified prints with a complete stock roster.
 * A missing second witness leaves the whole previous preview untouched. */
export function pairedHeadLaser(
  { high, low }: IArmStrips,
  loadout: readonly IMiniatureMount[],
): IArmStrips | undefined {
  const warning = removalShortfall({ location: L.HEAD, rear: false }, 0, 1);
  if (
    !high.warnings.includes(warning) ||
    !low.warnings.includes(warning) ||
    singleHeadWeapon(loadout) !== 'laser'
  )
    return;
  const fit = fitHeadLasers(high, low, loadout);
  if (!fit?.board || !pairedBarrel(fit.board.root, fit.studio.root)) return;
  const { studio, board } = fit;
  const apply = (s: IStripResult, fit: typeof studio) => ({
    surfaces: fit.body,
    removals: [...s.removals, fit.root],
    warnings: s.warnings.filter((w) => w !== warning),
  });
  return { high: apply(high, studio), low: apply(low, board) };
}
