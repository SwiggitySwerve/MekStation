/**
 * The Firestarter OE carries its complete sword outboard in the left hand.
 * The OU's raised right sword crosses the visor paint and contains Helmet
 * faces forbidden by MKPL. Keep those faces protected on the original.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { ISectionCut } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import { groupBounds } from '@/components/gameplay/miniatureAssets/surfaces';
import { SectionCutMode } from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';

import type { IHeldTool } from './heldTool';
import type { IStripMesh } from './stripMesh';
import type { swordArm } from './swordArm';

import { selectsExactly } from './cutsShell';
import { envelope, supportedHand } from './repairArm';
import { galleryBounds, stripMesh, StripEdits } from './stripMesh';
import { span } from './stripShellGeometry';
import { ShellContacts } from './stripSupports';
import { createSectionGeometryCheck } from './verifySections';

type Body = IHeldTool['body'];
type Shell = IStripMesh['shells'][number];
type RaisedArm = NonNullable<ReturnType<typeof swordArm>> & {
  readonly wrist: number;
  readonly elbow: number;
  readonly inner: number;
  readonly outer: number;
};

export function takeRaisedSword(
  raw: Body,
):
  | (Pick<IHeldTool, 'shell' | 'body'> & { readonly originalTool: Body })
  | undefined {
  const mesh = stripMesh(raw, G.Upper),
    { height, upper } = galleryBounds(raw);
  const blades = mesh.shells.filter(
    (s) =>
      s.hi[2] === upper.hi[2] &&
      span(s, 2) > 0.4 * height &&
      span(s, 0) > 0.3 * height &&
      s.lo[1] > 0 &&
      s.hi[0] < 0,
  );
  if (blades.length !== 1) return;
  const [blade] = blades;
  const edits = new StripEdits(mesh);
  if (!edits.remove(blade.triangles)) return;
  return {
    shell: blade.id,
    body: edits.apply(raw),
    originalTool: edits.removed(raw),
  };
}

/** The native OE is scaled to the sword tip. On the OR, measure the
 * same arm bands relative to the top of the retained hull instead. */
export function raisedArmGroups(
  mesh: IStripMesh,
  body: Body,
  original?: Body,
): Omit<RaisedArm, 'palm'> | undefined {
  const { floor, height: hull } = galleryBounds(body);
  const height = original ? groupBounds(original, G.Upper).hi[2] - floor : hull;
  const mid = (s: Shell, i: number) => (s.lo[i] + s.hi[i]) / 2;
  const flank = mesh.shells.filter((s) => s.hi[0] < 0);
  const wrist = height * (original ? 0.29 : 0.34),
    elbow = height * (original ? 0.14 : 0.15),
    inner = height * (original ? 0.15 : 0.18),
    outer = height * (original ? 0.21 : 0.24),
    rear = height * (original ? 0.1 : 0.15);
  const hand = flank.filter((s) => mid(s, 1) > wrist);
  const forearm = flank.filter((s) => mid(s, 1) > elbow && mid(s, 1) <= wrist);
  const upper = flank.filter(
    (s) => mid(s, 1) <= elbow && mid(s, 1) > -rear && -mid(s, 0) > inner,
  );
  const arm = upper.filter((s) => -mid(s, 0) > outer);
  const shoulder = upper.filter((s) => !arm.includes(s));
  if (
    arm.length !== 4 ||
    shoulder.length !== 2 ||
    [...hand, ...forearm, ...upper].some((s) =>
      s.triangles.some((t) => mesh.protectedFaces.has(t)),
    )
  )
    return;
  return { hand, forearm, arm, shoulder, wrist, elbow, inner, outer };
}

/** A twelve-part fist closes on the hilt. Its only connection to the
 * remaining arm is the palm at the cuff. The three inset pins on the
 * upper arm can be separate on the simplified mesh. */
export function raisedSwordArm(
  mesh: IStripMesh,
  body: Body,
  original?: Body,
): RaisedArm | undefined {
  const parts = raisedArmGroups(mesh, body, original);
  if (!parts) return;
  const { hand, forearm, arm, shoulder } = parts;
  if (
    hand.length !== 12 ||
    forearm.length !== 2 ||
    !supportedHand(mesh, hand, forearm, body, 0)
  )
    return;
  const links = new ShellContacts(mesh);
  const touches = (a: Shell, b: Shell) => links.neighbors(a.id).includes(b.id);
  const joint = (group: readonly Shell[], next: readonly Shell[]) =>
    group.filter((s) => next.some((t) => touches(s, t)));
  const palms = joint(hand, forearm),
    cuffs = joint(forearm, arm),
    biceps = joint(arm, shoulder);
  if (
    palms.length !== 1 ||
    cuffs.length !== 1 ||
    biceps.length !== 1 ||
    !touches(palms[0], cuffs[0]) ||
    !touches(cuffs[0], biceps[0]) ||
    !touches(shoulder[0], shoulder[1])
  )
    return;
  return { ...parts, palm: palms[0] };
}

export function raisedSwordCuts(
  body: Body,
  mesh: IStripMesh,
  parts: RaisedArm,
  plan: readonly ISectionCut[],
): ISectionCut[] | undefined {
  const { hand, forearm, arm, shoulder, wrist, elbow, inner, outer } = parts;
  const groups = [hand, forearm, arm, shoulder];
  const ids = [S.LEFT_HAND, S.LEFT_FOREARM, S.LEFT_UPPER_ARM, S.LEFT_SHOULDER];
  const cuts = groups.map((group, i): ISectionCut => {
    const { lo, hi } = envelope(group);
    const wall = [0, 0, -outer, -inner][i];
    return {
      section: ids[i],
      group: G.Upper,
      mode: SectionCutMode.REMOVE_SHELLS,
      plane: { point: [wall, 0, 0], normal: [-1, 0, 0] },
      bounds:
        i === 1
          ? { lo: [lo[0], elbow, lo[2]], hi: [hi[0], wrist, hi[2]] }
          : { lo, hi },
    };
  });
  // The rear plate runs inward past the torso wall. Clipping it at
  // that wall leaves a sealed sliver with no support. It still touches
  // the center casting when only the shoulder leaves.
  const walls = plan.filter((c) => c.section === S.LEFT_TORSO);
  const [wall] = walls;
  if (
    walls.length !== 1 ||
    wall.group !== G.Upper ||
    wall.mode !== SectionCutMode.CLIP_AND_CAP ||
    wall.plane.normal[0] !== -1
  )
    return;
  const plates = mesh.shells.filter(
    (s) =>
      s.hi[1] < 0 &&
      s.hi[0] < 0 &&
      s.lo[0] < -outer &&
      s.hi[0] > wall.plane.point[0],
  );
  if (
    plates.length !== 1 ||
    plates[0].triangles.some((t) => mesh.protectedFaces.has(t))
  )
    return;
  const [plate] = plates;
  const contacts = new ShellContacts(mesh)
    .neighbors(plate.id)
    .map((i) => mesh.shells[i]);
  const anchors = contacts.filter((s) => !shoulder.includes(s));
  if (anchors.length !== 1 || anchors[0].lo[0] >= 0 || anchors[0].hi[0] <= 0)
    return;
  cuts.push({
    section: S.LEFT_TORSO,
    group: G.Upper,
    mode: SectionCutMode.REMOVE_SHELLS,
    plane: wall.plane,
    bounds: envelope(plates),
  });
  groups.push(plates);
  const check = createSectionGeometryCheck(body);
  if (
    !cuts.some(
      (cut, i) =>
        !selectsExactly(body, mesh, cut, groups[i]) || check(cut).length,
    )
  )
    return [...cuts, wall];
}
