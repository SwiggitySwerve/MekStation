/**
 * A closed fist can reach inside the shoulder line while the barrel
 * remains on a separate outer sleeve. Trace both back to the same link.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import {
  SectionCutMode as Mode,
  type ISectionCut,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import type { IRemoval } from './types';

import { armNeighbors } from './armLinks';
import { beltRacks } from './beltSeats';
import { independentLegs } from './cutsGunHousing';
import { retainsStump } from './cutsNested';
import { selectsExactly } from './cutsShell';
import { envelope, supportedHand, touchingShells } from './repairArm';
import { frontFace } from './stripCandidates';
import { stripMesh, type IStripMesh } from './stripMesh';
import { StripSupports } from './stripSupports';
import { closedCascade, createSectionGeometryCheck } from './verifySections';

type Body = readonly IMiniatureSurface[];
type Cuts = readonly ISectionCut[];
type Shell = IStripMesh['shells'][number];

/** Use the same palm and finger selection for fitting and section loss. */
export function beltFist(
  mesh: IStripMesh,
  rack: IRemoval,
  gun: IRemoval,
  mid: number,
): {
  inner: (s: Shell) => number;
  outer: (s: Shell) => number;
  outboard: Shell[];
  fist: Shell[];
} {
  const sign = Math.sign(rack.center[0]);
  const inner = (s: Shell) => sign * (sign < 0 ? s.hi : s.lo)[0];
  const outer = (s: Shell) => sign * (sign < 0 ? s.lo : s.hi)[0];
  const outboard = mesh.shells.filter((s) => inner(s) > sign * rack.center[0]);
  const fist = outboard.filter(
    (s) =>
      s.lo[1] > mid && outer(s) < sign * gun.center[0] - gun.axis!.width / 2,
  );
  return { inner, outer, outboard, fist };
}

function linkedParts(
  body: Body,
  mesh: IStripMesh,
  rack: IRemoval,
  gun: IRemoval,
  edge: number,
  arm: ISectionCut,
  forearm: ISectionCut,
  hand: ISectionCut,
) {
  const sign = arm.plane.normal[0];
  const width = gun.axis!.width;
  const elbow = forearm.plane.point[1];
  const mid = (elbow + hand.plane.point[1]) / 2;
  const contacts = new StripSupports(mesh);
  const neighbors = (parts: Shell[]) => armNeighbors(mesh, contacts, parts);
  // The palm and every finger are inboard of the muzzle. Their only
  // external contact must be the forearm holding the long outer sleeve.
  const { inner, outer, outboard, fist } = beltFist(mesh, rack, gun, mid);
  if (
    fist.length < 2 ||
    !fist.some((s) => outer(s) < sign * arm.plane.point[0])
  )
    return;
  const links = neighbors(fist);
  const [link] = links;
  const sleeves = outboard.filter(
    (s) =>
      s.hi[1] > gun.center[1] &&
      s.lo[1] < elbow &&
      outer(s) > sign * gun.center[0],
  );
  const [sleeve] = sleeves;
  if (
    links.length !== 1 ||
    sleeves.length !== 1 ||
    !contacts.neighbors(link.id).includes(sleeve.id)
  )
    return;
  const inserts = neighbors(sleeves).filter(
    (s) => s.lo[1] > mid && inner(s) > sign * arm.plane.point[0],
  );
  const hit = frontFace(mesh, undefined, gun.center[0], gun.center[2], 1);
  if (
    !inserts.some((s) => s.id === hit.shell) ||
    Math.abs(hit.depth - gun.center[1]) > width / 100
  )
    return;
  const joints = neighbors(links).filter(
    (s) =>
      s !== sleeve &&
      !fist.includes(s) &&
      s.lo[1] > elbow - 2 * width &&
      s.hi[1] < mid &&
      inner(s) > edge &&
      s.hi[2] < gun.center[2] + width,
  );
  if (joints.length !== 1) return;
  const lower = [link, sleeve, ...inserts, ...joints];
  if (!supportedHand(mesh, fist, lower, body, 0)) return;
  const reach = [...fist, ...lower];
  const upper = mesh.shells.filter(
    (s) => !reach.includes(s) && inner(s) > edge + width / 2,
  );
  const limb = [...reach, ...upper];
  // Some shoulder studs are buried completely. Never take a loose
  // detail simply because its bounding box overlaps the shoulder.
  const linked = touchingShells(mesh, limb, sleeve);
  const sockets = neighbors(limb);
  if (
    !upper.length ||
    sockets.length !== 2 ||
    !sockets.some((s) => inner(s) < 0 && outer(s) > 0) ||
    limb.some(
      (s) =>
        s.triangles.some((t) => mesh.protectedFaces.has(t)) ||
        (!linked.has(s) &&
          (contacts.neighbors(s.id).length ||
            !upper.some(
              (u) => linked.has(u) && contacts.embedded(s.id, u.id),
            ))),
    ) ||
    !independentLegs(body, mesh, limb) ||
    !contacts.accept(limb.flatMap((s) => s.triangles))
  )
    return;
  return { limb, reach, fist, joint: joints[0] };
}

export function beltArmCuts(
  body: Body,
  cuts: Cuts,
  paired: readonly IRemoval[],
): Cuts | undefined {
  if (paired.length !== 11) return;
  const racks = beltRacks(
    paired.filter(
      (r) => r.location === L.LEFT_TORSO || r.location === L.RIGHT_TORSO,
    ),
  );
  if (!racks) return;
  const mesh = stripMesh(body, G.Upper),
    check = createSectionGeometryCheck(body);
  const result = cuts.slice();
  for (const [sign, side, location, a, f, h] of [
    [
      -1,
      S.LEFT_TORSO,
      L.LEFT_ARM,
      S.LEFT_UPPER_ARM,
      S.LEFT_FOREARM,
      S.LEFT_HAND,
    ],
    [
      1,
      S.RIGHT_TORSO,
      L.RIGHT_ARM,
      S.RIGHT_UPPER_ARM,
      S.RIGHT_FOREARM,
      S.RIGHT_HAND,
    ],
  ] as const) {
    const sides = cuts.filter((k) => k.section === side);
    const shoulder = sides.find((k) => k.mode === Mode.REMOVE_SHELLS);
    const rack = racks[sign < 0 ? 0 : 1];
    const arms = paired.filter((r) => r.location === location);
    const [gun] = arms;
    if (
      sides.length !== 2 ||
      !shoulder ||
      shoulder.bounds ||
      shoulder.group !== G.Upper ||
      shoulder.plane.normal[0] !== sign ||
      arms.length !== 1 ||
      gun.kind !== 'shell' ||
      gun.rear ||
      !gun.axis ||
      gun.openings
    )
      return;
    const edge = sign * shoulder.plane.point[0];
    const single = (id: S) => {
      const row = cuts.filter((k) => k.section === id && k.group === G.Upper);
      if (row.length === 1) return row[0];
    };
    const arm = single(a),
      forearm = single(f),
      hand = single(h);
    if (
      !arm ||
      !forearm ||
      !hand ||
      arm.plane.normal[0] !== sign ||
      edge <= sign * rack.center[0] ||
      edge >= sign * arm.plane.point[0] ||
      [forearm, hand].some(
        (k) => !k.clipBounds || !k.bounds || k.plane.normal[1] !== 1,
      ) ||
      hand.plane.point[1] <= forearm.plane.point[1]
    )
      return;
    const parts = linkedParts(body, mesh, rack, gun, edge, arm, forearm, hand);
    if (!parts) return;
    const { limb, reach, fist, joint } = parts;
    const select = (
      section: S,
      pieces: Shell[],
      plane: ISectionCut['plane'],
    ): ISectionCut => ({
      section,
      group: G.Upper,
      mode: Mode.REMOVE_SHELLS,
      bounds: envelope(pieces),
      plane,
    });
    // A small forward slope takes the inward fingers while leaving the
    // chest coupling. The rear quarter of the elbow separates the two
    // overlapping arm links. Replay each selector on the actual mesh.
    const parent = select(a, limb, {
      point: [sign * (edge + gun.axis.width), 0, 0],
      normal: [sign, 1 / 8, 0],
    });
    const distal = select(f, reach, {
      point: [0, (3 * joint.lo[1] + joint.hi[1]) / 4, 0],
      normal: [0, 1, 0],
    });
    const palm = select(h, fist, {
      point: [0, envelope(fist).lo[1], 0],
      normal: [0, 1, 0],
    });
    for (const [old, next, pieces] of [
      [arm, parent, limb],
      [forearm, distal, reach],
      [hand, palm, fist],
    ] as const) {
      if (!selectsExactly(body, mesh, next, pieces) || check(next).length)
        return;
      result[result.indexOf(old)] = next;
    }
    if (
      !retainsStump(body, parent, [distal, palm]) ||
      !retainsStump(body, distal, [palm]) ||
      ![shoulder, parent, distal].every((c) => closedCascade(body, result, c))
    )
      return;
  }
  return result;
}
