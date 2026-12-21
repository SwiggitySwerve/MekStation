/**
 * The CN11-OD has two complete, separately articulated fists. Follow each
 * shell back to its cuff before claiming a grip, even on the reduced mesh.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { ISectionCut } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import { SectionCutMode } from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';

import type { IHeldToolInput } from './heldTool';
import type { IStripMesh } from './stripMesh';

import { selectsExactly } from './cutsShell';
import { span } from './stripShellGeometry';
import { ShellContacts } from './stripSupports';

type Shell = IStripMesh['shells'][number];
type Body = IHeldToolInput['studio'];
const mid = (s: Shell, k: number) => (s.lo[k] + s.hi[k]) / 2;
const leftSections = [
  S.LEFT_HAND,
  S.LEFT_FOREARM,
  S.LEFT_UPPER_ARM,
  S.LEFT_SHOULDER,
] as const;
const rightSections = [
  S.RIGHT_HAND,
  S.RIGHT_FOREARM,
  S.RIGHT_UPPER_ARM,
  S.RIGHT_SHOULDER,
] as const;

function arm(
  body: Body,
  mesh: IStripMesh,
  links: ShellContacts,
  height: number,
  sign: 1 | -1,
) {
  const right = sign === 1;
  const chain = mesh.shells.filter(
    (s) => (right ? s.lo[0] : -s.hi[0]) > 0.15 * height,
  );
  if (
    chain.length !== 15 ||
    chain.some((s) => s.triangles.some((t) => mesh.protectedFaces.has(t)))
  )
    return;
  const long = chain.filter((s) => span(s, 1) > 0.27 * height);
  const tall = chain.filter(
    (s) => !long.includes(s) && span(s, 2) > 0.2 * height,
  );
  if (long.length !== 1 || tall.length !== 1) return;
  const [cuff] = long,
    [arm] = tall;
  const near = (s: Shell) => links.neighbors(s.id).map((j) => mesh.shells[j]);
  const cap = near(arm).filter((s) => chain.includes(s) && s !== cuff);
  const palms = near(cuff).filter((s) => s !== arm);
  if (
    arm === cuff ||
    !near(cuff).includes(arm) ||
    palms.length !== 1 ||
    cap.length !== 1 ||
    !near(arm).some((s) => !chain.includes(s))
  )
    return;
  const [palm] = palms,
    [shoulder] = cap;
  const hand = chain.filter((s) => s !== cuff && s !== arm && s !== shoulder);
  if (hand.length !== 12 || !hand.includes(palm) || near(palm).length !== 5)
    return;
  const seen = new Set([palm]);
  for (const part of seen)
    for (const next of near(part)) {
      if (next === cuff && part === palm) continue;
      if (!hand.includes(next)) return;
      seen.add(next);
    }
  if (seen.size !== hand.length) return;
  // On the reaching side the elbow separates along Y. On the lower arm
  // it separates along Z. Test each proposed band in the runtime selector.
  const side = height * 0.165;
  const wrist = (mid(cuff, 1) + Math.min(...hand.map((s) => mid(s, 1)))) / 2;
  const socket = (mid(arm, 2) + mid(shoulder, 2)) / 2;
  const elbow = right
    ? (mid(cuff, 1) + mid(arm, 1)) / 2
    : (mid(cuff, 2) + mid(arm, 2)) / 2;
  const sections = right ? rightSections : leftSections;
  const band = (
    i: number,
    y0: number,
    y1: number,
    z0: number,
    z1: number,
  ): ISectionCut => ({
    section: sections[i],
    group: G.Upper,
    mode: SectionCutMode.REMOVE_SHELLS,
    plane: { point: [side * sign, 0, 0], normal: [sign, 0, 0] },
    bounds: {
      lo: [right ? side : -height, y0, z0],
      hi: [right ? height : -side, y1, z1],
    },
  });
  const cuts = [
    band(0, wrist, height, 0, height),
    band(1, right ? elbow : -height, wrist, 0, right ? height : elbow),
    band(2, -height, right ? elbow : wrist, right ? 0 : elbow, socket),
    band(
      3,
      -height,
      right ? elbow : wrist,
      socket,
      mid(shoulder, 2) + span(shoulder, 2) / 4,
    ),
  ];
  const groups = [hand, [cuff], [arm], [shoulder]];
  if (cuts.some((cut, i) => !selectsExactly(body, mesh, cut, groups[i])))
    return;
  return { palm, hand, cuts };
}

type Arm = NonNullable<ReturnType<typeof arm>>;
export function shieldArms(
  body: Body,
  mesh: IStripMesh,
  height: number,
):
  | {
      readonly left: Arm;
      readonly right: Arm;
      readonly cuts: readonly ISectionCut[];
    }
  | undefined {
  const links = new ShellContacts(mesh);
  const right = arm(body, mesh, links, height, 1),
    left = arm(body, mesh, links, height, -1);
  if (!right || !left) return;
  const cuts = [...right.cuts, ...left.cuts];
  return { right, left, cuts };
}
