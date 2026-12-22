/**
 * Keep the shank and its ankle joint intact when a planar foot cut opens.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { ILegChain } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';

import { inBounds } from '@/components/gameplay/miniatureHierarchy/bodySegmentationClip';
import {
  SectionCutMode as Mode,
  type ISectionCut,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';

import { legContacts, nestedLeg, selectLegShells } from './cutsLegSeams';
import { openSeamOnly } from './cutsSeams';
import { stripMesh } from './stripMesh';

export function retryArticulatedShoe(
  body: readonly IMiniatureSurface[],
  chains: readonly ILegChain[],
  cuts: readonly ISectionCut[],
  foot: ISectionCut,
  check: (cut: ISectionCut) => readonly string[],
): ISectionCut | undefined {
  const chain = chains.find((l) => l.foot === foot.section);
  if (
    !chain ||
    chains.length !== 2 ||
    !body.some((s) => s.group === G.Upper) ||
    !foot.bounds ||
    !foot.clipBounds ||
    !openSeamOnly(foot, check)
  )
    return;
  const thigh = cuts.find((c) => c.section === chain.thigh);
  const shin = cuts.find((c) => c.section === chain.shin);
  if (
    !thigh ||
    !shin ||
    thigh.mode !== Mode.REMOVE_SHELLS ||
    shin.mode !== Mode.CLIP_AND_CAP ||
    [thigh, shin, foot].some(
      (c) => c.group !== G.Lower || c.plane.normal[2] !== -1,
    ) ||
    check(thigh).length ||
    check(shin).length
  )
    return;

  const { lo, hi } = foot.bounds;
  const knee = shin.plane.point[2],
    ankle = foot.plane.point[2];
  if (ankle <= lo[2] || ankle >= knee) return;
  const mesh = stripMesh(body, G.Lower);
  const low = mesh.shells.filter(
    (s) =>
      s.lo[2] < ankle &&
      [0, 1].every((i) => s.lo[i] <= hi[i] && s.hi[i] >= lo[i]),
  );
  if (
    low.some(
      (s) =>
        !inBounds(...s.lo, foot.bounds!) ||
        !inBounds(...s.hi, foot.bounds!) ||
        s.triangles.some((t) => mesh.protectedFaces.has(t)),
    )
  )
    return;

  // Three overlapping shells cross the plane. Only the plate touches
  // the ground. The separate joint and the long shank must survive.
  const through = low
    .filter((s) => s.hi[2] >= ankle)
    .sort((a, b) => a.lo[2] - b.lo[2]);
  if (through.length !== 3) return;
  const [plate, shank, joint] = through;
  const middle = (ankle + knee) / 2;
  const toes = low.filter((s) => s.hi[2] < ankle);
  if (
    plate.lo[2] !== lo[2] ||
    shank.lo[2] <= lo[2] ||
    shank.hi[2] <= middle ||
    joint.hi[2] >= middle ||
    plate.hi[2] >= joint.hi[2] ||
    toes.length < 2
  )
    return;
  const { component, touches } = legContacts(mesh);
  const shoe = [plate, ...toes];
  const kept = mesh.shells.filter((s) => !shoe.includes(s));
  if (
    !touches(shank, joint) ||
    !touches(plate, shank) ||
    !touches(plate, joint) ||
    component(plate, shoe).length !== shoe.length ||
    component(shank, kept).length !== kept.length ||
    kept.some(
      (s) =>
        toes.some((t) => touches(s, t)) ||
        (s !== joint && s !== shank && touches(s, plate)),
    )
  )
    return;

  const sole = selectLegShells(
    body,
    mesh,
    foot,
    shoe,
    foot.bounds,
    knee,
    check,
  );
  if (
    sole &&
    nestedLeg(body, shin, [sole]) &&
    nestedLeg(body, thigh, [shin, sole])
  )
    return sole;
}
