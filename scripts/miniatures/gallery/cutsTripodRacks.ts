/**
 * A tripod's high launcher and low firing arm can hinge on the same
 * torso socket. Resolve the two branches together at that socket.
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
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { IRemoval } from './types';

import { armNeighbors } from './armLinks';
import { independentLegs } from './cutsGunHousing';
import { selectsExactly } from './cutsShell';
import { envelope } from './repairArm';
import { backs } from './stripCandidates';
import { acrossVisor } from './stripChin';
import { stripMesh, type galleryEyes, type IStripMesh } from './stripMesh';
import { StripSupports } from './stripSupports';
import { closedCascade, createSectionGeometryCheck } from './verifySections';

type Shell = IStripMesh['shells'][number];

/** A projecting tripod cockpit sits above a center gun, between two
 * stepped banks. Keep a clear strip between the chin and the glass and
 * leave each flank at least half the radius of its innermost emitter. */
export function tripodNose(
  head: ISectionCut,
  paired: readonly IRemoval[],
  eye: ReturnType<typeof galleryEyes>['eye'],
): ISectionCut | undefined {
  if (
    !head.bounds ||
    !head.clipBounds ||
    head.plane.normal[1] !== 1 ||
    paired.some((r) => r.location === L.HEAD)
  )
    return;
  const guns = paired.filter(
    (r) =>
      r.location === L.CENTER_TORSO &&
      r.axis &&
      !r.rear &&
      r.kind === 'shell' &&
      r.center[1] > head.plane.point[1],
  );
  if (guns.length !== 1) return;
  const {
    center: [x, , z],
    width,
    height,
  } = guns[0];
  const { lo, hi } = head.bounds;
  const rim = z + height / 2;
  if (
    z <= lo[2] ||
    rim >= eye.lo[2] ||
    !acrossVisor(eye, x - width / 2, x + width / 2)
  )
    return;
  const left = paired.filter(
    (r) => !r.rear && r.location === L.LEFT_TORSO && r.axis,
  );
  const right = paired.filter(
    (r) => !r.rear && r.location === L.RIGHT_TORSO && r.axis,
  );
  if (!left.length || left.length !== right.length) return;
  const a = Math.max(lo[0], ...left.map((r) => r.center[0] + r.width / 4));
  const b = Math.min(hi[0], ...right.map((r) => r.center[0] - r.width / 4));
  if (a >= eye.lo[0] || b <= eye.hi[0]) return;
  return {
    ...head,
    bounds: { lo: [a, lo[1], (rim + eye.lo[2]) / 2], hi: [b, hi[1], hi[2]] },
  };
}

export function jointRackCuts(
  body: readonly IMiniatureSurface[],
  cuts: readonly ISectionCut[],
  paired: readonly IRemoval[],
): readonly ISectionCut[] | undefined {
  const roots = paired.filter(
    (r) =>
      !r.rear &&
      r.kind === 'wells' &&
      r.openings &&
      r.face?.wells?.length === r.openings &&
      (r.location === L.LEFT_ARM || r.location === L.RIGHT_ARM),
  );
  if (roots.length !== 2 || roots[0].openings !== roots[1].openings) return;
  const mesh = stripMesh(body, G.Upper);
  const contacts = new StripSupports(mesh);
  const check = createSectionGeometryCheck(body);
  const replacements = new Map<ISectionCut, ISectionCut>();
  for (const [location, upper, side, sign] of [
    [L.LEFT_ARM, S.LEFT_UPPER_ARM, S.LEFT_TORSO, -1],
    [L.RIGHT_ARM, S.RIGHT_UPPER_ARM, S.RIGHT_TORSO, 1],
  ] as const) {
    const root = roots.find((r) => r.location === location);
    const arms = cuts.filter((c) => c.section === upper);
    const [arm] = arms;
    const torso = cuts.find((c) => c.section === side);
    if (
      !root ||
      arms.length !== 1 ||
      !torso ||
      arm.group !== G.Upper ||
      torso.group !== G.Upper ||
      arm.plane.normal[0] !== sign ||
      torso.plane.normal[0] !== sign
    )
      return;
    const inner = (s: Shell) => sign * (sign < 0 ? s.hi[0] : s.lo[0]);
    const outer = (s: Shell) => sign * (sign < 0 ? s.lo[0] : s.hi[0]);
    const rack = mesh.shells.find((s) => backs(mesh, s, root));
    if (!rack || rack.hi[1] >= 0 || inner(rack) <= 0) return;
    const rails = armNeighbors(mesh, contacts, [rack]);
    const [rail] = rails;
    if (
      rails.length !== 1 ||
      inner(rail) <= 0 ||
      rail.hi[1] >= 0 ||
      rail.lo[2] >= rack.lo[2] ||
      rail.hi[2] >= root.center[2]
    )
      return;
    const sockets = armNeighbors(mesh, contacts, rails).filter(
      (s) => inner(s) < inner(rail),
    );
    const [socket] = sockets;
    if (
      sockets.length !== 1 ||
      inner(socket) <= 0 ||
      outer(socket) <= inner(rail) ||
      socket.hi[2] >= rack.lo[2] ||
      !armNeighbors(mesh, contacts, sockets).some(
        (s) => s.lo[0] < 0 && s.hi[0] > 0,
      )
    )
      return;
    // The socket overlaps both branches. Pick the center of that overlap
    // and prove runtime ownership of every shell, including barrel inserts.
    const edge = (outer(socket) + inner(rail)) / 2;
    const lower = mesh.shells.filter(
      (s) => inner(s) > edge && s.hi[2] < rack.lo[2],
    );
    if (
      !lower.some((s) => contacts.neighbors(socket.id).includes(s.id)) ||
      !lower.some((s) => s.lo[2] < socket.lo[2] && s.hi[1] > 0)
    )
      return;
    const parts = [...lower, rail, rack];
    const anchors = armNeighbors(mesh, contacts, parts);
    if (
      anchors.length !== 1 ||
      anchors[0] !== socket ||
      parts.some((s) => s.triangles.some((t) => mesh.protectedFaces.has(t))) ||
      !independentLegs(body, mesh, parts) ||
      !contacts.accept(parts.flatMap((s) => s.triangles))
    )
      return;
    const trial: ISectionCut = {
      group: G.Upper,
      section: upper,
      mode: Mode.REMOVE_SHELLS,
      plane: { point: [sign * edge, 0, 0], normal: arm.plane.normal },
      bounds: envelope(parts),
    };
    const table = cuts.map((c) => (c === arm ? trial : c));
    if (
      !selectsExactly(body, mesh, trial, parts) ||
      check(trial).length ||
      !closedCascade(body, table, trial, C.TRIPOD) ||
      !closedCascade(body, table, torso, C.TRIPOD)
    )
      return;
    replacements.set(arm, trial);
  }
  return cuts.map((c) => replacements.get(c) ?? c);
}
