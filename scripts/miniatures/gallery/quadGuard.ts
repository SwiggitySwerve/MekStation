/**
 * Retain a rigid quad's sloping thigh armor when a torso cap would leave
 * its lower tip suspended in front of the leg.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import {
  SectionCutMode as Mode,
  type ISectionCut,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';

import { legContacts } from './cutsLegSeams';
import { stripMesh, type IStripMesh } from './stripMesh';
import { createSectionGeometryCheck } from './verifySections';

type Body = readonly IMiniatureSurface[];
type Cuts = readonly ISectionCut[];
type Shell = IStripMesh['shells'][number];

function detached(mesh: IStripMesh) {
  const eye = mesh.shells.find((s) =>
    s.triangles.some((t) => mesh.materialByTriangle[t] === M.Eye),
  );
  if (!eye) return mesh.shells;
  const joined = new Set(legContacts(mesh).component(eye, mesh.shells));
  return mesh.shells.filter((s) => !joined.has(s));
}

function after(body: Body, cut: ISectionCut) {
  const lost = segmentBodySurfaces(body, [cut.section], [cut]);
  return detached(stripMesh(lost.surfaces, G.Lower));
}

/** A shell crossing the floor must sit wholly outside the torso wall,
 * above the thigh cut and in contact with a leg below it. Match its
 * original low point to the loose cap before extending the support. */
export function protectQuadGuards(
  body: Body,
  cuts: Cuts,
  thighs: readonly S[],
): Cuts {
  if (body.some((s) => s.group !== G.Lower)) return cuts;
  let hip = -Infinity;
  for (const id of thighs) {
    const joint = cuts.filter((c) => c.section === id);
    if (joint.length !== 1 || joint[0].plane.normal[2] !== -1) return cuts;
    hip = Math.max(hip, joint[0].plane.point[2]);
  }
  const mesh = stripMesh(body, G.Lower);
  const { touches } = legContacts(mesh);
  const check = createSectionGeometryCheck(body);
  let result = cuts;
  for (const [id, sign] of [
    [S.LEFT_TORSO, -1],
    [S.RIGHT_TORSO, 1],
  ] as const) {
    const sides = cuts.filter((c) => c.section === id);
    const [cut] = sides;
    if (
      sides.length !== 1 ||
      cut.mode !== Mode.CLIP_AND_CAP ||
      !cut.clipBounds ||
      !cut.bounds ||
      cut.plane.normal[0] !== sign
    )
      continue;
    const { lo, hi } = cut.bounds;
    const floor = lo[2];
    const outboard = (s: Shell) =>
      (sign < 0 ? -s.hi[0] : s.lo[0]) > sign * cut.plane.point[0];
    const guards = mesh.shells.filter(
      (s) =>
        outboard(s) &&
        s.lo[2] > hip &&
        s.lo[2] < floor &&
        s.hi[2] > floor &&
        s.hi[2] - floor <= (hi[2] - floor) / 2 &&
        !s.triangles.some((t) => mesh.protectedFaces.has(t)) &&
        mesh.shells.some(
          (leg) =>
            outboard(leg) &&
            leg.lo[2] < hip &&
            leg.hi[2] > floor &&
            touches(leg, s),
        ),
    );
    if (!guards.length) continue;
    const loose = after(body, cut);
    if (loose.length !== 1 || loose[0].hi[2] !== Math.fround(floor)) continue;
    const matches = guards.filter(
      (s) =>
        s.lo[2] === loose[0].lo[2] &&
        s.lo.every(
          (value, i) => value <= loose[0].lo[i] && s.hi[i] >= loose[0].hi[i],
        ),
    );
    if (matches.length !== 1 || detached(mesh).length) continue;
    // Keep the lower half of the remaining brace. Require the whole
    // damaged model to stay joined, including the other three legs.
    const limit = (floor + matches[0].hi[2]) / 2;
    const revised: ISectionCut = {
      ...cut,
      bounds: { lo: [lo[0], lo[1], limit], hi },
    };
    if (!check(revised).length && !after(body, revised).length)
      result = result.map((c) => (c === cut ? revised : c));
  }
  return result;
}
