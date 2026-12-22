/**
 * A watertight cut can still shear a shoulder housing. Follow integral
 * gun plates to their inside edge and remove separate accessories whole.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Box3, Ray, Vector3 } from 'three';

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { MechConfiguration } from '@/types/unit/BattleMechInterfaces';

import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import { inBounds } from '@/components/gameplay/miniatureHierarchy/bodySegmentationClip';
import {
  SectionCutMode as Mode,
  type ISectionCut,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import {
  sectionSubtree,
  SectionId as S,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import type { IRemoval } from './types';

import { crosses } from '../mounts/checks';
import { registerChestRows } from './chestRows';
import { protectChestLauncher } from './cutsChestLauncher';
import { registerHelmetCrown } from './cutsCrown';
import { joinedFlank } from './cutsGunHousing';
import { registerHeadRotary } from './cutsHeadRotary';
import { registerRoofAttachments } from './cutsRoofAttachments';
import { selectsExactly } from './cutsShell';
import { touches } from './repairFragments';
import { uprightSlices } from './shoulderContacts';
import { backs } from './stripCandidates';
import { galleryEyes, stripMesh, type IStripMesh } from './stripMesh';
import { shellTree, span } from './stripShellGeometry';
import { closedCascade, createSectionGeometryCheck } from './verifySections';

type Shell = IStripMesh['shells'][number];

function nested(mesh: IStripMesh, shell: Shell) {
  return mesh.shells.filter(
    (s) =>
      s !== shell &&
      s.lo.every((v, i) => v > shell.lo[i] && s.hi[i] < shell.hi[i]),
  );
}

function protectedPart(mesh: IStripMesh, shell: Shell) {
  return shell.triangles.some((t) => mesh.protectedFaces.has(t));
}

/** On an elevated welded gun, follow the entire pitched receiver instead
 * of the rim of the narrower barrel. The horizontal slice reports x,z,-y. */
function pitchedEdge(
  mesh: IStripMesh,
  hull: Shell,
  root: IRemoval,
  sign: number,
  wall: number,
) {
  const {
    center: [x, y, z],
    width,
    height,
    axis,
  } = root;
  if (!axis || axis.frame.origin[2] - z < height / 4) return;
  const ribs = uprightSlices(mesh)(z - height * 0.75).filter(
    (p) => sign * (sign < 0 ? p.lo : p.hi)[0] > wall,
  );
  const [rib] = ribs;
  if (
    ribs.length !== 1 ||
    rib.shell !== hull.id ||
    rib.protected ||
    rib.crossings < 3 ||
    x <= rib.lo[0] ||
    x >= rib.hi[0] ||
    z >= rib.hi[1] ||
    Math.abs(-rib.lo[2] - y) > width / 100
  )
    return;
  const edge = sign * (sign < 0 ? rib.hi : rib.lo)[0];
  if (edge < wall) return edge;
}

/** A collar can sit on a plate fused into the torso. Look sideways just
 * behind that collar for a flat, inward-facing wall on the same shell.
 * Move at most half a radius. A bevel or an adjacent shell is not a lip. */
function integralPlate(
  body: readonly IMiniatureSurface[],
  mesh: IStripMesh,
  side: ISectionCut,
  location: L,
  paired: readonly IRemoval[],
  headEdge: number,
): ISectionCut | undefined {
  const roots = paired.filter((r) => r.location === location && !r.rear);
  const [root] = roots;
  if (
    roots.length !== 1 ||
    !root.axis ||
    (root.kind !== 'shell' && (root.kind !== 'trim' || side.bounds))
  )
    return;
  const {
    center: [x, y, z],
    width,
  } = root;
  const sign = side.plane.normal[0],
    wall = sign * side.plane.point[0];
  if (sign * x <= wall || sign * x > wall + width || wall <= headEdge) return;
  const hull = mesh.shells.find(
    (s) => s.lo[0] < 0 && s.hi[0] > 0 && backs(mesh, s, root),
  );
  if (!hull) return;
  const lower = Math.max(headEdge, wall - width / 4);
  const pad = width * 0.002;
  const candidate = (edge: number): ISectionCut | undefined => {
    if (
      edge <= lower ||
      paired.some(
        (r) =>
          (r.location === L.CENTER_TORSO || r.location === L.HEAD) &&
          sign * r.center[0] + r.width / 2 >= edge,
      )
    )
      return;
    return { ...side, plane: { ...side.plane, point: [sign * edge, 0, 0] } };
  };
  if (root.kind === 'trim') {
    const inside = pitchedEdge(mesh, hull, root, sign, wall);
    if (inside === undefined) return;
    const plate = candidate(inside - pad);
    if (plate && joinedFlank(body, [plate], sign)) return plate;
    return;
  }
  const ray = new Ray(
    new Vector3(sign * lower, y - width / 2, z),
    new Vector3(sign, 0, 0),
  );
  const a = new Vector3(),
    b = new Vector3(),
    c = new Vector3(),
    hit = new Vector3();
  const { positions: p, indices } = mesh;
  let edge = -Infinity;
  for (const t of hull.triangles) {
    const i = 3 * indices[t * 3];
    if (
      sign * p[i] >= wall ||
      sign * p[i] < lower ||
      mesh.protectedFaces.has(t)
    )
      continue;
    a.fromArray(p, i);
    b.fromArray(p, 3 * indices[t * 3 + 1]);
    c.fromArray(p, 3 * indices[t * 3 + 2]);
    if (
      Math.max(a.x, b.x, c.x) - Math.min(a.x, b.x, c.x) > pad ||
      !ray.intersectTriangle(a, b, c, true, hit)
    )
      continue;
    edge = Math.max(edge, sign * hit.x - pad);
  }
  return candidate(edge);
}

/** A raised gun can share a painted strip with the visor. Its contact
 * below the glass must stay joined to the main hull after trimming the
 * exposed rail. A valid cap on a loose shard would not be enough. */
function joinedVisor(surfaces: readonly IMiniatureSurface[]) {
  const mesh = stripMesh(surfaces, G.Upper);
  const painted = mesh.shells.filter((s) =>
    s.triangles.some((t) => mesh.materialByTriangle[t] === M.Eye),
  );
  const hull = painted.find((s) => s.lo[0] < 0 && s.hi[0] > 0);
  return (
    hull &&
    painted.every(
      (s) =>
        s === hull || crosses(shellTree(mesh, s.id), shellTree(mesh, hull.id)),
    )
  );
}

function visorRail(
  mesh: IStripMesh,
  shell: Shell,
  side: ISectionCut,
  eye: ReturnType<typeof galleryEyes>['eye'],
): ISectionCut[][] {
  const { lo, hi } = shell,
    sign = side.plane.normal[0];
  if (
    !side.bounds ||
    !side.clipBounds ||
    lo[1] >= 0 ||
    hi[1] <= eye.hi[1] ||
    eye.lo[1] <= 0 ||
    lo[2] >= eye.lo[2] ||
    span(shell, 1) < 3 * Math.max(span(shell, 0), span(shell, 2)) ||
    !shell.triangles.some((t) => mesh.materialByTriangle[t] === M.Eye) ||
    shell.triangles.some(
      (t) => mesh.protectedFaces.has(t) && mesh.materialByTriangle[t] !== M.Eye,
    )
  )
    return [];
  const pad = span(shell, 0) * 0.002;
  const wall = side.plane.point[0] + sign * pad;
  const edge = (sign < 0 ? hi : lo)[0] - sign * pad;
  const { lo: low, hi: high } = side.bounds;
  if (sign * edge <= 0 || sign * edge >= sign * wall) return [];
  // Overlap the main wall slightly. Keep the central bearing below
  // the visor, and cut the top and the overhanging back separately.
  const trim = (z: number, y: number): ISectionCut => ({
    ...side,
    plane: { point: [edge, 0, 0], normal: side.plane.normal },
    bounds: {
      lo: [sign < 0 ? wall : low[0], low[1], z],
      hi: [sign < 0 ? high[0] : wall, y, high[2]],
    },
  });
  const top = eye.hi[2] + pad;
  const bottom = (lo[2] + eye.lo[2]) / 2;
  const flat = [trim(top, high[1]), trim(bottom, 0)];
  // Bevel the exposed shelf at 2:1 from the outer glass edge. Keep
  // the entire bearing below the glass and never touch a second shell.
  const glass = (sign < 0 ? eye.lo : eye.hi)[0] + sign * pad;
  const floor = top - (sign * (wall - glass)) / 2;
  if (sign * (glass - edge) <= 0 || floor >= top || floor <= eye.lo[2])
    return [flat];
  const wedge = new Box3(
    new Vector3(Math.min(wall, glass), low[1], floor),
    new Vector3(Math.max(wall, glass), high[1], top),
  );
  if (mesh.shells.some((s) => s !== shell && touches(wedge, mesh, s.triangles)))
    return [flat];
  const bevel: ISectionCut = {
    ...side,
    plane: {
      point: [glass, 0, top],
      normal: [sign / Math.sqrt(5), 0, 2 / Math.sqrt(5)],
    },
    bounds: {
      lo: [Math.min(wall, edge), low[1], bottom],
      hi: [Math.max(wall, edge), high[1], high[2]],
    },
  };
  return [[...flat, bevel], flat];
}

export function registerTorsoAttachments(
  body: readonly IMiniatureSurface[],
  cuts: readonly ISectionCut[],
  paired: readonly IRemoval[],
  configuration: MechConfiguration,
): readonly ISectionCut[] {
  const head = cuts.find((c) => c.section === S.HEAD && c.group === G.Upper);
  if (!head?.bounds) return cuts;
  const { eye, headGroup } = galleryEyes(body, G.Upper);
  if (!eye.has) return cuts;
  const mesh = stripMesh(body, G.Upper);
  const roof =
    headGroup === G.Upper
      ? registerRoofAttachments(
          body,
          cuts,
          paired,
          configuration,
          mesh,
          eye,
          head,
        )
      : cuts;
  if (!head.clipBounds)
    return registerChestRows(body, roof, paired, configuration, head);
  const check = createSectionGeometryCheck(body);
  let result = protectChestLauncher(mesh, roof, paired, eye, check);
  for (const [section, location, sign] of [
    [S.LEFT_TORSO, L.LEFT_TORSO, -1],
    [S.RIGHT_TORSO, L.RIGHT_TORSO, 1],
  ] as const) {
    let side = cuts.find((c) => c.section === section);
    if (
      !side ||
      side.group !== G.Upper ||
      side.mode !== Mode.CLIP_AND_CAP ||
      side.plane.normal[0] !== sign
    )
      continue;
    const headEdge = sign * (sign < 0 ? head.bounds.lo : head.bounds.hi)[0];
    const plate = integralPlate(body, mesh, side, location, paired, headEdge);
    if (plate && !check(plate).length) {
      const combined = result.map((c) => (c === side ? plate : c));
      if (closedCascade(body, combined, plate, configuration)) {
        result = combined;
        side = plate;
      }
    }
    const wall = side.plane.point[0];
    const roots = paired.filter(
      (r) =>
        r.location === location &&
        !r.rear &&
        r.kind === 'shell' &&
        r.center[2] > eye.hi[2] &&
        sign * (r.center[0] - wall) > 0,
    );
    for (const shell of mesh.shells) {
      const { lo, hi } = shell;
      if (
        lo[0] >= wall ||
        hi[0] <= wall ||
        lo[0] * hi[0] <= 0 ||
        lo[2] < head.bounds.lo[2] ||
        hi[2] <= eye.hi[2] ||
        // Never remove a complete casing also containing a different
        // section's mounting patch, even when that shell has a clear bore.
        paired.some(
          (r) => r.location !== location && inBounds(...r.center, shell),
        )
      )
        continue;
      const parts = [shell, ...nested(mesh, shell)];
      if (parts.length > 2 || (parts[1] && protectedPart(mesh, parts[1])))
        continue;
      const supported = roots.some((r) => backs(mesh, shell, r));
      if (protectedPart(mesh, shell)) {
        if (!supported) continue;
        for (const trim of visorRail(mesh, shell, side, eye)) {
          if (trim.some((c) => check(c).length)) continue;
          const combined = [...result, ...trim];
          if (!closedCascade(body, combined, side, configuration)) continue;
          const damage = segmentBodySurfaces(
            body,
            sectionSubtree(section, configuration),
            combined,
          );
          if (!joinedVisor(damage.surfaces)) continue;
          result = combined;
          break;
        }
        continue;
      }
      // A tall rear mast and its inset banner are independent of the
      // forward weapon roster. Require both to stand clear of the visor.
      const mast =
        parts.length === 2 &&
        hi[1] < 0 &&
        span(shell, 2) > span(shell, 1) &&
        span(shell, 2) > 3 * span(shell, 0) &&
        sign * (sign < 0 ? hi : lo)[0] >
          sign * (sign < 0 ? eye.lo : eye.hi)[0] &&
        parts[1].hi[2] > eye.hi[2];
      if (!mast && !supported) continue;
      // A projecting trim piece can put its centroid inside the housing
      // bounds. Narrow the selector and prove exact membership each time.
      for (const inset of [0, 0.1, 0.25]) {
        const edge = (i: number) => span(shell, i) * inset;
        const candidate: ISectionCut = {
          section,
          group: G.Upper,
          mode: Mode.REMOVE_SHELLS,
          plane: side.plane,
          bounds: {
            lo: [lo[0] + edge(0), lo[1] + edge(1), lo[2] + edge(2)],
            hi: [hi[0] - edge(0), hi[1] - edge(1), hi[2] - edge(2)],
          },
        };
        if (
          !selectsExactly(body, mesh, candidate, parts) ||
          check(candidate).length
        )
          continue;
        const combined = [...result, candidate];
        if (closedCascade(body, combined, side, configuration))
          result = combined;
        break;
      }
    }
  }
  const helmet = registerHelmetCrown(body, result, configuration, mesh, paired);
  return registerHeadRotary(body, helmet, mesh, paired);
}
