/**
 * The Shiro's closed hand is many separate finger links around one palm.
 * The sword may touch them, but it must never rely on the cuff or the torso.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { SectionCutMode as Mode } from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';

import type { galleryCutPlan } from './cuts';
import type { IStripMesh } from './stripMesh';

import { retryHeadSeam } from './cutsHead';
import { openSeamOnly, retryOpenCut } from './cutsSeams';
import { galleryBounds, galleryEyes } from './stripMesh';
import { span } from './stripShellGeometry';
import { ShellContacts } from './stripSupports';
import { createSectionGeometryCheck } from './verifySections';

type Shell = IStripMesh['shells'][number];
interface ISwordArm {
  readonly hand: readonly Shell[];
  readonly palm: Shell;
  readonly forearm: readonly Shell[];
  readonly arm: readonly Shell[];
  readonly shoulder: readonly Shell[];
}

/** Check the measured branch on the actual retained meshes. The socket
 * and upper arm are highest, the three cuff and elbow pieces sit behind
 * the palm. The short chain from each finger to the palm must survive
 * removal of every other part of the upper body. */
export function swordArm(
  mesh: IStripMesh,
  height: number,
): ISwordArm | undefined {
  const right = mesh.shells.filter((s) => s.lo[0] > height * 0.12);
  if (
    right.length !== 30 ||
    right.some((s) => s.triangles.some((t) => mesh.protectedFaces.has(t)))
  )
    return;
  const middle = (s: Shell, i: number) => s.lo[i] + s.hi[i];
  const [socket, bicep, ...lower] = right.sort(
    (a, b) => middle(b, 2) - middle(a, 2),
  );
  lower.sort((a, b) => middle(a, 1) - middle(b, 1));
  const forearm = lower.slice(0, 3),
    hand = lower.slice(3);
  const links = new ShellContacts(mesh);
  const touches = (a: Shell, b: Shell) => links.neighbors(a.id).includes(b.id);
  if (!touches(socket, bicep) || forearm.some((s) => !touches(s, bicep)))
    return;
  const wrists = forearm.filter((s) => hand.some((f) => touches(s, f)));
  if (wrists.length !== 1) return;
  const palm = hand.reduce((a, b) => (span(a, 0) > span(b, 0) ? a : b));
  if (!touches(palm, wrists[0])) return;
  const fingers = new Set([palm]);
  for (const s of fingers)
    for (const f of hand) if (touches(s, f)) fingers.add(f);
  if (fingers.size !== hand.length) return;
  return { hand, palm, forearm, arm: [bicep], shoulder: [socket] };
}

type Plan = ReturnType<typeof galleryCutPlan>;

/** Losing the blade narrows the measured right flank. Where that wall
 * crosses the helmet, try the intact opposite shoulder's clearance. Use
 * only a closed wall that lets the complete glass and crest leave together.
 * The caller checks the resulting torso and arm cascade as one operation. */
export function swordTorsoPlan(
  body: readonly IMiniatureSurface[],
  plan: Plan,
): Plan | undefined {
  const { refined } = plan;
  const head = refined.find((c) => c.section === S.HEAD);
  const check = createSectionGeometryCheck(body);
  if (!head || !openSeamOnly(head, check)) return plan;
  const left = refined.find((c) => c.section === S.LEFT_TORSO);
  const right = refined.find((c) => c.section === S.RIGHT_TORSO);
  if (
    !left ||
    !right ||
    left.plane.normal[0] !== -1 ||
    right.plane.normal[0] !== 1 ||
    left.mode !== Mode.CLIP_AND_CAP ||
    right.mode !== Mode.CLIP_AND_CAP ||
    left.group !== G.Upper ||
    right.group !== G.Upper ||
    right.bounds
  )
    return;
  const x = -left.plane.point[0];
  if (x <= right.plane.point[0]) return;
  const { height, upper } = galleryBounds(body),
    unit = height / 100;
  const { eye } = galleryEyes(body, G.Upper);
  if (!eye.has) return;
  const wall = retryOpenCut(
    { ...right, plane: { normal: [1, 0, 0], point: [x, 0, 0] } },
    unit,
    upper,
    refined,
    check,
  );
  if (check(wall).length) return;
  const next = refined.map((c) => (c === right ? wall : c));
  const helmet = retryHeadSeam(body, head, next, eye, unit, check);
  if (helmet.mode !== Mode.REMOVE_SHELLS || check(helmet).length) return;
  return {
    seed: plan.seed,
    refined: next.map((c) => (c === head ? helmet : c)),
  };
}
