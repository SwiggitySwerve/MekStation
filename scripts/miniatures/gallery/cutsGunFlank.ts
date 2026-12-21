/**
 * Match a forward gun to a separate shoulder and side armor. Whole
 * pieces can cross a shoulder plane or extend beneath a high torso.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import { inBounds } from '@/components/gameplay/miniatureHierarchy/bodySegmentationClip';
import {
  SectionCutMode as Mode,
  type ISectionCut,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';

import type { IStripMesh } from './stripMesh';

import { armNeighbors, supportedShoulder } from './armLinks';
import { independentLegs } from './cutsGunHousing';
import { retainsStump } from './cutsNested';
import { openSeamOnly } from './cutsSeams';
import { selectsExactly } from './cutsShell';
import { envelope, touchingShells } from './repairArm';
import { span } from './stripShellGeometry';
import { StripSupports } from './stripSupports';
import { closedCascade, createSectionGeometryCheck } from './verifySections';

type Body = readonly IMiniatureSurface[];
type Cuts = readonly ISectionCut[];
type Shell = IStripMesh['shells'][number];

export function retryGunFlank(
  body: Body,
  cuts: Cuts,
  mesh: IStripMesh,
  torso: ISectionCut,
  arm: ISectionCut,
  forearm: ISectionCut,
): Cuts | undefined {
  if (cuts.filter((c) => c.section === torso.section).length !== 1) return;
  const sign = arm.plane.normal[0],
    wall = sign * torso.plane.point[0],
    shoulder = sign * arm.plane.point[0];
  const inner = (s: Shell) => (sign < 0 ? -s.hi[0] : s.lo[0]);
  const outer = (s: Shell) => (sign < 0 ? -s.lo[0] : s.hi[0]);
  const mode = Mode.REMOVE_SHELLS,
    group = G.Upper;
  const check = createSectionGeometryCheck(body);
  const broken = (c: ISectionCut) => check(c).length && !openSeamOnly(c, check);
  if (broken(torso) || broken(arm) || broken(forearm)) return;
  const eyes = mesh.shells.filter((s) =>
    s.triangles.some((t) => mesh.materialByTriangle[t] === M.Eye),
  );
  if (eyes.length !== 1 || inner(eyes[0]) >= 0 || outer(eyes[0]) <= wall)
    return;
  const [hull] = eyes;
  const contacts = new StripSupports(mesh);
  const neighbors = (parts: Shell[]) => armNeighbors(mesh, contacts, parts);
  const limit = torso.bounds;
  const removable = (parts: Shell[]) =>
    !parts.some(
      (s) =>
        s.triangles.some((t) => mesh.protectedFaces.has(t)) ||
        (limit && (!inBounds(...s.lo, limit) || !inBounds(...s.hi, limit))),
    ) &&
    independentLegs(body, mesh, parts) &&
    contacts.accept(parts.flatMap((s) => s.triangles));
  const side = mesh.shells.filter((s) => inner(s) > 0);
  const whole = (c: ISectionCut, parts: Shell[]): ISectionCut => ({
    section: c.section,
    group,
    mode,
    bounds: envelope(parts),
    plane: {
      normal: arm.plane.normal,
      point: [sign * Math.min(...parts.map(inner)), 0, 0],
    },
  });
  let bank: ISectionCut | undefined, casing: ISectionCut | undefined;
  let upper = arm,
    lower = forearm,
    flank = side;
  if (arm.mode === mode) {
    // A shoulder peg can sit below a separate roof gun. Keep the belt
    // and central casting, including its visor, when the peg departs.
    const limb = side.filter((s) => inner(s) > wall && outer(s) > shoulder);
    const gun = limb.filter((s) => s.hi[1] > forearm.plane.point[1]);
    if (
      gun.length !== 1 ||
      check(forearm).length ||
      !selectsExactly(body, mesh, arm, limb)
    )
      return;
    const joint = supportedShoulder(body, mesh, contacts, limb, gun);
    if (
      !joint ||
      joint.limb.length !== limb.length ||
      joint.sockets.length !== 1
    )
      return;
    const [socket] = joint.sockets;
    if (socket === hull) return;
    const head = cuts.find(
      (c) => c.section === S.HEAD && c.group === group,
    )?.bounds;
    const floor = Math.min(...mesh.shells.map((s) => s.lo[2]));
    const belts = mesh.shells.filter(
      (s) => s.lo[2] === floor && inner(s) < 0 && outer(s) > wall,
    );
    if (
      !head ||
      belts.length !== 1 ||
      belts[0] === hull ||
      inner(socket) <= wall ||
      outer(socket) >= shoulder ||
      !neighbors([socket]).includes(hull)
    )
      return;
    const edge = sign * (sign < 0 ? head.lo : head.hi)[0];
    flank = side.filter(
      (s) => inner(s) > edge && outer(s) > wall && s.hi[2] > belts[0].hi[2],
    );
    if (
      !flank.includes(socket) ||
      !flank.some(
        (s) => inner(s) < wall && outer(s) < shoulder && s.lo[2] > socket.lo[2],
      ) ||
      neighbors(flank).some((s) => s !== hull)
    )
      return;
    // The joint includes armor welded into the hull. Clip that wall
    // above the waist belt after the separate roof and shoulder leave.
    // The wrist box must follow the gun, not the seam below the belt.
    const box = forearm.bounds;
    if (!box || gun[0].lo[2] <= box.lo[2]) return;
    lower = {
      ...forearm,
      bounds: { lo: [box.lo[0], box.lo[1], gun[0].lo[2]], hi: box.hi },
    };
    const digest = (cut: ISectionCut) =>
      surfaceDigest(segmentBodySurfaces(body, [cut.section], [cut]).surfaces);
    if (digest(lower) !== digest(forearm)) return;
    const { lo, hi } = envelope(mesh.shells);
    const z = belts[0].hi[2] + (hi[2] - lo[2]) / 200;
    if (
      z >= socket.lo[2] ||
      (torso.bounds &&
        (!inBounds(...lo, torso.bounds) || !inBounds(...hi, torso.bounds)))
    )
      return;
    casing = {
      ...torso,
      bounds: { lo: [lo[0], lo[1], z], hi },
      clipBounds: true,
    };
    if (check(casing).length) return;
  } else {
    // The complete gun is below the cockpit casting. Require both
    // contact chains, including a unique upper pocket and a forward tip.
    if (!openSeamOnly(arm, check)) return;
    const limb = side.filter((s) => inner(s) > wall && s.lo[2] < hull.lo[2]);
    const gun = limb.filter((s) => s.hi[2] < hull.lo[2]);
    const links = limb.filter((s) => !gun.includes(s));
    if (
      gun.length < 2 ||
      !links.length ||
      !gun.some(
        (s) =>
          s.lo[1] < forearm.plane.point[1] &&
          s.hi[1] > hull.hi[1] &&
          outer(s) > shoulder &&
          span(s, 1) > Math.max(span(s, 0), span(s, 2)),
      ) ||
      touchingShells(mesh, gun, gun[0]).size !== gun.length ||
      touchingShells(mesh, links, links[0]).size !== links.length
    )
      return;
    const parents = neighbors(gun),
      sockets = neighbors(limb);
    if (
      !parents.length ||
      parents.some((s) => !links.includes(s)) ||
      sockets.length !== 1 ||
      !side.includes(sockets[0]) ||
      inner(sockets[0]) >= wall ||
      !neighbors(sockets).includes(hull) ||
      !contacts.accept(gun.flatMap((s) => s.triangles)) ||
      !contacts.accept(links.flatMap((s) => s.triangles))
    )
      return;
    // A raised launcher bank and a low arm can straddle the hip.
    // Keep the complete rear bridge at the waist. Two disjoint shell
    // selectors let the front socket and upper bank leave separately.
    const hips = side.filter((s) => s.lo[2] === hull.lo[2] && s.hi[1] < 0);
    if (hips.length) {
      const high = side.filter((s) => s.lo[2] > hull.lo[2]);
      const front = [...sockets, ...limb];
      if (
        !high.length ||
        high.length + front.length + hips.length !== side.length ||
        hips.some((s) => front.includes(s)) ||
        high.some((s) => front.includes(s)) ||
        !neighbors(hips).includes(hull) ||
        touchingShells(mesh, hips, hips[0]).size !== hips.length
      )
        return;
      bank = {
        section: torso.section,
        group,
        mode,
        plane: torso.plane,
        bounds: envelope(high),
      };
      if (
        !selectsExactly(body, mesh, bank, high) ||
        check(bank).length ||
        !removable(high)
      )
        return;
      flank = front;
    }
    upper = whole(arm, limb);
    lower = whole(forearm, gun);
    if (
      !selectsExactly(body, mesh, upper, limb) ||
      !selectsExactly(body, mesh, lower, gun)
    )
      return;
  }
  if (!removable(flank)) return;
  const root: ISectionCut = {
    group,
    mode,
    section: torso.section,
    plane: torso.plane,
    bounds: envelope(flank),
  };
  if (
    !selectsExactly(body, mesh, root, flank) ||
    [root, upper, lower].some((c) => check(c).length) ||
    !retainsStump(body, root, [upper, lower]) ||
    !retainsStump(body, upper, [lower])
  )
    return;
  const sideCuts = bank ? [bank, root] : casing ? [root, casing] : [root];
  const result = cuts.flatMap((c) =>
    c === torso ? sideCuts : [c === arm ? upper : c === forearm ? lower : c],
  );
  return closedCascade(body, result, root) && closedCascade(body, result, upper)
    ? result
    : undefined;
}
