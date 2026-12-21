/**
 * Staggered hind feet can both cross the middle of a rigid quad. Follow
 * each foot to its own calf and linked thigh instead of slicing both toes.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import {
  SectionCutMode as Mode,
  type ISectionCut,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';

import { nestedLeg } from './cutsLegSeams';
import { openSeamOnly } from './cutsSeams';
import { selectsExactly } from './cutsShell';
import { envelope } from './repairArm';
import { stripMesh, type IStripMesh } from './stripMesh';
import { span } from './stripShellGeometry';
import { StripSupports } from './stripSupports';

type Body = readonly IMiniatureSurface[];
type Check = (cut: ISectionCut) => readonly string[];
type Shell = IStripMesh['shells'][number];

/** Keep at least four fifths of the spacing to both joints. Only move
 * below the edge of the belly if both surviving caps remain complete. */
export function lowerQuadKnee(
  body: Body,
  [thigh, shin, foot]: ISectionCut[],
  check: Check,
): ISectionCut | undefined {
  if (!openSeamOnly(shin, check) || check(thigh).length || check(foot).length)
    return;
  const knee = shin.plane.point[2];
  const gap = Math.min(thigh.plane.point[2] - knee, knee - foot.plane.point[2]);
  const candidate: ISectionCut = {
    ...shin,
    plane: { point: [0, 0, knee - gap / 5], normal: shin.plane.normal },
  };
  if (
    gap > 0 &&
    !check(candidate).length &&
    nestedLeg(body, candidate, [foot]) &&
    nestedLeg(body, thigh, [candidate, foot])
  )
    return candidate;
}

/** A simplified bolt head can be disconnected from its plate. Keep a
 * thin relief entirely inside the calf, clear of every other support. */
function relief(part: Shell, shaft: Shell, knee: number) {
  return (
    part.lo[2] > knee &&
    part.lo.every((x, k) => x > shaft.lo[k] && part.hi[k] < shaft.hi[k]) &&
    span(part, 0) < span(shaft, 0) / 40 &&
    span(part, 1) < span(shaft, 1) / 10 &&
    span(part, 2) < span(shaft, 2) / 10
  );
}

export function crossedHindFeet(
  body: Body,
  rear: ISectionCut[][],
  knee: number,
  check: Check,
): ReadonlyMap<ISectionCut, ISectionCut> | undefined {
  const ankle = Math.min(...rear.map((row) => row[2].plane.point[2]));
  const mesh = stripMesh(body, G.Lower);
  const crosses = (s: Shell) => s.lo[0] < 0 && s.hi[0] > 0;
  const toes = mesh.shells.filter(
    (s) => crosses(s) && s.hi[1] < 0 && s.hi[2] < knee,
  );
  if (toes.length !== 2) return;
  const contacts = new StripSupports(mesh);
  const near = (s: Shell) =>
    contacts.neighbors(s.id).map((i) => mesh.shells[i]);
  const moved = new Map<ISectionCut, ISectionCut>();
  let other: ReturnType<typeof envelope> | undefined;
  let common: Shell | undefined;
  for (const toe of toes) {
    // Stop at the sole part rising through the knee. A second link to a
    // different leg or an accessory means we cannot isolate this shoe.
    const shoe = new Set([toe]);
    const links = new Set<Shell>();
    for (const s of shoe)
      for (const t of near(s)) {
        if (t.hi[2] < knee) shoe.add(t);
        else links.add(t);
      }
    if (links.size !== 1) return;
    const [shaft] = links;
    const foot = envelope([...shoe]);
    if (
      shaft.lo[0] * shaft.hi[0] <= 0 ||
      shaft.hi[1] >= 0 ||
      shaft.lo[2] <= ankle ||
      foot.lo[2] >= ankle ||
      foot.hi[1] >= 0 ||
      (other && foot.hi[1] >= other.lo[1] && foot.lo[1] <= other.hi[1])
    )
      return;
    other = foot;
    const row = rear[shaft.hi[0] < 0 ? 0 : 1];
    if (moved.has(row[0]) || shaft.hi[2] <= row[0].plane.point[2]) return;
    const back = near(shaft).filter((s) => !shoe.has(s));
    const hull = back.filter(crosses);
    const braces = back.filter((s) => !crosses(s) && s.hi[1] > 0);
    if (
      hull.length !== 1 ||
      (common && hull[0] !== common) ||
      !hull[0].triangles.some((t) => mesh.protectedFaces.has(t)) ||
      braces.length !== 2 ||
      !near(braces[0]).includes(braces[1]) ||
      !braces.some((b) => near(b).includes(hull[0])) ||
      braces.some((b) => b.hi[2] <= row[0].plane.point[2])
    )
      return;
    common = hull[0];
    const details = mesh.shells.filter(
      (s) =>
        relief(s, shaft, knee) &&
        near(s).every((t) => t === shaft || braces.includes(t)),
    );
    if (
      back.some(
        (s) => s !== common && !braces.includes(s) && !details.includes(s),
      )
    )
      return;
    const lower = [...shoe, shaft, ...details];
    const whole = [...lower, ...braces];
    if (whole.some((s) => s.triangles.some((t) => mesh.protectedFaces.has(t))))
      return;
    // The struts run under the front axle. Select on the rear side of
    // that axle and prove the exact set of shells at each damage depth.
    const result: ISectionCut[] = [];
    for (const [i, parts] of [whole, lower, [...shoe]].entries()) {
      const { lo, hi } = envelope(parts);
      const cut: ISectionCut = {
        section: row[i].section,
        group: G.Lower,
        mode: Mode.REMOVE_SHELLS,
        bounds: { lo, hi: i === 0 ? [hi[0], 0, hi[2]] : hi },
        plane: { point: [0, 0, hi[2]], normal: [0, 0, -1] },
      };
      if (
        !selectsExactly(body, mesh, cut, parts) ||
        check(cut).length ||
        !new StripSupports(mesh).accept(parts.flatMap((s) => s.triangles))
      )
        return;
      moved.set(row[i], cut);
      result.push(cut);
    }
    if (
      !nestedLeg(body, result[1], [result[2]]) ||
      !nestedLeg(body, result[0], result.slice(1))
    )
      return;
  }
  return moved;
}
