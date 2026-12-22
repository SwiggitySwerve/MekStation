/**
 * Trace a separate, low gun housing and its inserts when the shoulder
 * planes cut open a multi-piece firing arm.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import { inBounds } from '@/components/gameplay/miniatureHierarchy/bodySegmentationClip';
import {
  SectionCutMode as Mode,
  type ISectionCut,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';

import { crosses } from '../mounts/checks';
import { openSeamOnly } from './cutsSeams';
import { selectsExactly } from './cutsShell';
import { envelope, touchingShells } from './repairArm';
import { stripMesh, type IStripMesh } from './stripMesh';
import { fragmentTree, span } from './stripShellGeometry';
import { StripSupports } from './stripSupports';
import { attached } from './verifyFragments';
import { closedCascade, createSectionGeometryCheck } from './verifySections';

type Body = readonly IMiniatureSurface[];
type Shell = IStripMesh['shells'][number];

/** A raised knee can touch the shoulder on a crouching print. Only
 * tolerate contact with lower shells connected to a planted foot. */
export function independentLegs(
  body: Body,
  mesh: IStripMesh,
  parts: readonly Shell[],
): boolean {
  const limb = fragmentTree(mesh, parts);
  if (!attached(limb, G.Lower, body)) return true;
  const lower = stripMesh(body, G.Lower);
  const foot = lower.shells.reduce((a, b) => (a.lo[2] < b.lo[2] ? a : b));
  const planted = touchingShells(lower, lower.shells, foot);
  return lower.shells.every(
    (s) => planted.has(s) || !crosses(limb, fragmentTree(lower, [s])),
  );
}

/** A closed cut can still leave a disconnected sliver of back armor.
 * Follow the actual triangle contacts on the severed side to the visor. */
export function joinedFlank(
  body: Body,
  cuts: readonly ISectionCut[],
  sign: number,
): boolean {
  const after = segmentBodySurfaces(
    body,
    cuts.map((c) => c.section),
    cuts,
  );
  const mesh = stripMesh(after.surfaces, G.Upper);
  const eye = mesh.shells.find((s) =>
    s.triangles.some((t) => mesh.materialByTriangle[t] === M.Eye),
  );
  if (!eye) return false;
  const joined = touchingShells(mesh, mesh.shells, eye);
  return mesh.shells.every(
    (s) => joined.has(s) || (sign < 0 ? s.hi[0] >= 0 : s.lo[0] <= 0),
  );
}

export function retryGunHousing(
  body: Body,
  cuts: readonly ISectionCut[],
  mesh: IStripMesh,
  torso: ISectionCut,
  arm: ISectionCut,
  forearm: ISectionCut,
): readonly ISectionCut[] | undefined {
  if (cuts.filter((c) => c.section === torso.section).length !== 1) return;
  const group = G.Upper;
  const sign = arm.plane.normal[0];
  const shoulder = sign * arm.plane.point[0];
  const wall = sign * torso.plane.point[0];
  const elbow = forearm.plane.point[1];
  const inner = (s: Shell) => (sign < 0 ? -s.hi[0] : s.lo[0]);
  const beyond = (s: Shell) =>
    inner(s) > wall && (sign < 0 ? -s.lo[0] : s.hi[0]) > shoulder;
  const side = mesh.shells.filter(beyond);
  const limit = torso.bounds;
  if (
    side.length < 3 ||
    (limit &&
      mesh.shells.some(
        (s) => !inBounds(...s.lo, limit) || !inBounds(...s.hi, limit),
      ))
  )
    return;
  const [housing] = side.sort((a, b) => b.hi[1] - a.hi[1]);
  if (
    housing.hi[1] <= elbow ||
    span(housing, 1) <= Math.max(span(housing, 0), span(housing, 2))
  )
    return;
  const gun = side.filter(
    (s) => inBounds(...s.lo, housing) && inBounds(...s.hi, housing),
  );
  if (gun.length < 2) return;
  const check = createSectionGeometryCheck(body);
  if (
    [arm, forearm, torso].some(
      (c) => check(c).length && !openSeamOnly(c, check),
    ) ||
    (!check(arm).length &&
      !check(forearm).length &&
      closedCascade(body, cuts, torso))
  )
    return;

  // The elbow must intersect the top of the casing, with a separate
  // inboard shoulder above it that remains when the whole arm is lost.
  const supports = new StripSupports(mesh);
  const neighbors = (s: Shell) =>
    supports.neighbors(s.id).map((id) => mesh.shells[id]);
  const links = neighbors(housing).filter(
    (s) => beyond(s) && s.lo[2] < housing.hi[2] && s.hi[2] > housing.hi[2],
  );
  if (!links.length) return;
  const parts = [...links, ...gun];
  const edge = (shoulder + Math.min(...links.map(inner))) / 2;
  const socket = new Set(
    links
      .flatMap(neighbors)
      .filter(
        (s) => inner(s) > 0 && inner(s) < edge && s.lo[2] > housing.hi[2],
      ),
  );
  if (
    socket.size !== 1 ||
    !neighbors([...socket][0]).some((s) => inner(s) < 0) ||
    parts.some((s) => s.triangles.some((t) => mesh.protectedFaces.has(t))) ||
    !independentLegs(body, mesh, parts) ||
    !supports.accept(gun.flatMap((s) => s.triangles)) ||
    !supports.accept(links.flatMap((s) => s.triangles))
  )
    return;

  // Select complete shells by center. Separate the rear of the gun
  // from the elbow pin and the adjacent torso weapon, even when their
  // boxes overlap. The runtime must select exactly the intended shells.
  const x = sign * edge;
  const mode = Mode.REMOVE_SHELLS;
  const upper: ISectionCut = {
    group,
    section: arm.section,
    mode,
    plane: { point: [x, 0, 0], normal: arm.plane.normal },
    bounds: envelope(parts),
  };
  const y = Math.max(elbow, ...links.map((s) => s.hi[1]));
  const lo: [number, number, number] = [...housing.lo],
    hi: [number, number, number] = [...housing.hi];
  if (sign < 0) hi[0] = Math.min(x, hi[0]);
  else lo[0] = Math.max(x, lo[0]);
  const lower: ISectionCut = {
    group,
    section: forearm.section,
    mode,
    plane: { point: [x, y, 0], normal: forearm.plane.normal },
    bounds: { lo, hi },
  };
  if (
    !selectsExactly(body, mesh, upper, parts) ||
    !selectsExactly(body, mesh, lower, gun) ||
    check(upper).length ||
    check(lower).length
  )
    return;

  // Keep the existing torso cut when possible. If a rear panel breaks
  // free, try a single outward shift of 1/64 of the shoulder clearance.
  for (const shift of [0, (shoulder - wall) / 64]) {
    if (parts.some((s) => inner(s) <= wall + shift)) return;
    const flank: ISectionCut = shift
      ? {
          ...torso,
          plane: { ...torso.plane, point: [sign * (wall + shift), 0, 0] },
          bounds: envelope(mesh.shells),
          clipBounds: true,
        }
      : torso;
    const chain = [flank, upper, lower];
    if (
      !check(flank).length &&
      closedCascade(body, chain, flank) &&
      joinedFlank(body, chain, sign)
    )
      return cuts.map((c) =>
        c === arm ? upper : c === forearm ? lower : c === torso ? flank : c,
      );
  }
}
