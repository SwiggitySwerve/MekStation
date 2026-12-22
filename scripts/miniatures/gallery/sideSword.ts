/**
 * RK-4T's long blade is intact. The waist split left the tips of
 * the right fingers on the lower group, where they rotate with the legs.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';

import type { IHeldTool } from './heldTool';
import type { IStripMesh } from './stripMesh';
import type { swordArm } from './swordArm';

import { moveShells } from './moveShells';
import { movedShells, touchingShells } from './repairArm';
import { galleryBounds, stripMesh, StripEdits } from './stripMesh';
import { span } from './stripShellGeometry';
import { ShellContacts } from './stripSupports';

type Shell = IStripMesh['shells'][number];

const side = 0.135,
  wrist = 0.2;

/** Both Rokurokubi hands cross the waist. Two lower patches can meet
 * the same finger. Match every directed edge, then let the respective
 * arm selector prove all the welded parts are fingers. */
export function joinRightFingers(
  body: IHeldTool['body'],
  inner: number,
): ReturnType<typeof moveShells> {
  const { height, lower } = galleryBounds(body);
  const tips = stripMesh(body, G.Lower).shells.filter(
    (s) =>
      s.hi[2] === lower.hi[2] && s.lo[0] > inner && s.lo[1] > wrist * height,
  );
  return moveShells(
    body,
    G.Lower,
    tips.map((s) => s.id),
    'waist-rim',
  );
}

export function takeSideSword(raw: IHeldTool['body']):
  | (Pick<IHeldTool, 'shell' | 'body'> & {
      readonly originalTool: IHeldTool['body'];
    })
  | undefined {
  const { height } = galleryBounds(raw);
  const mesh = stripMesh(raw, G.Upper);
  const blades = mesh.shells.filter(
    (s) => s.lo[0] > 0 && span(s, 0) > height / 2 && span(s, 2) < height * 0.35,
  );
  if (blades.length !== 1) return;
  const [blade] = blades;
  const edits = new StripEdits(mesh);
  if (!edits.remove(blade.triangles)) return;
  const joined = joinRightFingers(edits.apply(raw), side * height);
  if (!joined) return;
  const upper = stripMesh(joined.surfaces, G.Upper);
  const parts = sideSwordArm(upper, height);
  const fingers = movedShells(upper, joined.triangles);
  if (
    !parts ||
    fingers.length !== 4 ||
    !fingers.every((s) => parts.hand.includes(s))
  )
    return;
  return {
    shell: blade.id,
    body: joined.surfaces,
    originalTool: edits.removed(raw),
  };
}

/** The elbow is below the shoulder, with the closed fist projecting
 * beyond the cuff. Require each group to stay connected on its own, and
 * every successive joint to touch its neighbor without the blade. */
export function sideSwordArm(
  mesh: IStripMesh,
  height: number,
): ReturnType<typeof swordArm> {
  const mid = (s: Shell, i: number) => (s.lo[i] + s.hi[i]) / 2;
  const right = mesh.shells.filter((s) => mid(s, 0) > side * height);
  if (
    right.length !== 38 ||
    right.some((s) => s.triangles.some((t) => mesh.protectedFaces.has(t)))
  )
    return;
  const hand = right.filter((s) => mid(s, 1) > wrist * height);
  const forearm = right.filter(
    (s) => !hand.includes(s) && mid(s, 2) < 0.51 * height,
  );
  const arm = right.filter(
    (s) => mid(s, 2) >= 0.51 * height && mid(s, 2) < 0.61 * height,
  );
  const shoulder = right.filter((s) => mid(s, 2) >= 0.61 * height);
  if (
    hand.length !== 25 ||
    forearm.length !== 4 ||
    arm.length !== 7 ||
    shoulder.length !== 2
  )
    return;
  const groups = [hand, forearm, arm, shoulder];
  const links = new ShellContacts(mesh);
  const touches = (a: Shell, b: Shell) => links.neighbors(a.id).includes(b.id);
  for (const [i, group] of groups.entries()) {
    if (
      touchingShells(mesh, group, group[0]).size !== group.length ||
      (i && !group.some((s) => groups[i - 1].some((n) => touches(s, n))))
    )
      return;
  }
  const palm = hand.reduce((a, b) => (span(a, 0) > span(b, 0) ? a : b));
  return { hand, palm, forearm, arm, shoulder };
}
