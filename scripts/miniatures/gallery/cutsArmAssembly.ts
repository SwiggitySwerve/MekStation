/**
 * A shoulder or elbow plane can pass through an open-backed launcher.
 * When the print provides a separate joint, take the complete assembly.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { MechConfiguration } from '@/types/unit/BattleMechInterfaces';

import {
  SectionCutMode as Mode,
  type ISectionCut,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';

import { armNeighbors } from './armLinks';
import { independentLegs } from './cutsGunHousing';
import { retainsStump } from './cutsNested';
import { openSeamOnly } from './cutsSeams';
import { selectsExactly } from './cutsShell';
import { envelope, touchingShells } from './repairArm';
import { stripMesh, type IStripMesh } from './stripMesh';
import { StripSupports } from './stripSupports';
import { closedCascade, createSectionGeometryCheck } from './verifySections';

type Shell = IStripMesh['shells'][number];
type Cuts = readonly ISectionCut[];

export function retryArmAssembly(
  body: readonly IMiniatureSurface[],
  cuts: Cuts,
  configuration: MechConfiguration,
  torso: ISectionCut,
  arm: ISectionCut,
  distal: Cuts,
): Cuts | undefined {
  const sign = arm.plane.normal[0];
  const wall = sign * torso.plane.point[0],
    shoulder = sign * arm.plane.point[0];
  if (
    [torso, arm, ...distal].some((c) => c.group !== G.Upper) ||
    arm.bounds ||
    Math.abs(sign) !== 1 ||
    torso.plane.normal[0] !== sign ||
    wall <= 0 ||
    shoulder <= wall ||
    cuts.some((c) => c !== arm && c.section === arm.section)
  )
    return;
  const check = createSectionGeometryCheck(body);
  const failed = openSeamOnly(arm, check);
  const [elbow, wrist] = distal;
  const reaching =
    arm.mode === Mode.CLIP_AND_CAP &&
    !check(arm).length &&
    distal.length === 2 &&
    (elbow.section === S.LEFT_FOREARM || elbow.section === S.RIGHT_FOREARM) &&
    (wrist.section === S.LEFT_HAND || wrist.section === S.RIGHT_HAND) &&
    elbow.plane.point[1] < wrist.plane.point[1] &&
    distal.every((c) => c.clipBounds && c.plane.normal[1] === 1);
  if (failed || reaching) {
    if (distal.some((c) => check(c).length)) return;
  } else if (
    arm.mode !== Mode.REMOVE_SHELLS ||
    distal.length !== 1 ||
    (elbow.section !== S.LEFT_FOREARM && elbow.section !== S.RIGHT_FOREARM) ||
    elbow.plane.normal[1] !== 1 ||
    !openSeamOnly(elbow, check)
  )
    return;
  if (check(torso).length) return;

  // Restrict the candidate to the outer half of the shoulder gap. All
  // contact with the retained torso must pass through one upper arm link.
  const mesh = stripMesh(body, G.Upper);
  const inner = (s: Shell) => (sign < 0 ? -s.hi[0] : s.lo[0]);
  const outer = (s: Shell) => (sign < 0 ? -s.lo[0] : s.hi[0]);
  const parts = mesh.shells.filter((s) => inner(s) > (wall + shoulder) / 2);
  if (
    parts.length < 2 ||
    parts.some((s) => s.triangles.some((t) => mesh.protectedFaces.has(t)))
  )
    return;
  // A separate roof carrier can leave with the torso. It must be above
  // the complete arm, with a valid independent whole-shell selector.
  const top = Math.max(...parts.map((s) => s.hi[2]));
  if (
    cuts.some(
      (c) =>
        c !== torso &&
        c.section === torso.section &&
        (c.group !== G.Upper ||
          c.mode !== Mode.REMOVE_SHELLS ||
          !c.bounds ||
          c.bounds.lo[2] <= top ||
          check(c).length),
    )
  )
    return;
  const contacts = new StripSupports(mesh);
  const sockets = armNeighbors(mesh, contacts, parts);
  const roots = armNeighbors(mesh, contacts, sockets).filter((s) =>
    parts.includes(s),
  );
  const [root] = roots;
  if (
    roots.length !== 1 ||
    inner(root) >= shoulder ||
    outer(root) <= shoulder ||
    !independentLegs(body, mesh, parts) ||
    !contacts.accept(parts.flatMap((s) => s.triangles))
  )
    return;
  let target = arm,
    pieces = parts;
  let edge = Math.min(...parts.map(inner));
  if (failed || reaching) {
    // A closed shoulder plane can bisect both the socket and an entire
    // reaching forearm. Prove the same link crosses the shoulder and
    // reaches both distal joints before moving an otherwise sound cut.
    if (
      reaching &&
      (root.hi[1] >= elbow.plane.point[1] ||
        !parts.some(
          (s) =>
            contacts.neighbors(root.id).includes(s.id) &&
            inner(s) < shoulder &&
            outer(s) > shoulder &&
            s.lo[1] < elbow.plane.point[1] &&
            s.hi[1] > wrist.plane.point[1],
        ))
    )
      return;
    if (touchingShells(mesh, parts, root).size !== parts.length) return;
  } else {
    // A loose insert can be inside the gun housing. Prove enclosure
    // against the triangles before letting the insert leave with the gun.
    if (!selectsExactly(body, mesh, arm, parts)) return;
    const housings = parts.filter(
      (s) => s !== root && contacts.neighbors(s.id).includes(root.id),
    );
    const [gun] = housings;
    if (
      housings.length !== 1 ||
      root.hi[1] >= elbow.plane.point[1] ||
      gun.lo[1] >= elbow.plane.point[1] ||
      gun.hi[1] <= elbow.plane.point[1]
    )
      return;
    pieces = parts.filter((s) => s !== root);
    if (
      pieces.some(
        (s) =>
          s !== gun &&
          (contacts.neighbors(s.id).length || !contacts.embedded(s.id, gun.id)),
      )
    )
      return;
    target = elbow;
    edge = (shoulder + outer(root)) / 2;
  }
  const trial: ISectionCut = {
    section: target.section,
    group: G.Upper,
    mode: Mode.REMOVE_SHELLS,
    plane: { point: [sign * edge, 0, 0], normal: arm.plane.normal },
    bounds: envelope(pieces),
  };
  const result = cuts.map((c) => (c === target ? trial : c));
  const upper = target === arm ? trial : arm;
  return selectsExactly(body, mesh, trial, pieces) &&
    !check(trial).length &&
    retainsStump(body, upper, target === arm ? distal : [trial]) &&
    closedCascade(body, result, upper, configuration) &&
    closedCascade(body, result, torso, configuration)
    ? result
    : undefined;
}
