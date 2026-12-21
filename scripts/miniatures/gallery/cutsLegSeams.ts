/**
 * A splayed foot can cross both center planes. Follow the contacts in the
 * original print only when two complete, separate legs can be proved.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { ILegChain } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';

import { groupBounds } from '@/components/gameplay/miniatureAssets/surfaces';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import { inBounds } from '@/components/gameplay/miniatureHierarchy/bodySegmentationClip';
import {
  SectionCutMode as Mode,
  type ISectionCut,
  type ISectionCutBounds,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';

import { crosses } from '../mounts/checks';
import { retainsStump } from './cutsNested';
import { selectsExactly } from './cutsShell';
import { envelope } from './repairArm';
import { stripMesh, type IStripMesh } from './stripMesh';
import { fragmentTree } from './verifyFragments';
import { closedCascade } from './verifySections';

type Body = readonly IMiniatureSurface[];
type Shell = IStripMesh['shells'][number];
type Check = (cut: ISectionCut) => readonly string[];

export function legContacts(mesh: IStripMesh): {
  touches: (a: Shell, b: Shell) => boolean;
  component: (start: Shell, all: readonly Shell[]) => Shell[];
} {
  const trees = new Map<Shell, ReturnType<typeof fragmentTree>>();
  const tree = (s: Shell) => {
    const old = trees.get(s);
    if (old) return old;
    const result = fragmentTree(mesh, [s]);
    trees.set(s, result);
    return result;
  };
  const touches = (a: Shell, b: Shell) =>
    a.lo.every((v, k) => v <= b.hi[k] && a.hi[k] >= b.lo[k]) &&
    crosses(tree(a), tree(b));
  const component = (start: Shell, all: readonly Shell[]) => {
    const found = new Set([start]);
    for (const s of found)
      for (const t of all) if (!found.has(t) && touches(s, t)) found.add(t);
    return [...found];
  };
  return { touches, component };
}

/** Keep the calibrated height if it reaches every part. A knee or ankle
 * may wrap back around the joint, so allow up to one quarter of the way
 * toward the adjacent joint. Match every selected shell against runtime loss. */
export function selectLegShells(
  body: Body,
  mesh: IStripMesh,
  cut: ISectionCut,
  parts: Shell[],
  bounds: ISectionCutBounds,
  adjacent: number,
  check: Check,
): ISectionCut | undefined {
  const start = cut.plane.point[2];
  for (const z of [start, start + (adjacent - start) / 4]) {
    const candidate: ISectionCut = {
      section: cut.section,
      group: G.Lower,
      mode: Mode.REMOVE_SHELLS,
      plane: { point: [0, 0, z], normal: [0, 0, -1] },
      bounds,
    };
    if (
      selectsExactly(body, mesh, candidate, parts) &&
      !check(candidate).length
    )
      return candidate;
  }
}

/** Both cascades must close. A changing knee must not touch what remains
 * after the hip is lost, and the ankle must take nothing from a severed leg. */
export function nestedLeg(
  body: Body,
  parent: ISectionCut,
  below: ISectionCut[],
): boolean {
  return (
    retainsStump(body, parent, below) &&
    closedCascade(body, [parent, ...below], parent)
  );
}

function foreAft(sides: ISectionCut[][]): boolean {
  const [back, front] = [...sides].sort(
    (a, b) => a[0].bounds!.lo[1] - b[0].bounds!.lo[1],
  );
  const wall = back[0].bounds!.hi[1];
  return (
    back.every((c) => c.bounds!.hi[1] === wall) &&
    front.every((c) => c.bounds!.lo[1] === wall)
  );
}

/** A closed cut can still take a piece of the other calf. Require a real
 * vertex strictly across the wall. Include toes only after proving each
 * leg is independently attached to the pelvis. */
function clipsCalf(
  mesh: IStripMesh,
  calf: Shell[],
  own: ISectionCut[],
  other: ISectionCut[],
  includeShoe = false,
) {
  const [, shin, foot] = other;
  if (shin.mode !== Mode.CLIP_AND_CAP || !shin.clipBounds) return false;
  const bounds = shin.bounds!;
  const bottom = includeShoe
    ? -Infinity
    : Math.max(own[2].plane.point[2], foot.plane.point[2]);
  const top = Math.min(own[1].plane.point[2], shin.plane.point[2]);
  for (const s of calf)
    for (const t of s.triangles)
      for (let j = 0; j < 3; j++) {
        const v = mesh.indices[t * 3 + j] * 3;
        const x = mesh.positions[v],
          y = mesh.positions[v + 1],
          z = mesh.positions[v + 2];
        if (
          z > bottom &&
          z < top &&
          x > bounds.lo[0] &&
          x < bounds.hi[0] &&
          y > bounds.lo[1] &&
          y < bounds.hi[1] &&
          inBounds(x, y, z, bounds)
        )
          return true;
      }
  return false;
}

/** A lifted calf can reach above the hip cut without touching the pelvis.
 * If both legs are wholly separated left to right but the feet were split
 * fore and aft, trace the two real attachments instead of counting heights. */
function raisedCalf(
  body: Body,
  mesh: IStripMesh,
  sides: ISectionCut[][],
  bearing: Shell,
  lower: Shell[],
  cuts: ISectionCut[],
  check: Check,
  broken: boolean,
) {
  if (
    lower.length + 1 !== mesh.shells.length ||
    lower.some((s) => s.lo[0] <= 0 && s.hi[0] >= 0)
  )
    return;
  const { touches, component } = legContacts(mesh);
  const moved = new Map<ISectionCut, ISectionCut>();
  let needsRepair = broken;
  for (const [i, [thigh, shin, foot]] of sides.entries()) {
    const own = lower.filter((s) => (i ? s.lo[0] > 0 : s.hi[0] < 0));
    const roots = own.filter((s) => touches(s, bearing));
    const [root] = roots;
    const hip = thigh.plane.point[2],
      knee = shin.plane.point[2],
      ankle = foot.plane.point[2];
    const calf = own.filter((s) => s !== root);
    if (
      roots.length !== 1 ||
      root.hi[2] <= hip ||
      root.lo[2] <= (knee + ankle) / 2 ||
      ankle >= knee ||
      check(foot).length ||
      !calf.some((s) => s.lo[2] < ankle) ||
      !calf.some((s) => s.lo[2] < knee && s.hi[2] > knee) ||
      component(root, own).length !== own.length ||
      component(calf[0], calf).length !== calf.length ||
      own.some((s) => s.triangles.some((t) => mesh.protectedFaces.has(t)))
    )
      return;
    needsRepair ||= clipsCalf(mesh, calf, sides[i], sides[1 - i]);
    const bounds = envelope(own);
    const raised: ISectionCut = {
      ...thigh,
      plane: {
        point: [0, 0, (hip + root.hi[2]) / 2],
        normal: thigh.plane.normal,
      },
    };
    const whole = selectLegShells(
      body,
      mesh,
      raised,
      own,
      bounds,
      root.hi[2],
      check,
    );
    const middle = selectLegShells(body, mesh, shin, calf, bounds, hip, check);
    if (
      !whole ||
      !middle ||
      !nestedLeg(body, middle, [foot]) ||
      !nestedLeg(body, whole, [middle, foot])
    )
      return;
    moved.set(thigh, whole);
    moved.set(shin, middle);
  }
  if (needsRepair) return cuts.map((c) => moved.get(c) ?? c);
}

/** Only select a limb with one distinct thigh bearing on a centered
 * pelvis. No low brace between the two sides or unclaimed toe is allowed. */
export function retryLegSeams(
  body: Body,
  chains: readonly ILegChain[],
  cuts: ISectionCut[],
  check: Check,
): ISectionCut[] | undefined {
  const sides = chains.map(({ thigh, shin, foot }) =>
    [thigh, shin, foot].map((id) => cuts.find((c) => c.section === id)!),
  );
  if (
    sides.some((row) =>
      row.some((c) => !c?.bounds || c.plane.normal[2] !== -1),
    ) ||
    !body.some((s) => s.group === G.Upper)
  )
    return;
  const failed = sides.map(
    (row) =>
      row.some((c) => check(c).length) ||
      (row[0].mode === Mode.CLIP_AND_CAP && !closedCascade(body, row, row[0])),
  );
  const broken = failed.some(Boolean);
  const stride = foreAft(sides);
  const wholeThighs = sides.every(([t]) => t.mode === Mode.REMOVE_SHELLS);
  // Leave an isolated lateral knee to retryKnees. Tracing every calf
  // contact can pull a guard off the thigh and replace a sound ankle cut.
  if (
    wholeThighs &&
    !stride &&
    failed.filter(Boolean).length === 1 &&
    sides.every(
      ([thigh, , foot]) => !check(thigh).length && !check(foot).length,
    )
  )
    return;
  const mixed = !broken && !stride && sides[0][0].mode !== sides[1][0].mode;
  if (!broken && !stride && !wholeThighs && !mixed) return;
  const { lo, hi } = groupBounds(body, G.Lower);
  const hip = Math.min(...sides.map(([thigh]) => thigh.plane.point[2]));
  const knee = Math.max(...sides.map(([, shin]) => shin.plane.point[2]));
  if (knee >= hip || hip >= hi[2]) return;
  const mesh = stripMesh(body, G.Lower);
  const core = mesh.shells.filter(
    (s) => s.lo[2] > knee && s.lo[0] <= 0 && s.hi[0] >= 0,
  );
  const bearing = core.find((s) => s.hi[2] === hi[2]);
  // A hip plate can cross the thigh plane without reaching halfway to the
  // knee. Keep it only if it still touches the bearing after both legs go.
  const lower = mesh.shells.filter(
    (s) => s.lo[2] < (mixed ? knee : (hip + knee) / 2) && !core.includes(s),
  );
  const highLegs = lower
    .filter((s) => s.hi[2] > hip)
    .sort((a, b) => a.lo[0] - b.lo[0]);
  if (!bearing) return;
  const raised = highLegs.length > 2 && stride;
  if (raised) {
    const fixed = raisedCalf(
      body,
      mesh,
      sides,
      bearing,
      lower,
      cuts,
      check,
      broken,
    );
    if (fixed) return fixed;
  }
  if (!broken && !raised && !wholeThighs && !mixed) return;
  const { touches, component } = legContacts(mesh);
  const high = mesh.shells.filter((s) => !lower.includes(s));
  const pelvis = component(bearing, high);
  // A raised knee guard can reach the opposite hip height. Only a
  // piece bearing directly on the pelvis can start one of the two legs.
  const onPelvis = (s: Shell) => pelvis.some((p) => touches(s, p));
  const roots = raised || wholeThighs ? highLegs.filter(onPelvis) : highLegs;
  if (roots.length !== 2) return;
  // In a narrow stance the two distinct thigh castings can touch each
  // other at the center. Only disregard this one contact when each
  // thigh bears on the pelvis and the calves are completely independent.
  if (mixed) {
    if (
      roots.some((s) => s.lo[0] >= 0 || s.hi[0] <= 0) ||
      roots[0].lo[0] + roots[0].hi[0] >= 0 ||
      roots[1].lo[0] + roots[1].hi[0] <= 0 ||
      !touches(roots[0], roots[1]) ||
      high.length !== pelvis.length ||
      lower.some((s) => !roots.includes(s) && onPelvis(s))
    )
      return;
  } else if (roots[0].hi[0] >= 0 || roots[1].lo[0] <= 0) return;
  if (
    roots.some((s) => !onPelvis(s)) ||
    high.some((p) => !pelvis.includes(p) && lower.some((s) => touches(s, p)))
  )
    return;
  const limbs = roots.map((s, i) =>
    component(s, mixed ? lower.filter((p) => p !== roots[1 - i]) : lower),
  );
  if (
    limbs[0].some((s) => limbs[1].includes(s)) ||
    limbs[0].length + limbs[1].length !== lower.length
  )
    return;

  const crossed =
    !broken &&
    limbs.some((own, i) => clipsCalf(mesh, own, sides[i], sides[1 - i], true));
  if (!broken && !crossed) return;
  const moved = new Map<ISectionCut, ISectionCut>();
  for (const [i, row] of sides.entries()) {
    const [thigh, shin, foot] = row;
    const own = limbs[i];
    const ankle = foot.plane.point[2];
    if (!own.some((s) => s.lo[2] < ankle) || ankle >= shin.plane.point[2])
      return;
    if (!failed[i] && !raised && !crossed) continue;
    const sign = i === 0 ? -1 : 1;
    const y = roots[i].lo[1] + roots[i].hi[1] < 0 ? -1 : 1;
    const half = (axis: 0 | 1, side: number): ISectionCutBounds => {
      const edge: [number, number, number] = [...(side < 0 ? hi : lo)];
      edge[axis] = 0;
      return side < 0 ? { lo, hi: edge } : { lo: edge, hi };
    };
    const lanes = mixed
      ? [half(0, sign)]
      : [thigh.bounds!, half(0, sign), half(1, y)];
    for (const bounds of lanes) {
      const whole = selectLegShells(
        body,
        mesh,
        thigh,
        own,
        bounds,
        hi[2],
        check,
      );
      if (!whole) continue;
      const rest = segmentBodySurfaces(body, [thigh.section], [whole]).surfaces;
      // Preserve successful distal selectors only if they cannot take a
      // single extra face from the pelvis or the other leg during a cascade.
      if (
        !raised &&
        !crossed &&
        !check(shin).length &&
        !check(foot).length &&
        !segmentBodySurfaces(rest, [shin.section, foot.section], [shin, foot])
          .removedTriangles &&
        closedCascade(body, [whole, shin, foot], whole) &&
        closedCascade(body, [shin, foot], shin)
      ) {
        moved.set(thigh, whole);
        break;
      }
      // Keep high pins that touch only the thigh, even if the knee
      // selector reaches past their bottom edge. On a raised knee the
      // guard bridging thigh and calf stays with the thigh too.
      const mid = (shin.plane.point[2] + ankle) / 2;
      const sole = own.reduce((a, b) => (a.lo[2] < b.lo[2] ? a : b));
      if (sole === roots[i]) continue;
      const available = own.filter(
        (s) =>
          s !== roots[i] && !(raised && s.lo[2] > mid && touches(s, roots[i])),
      );
      const calf = component(sole, available);
      if (
        own.some(
          (s) =>
            s !== roots[i] &&
            !calf.includes(s) &&
            (s.lo[2] <= mid || !touches(s, roots[i])),
        ) ||
        !calf.some((s) => touches(s, roots[i]))
      )
        continue;
      const middle = selectLegShells(
        body,
        mesh,
        shin,
        calf,
        bounds,
        thigh.plane.point[2],
        check,
      );
      if (!middle) continue;
      const ankleCut = crossed ? { ...foot, bounds: envelope(calf) } : foot;
      if (
        raised &&
        !check(ankleCut).length &&
        nestedLeg(body, middle, [ankleCut]) &&
        nestedLeg(body, whole, [middle, ankleCut])
      ) {
        moved.set(thigh, whole);
        moved.set(shin, middle);
        moved.set(foot, ankleCut);
        break;
      }
      const shoe = calf.filter((s) => s.hi[2] < mid);
      const links = calf.filter((s) => !shoe.includes(s));
      if (
        !shoe.length ||
        !links.length ||
        !shoe.some((s) => s.lo[2] < ankle) ||
        component(shoe[0], shoe).length !== shoe.length ||
        component(links[0], links).length !== links.length ||
        shoe.some((s) => touches(s, roots[i])) ||
        !(mixed ? [roots[i]] : links).some(
          (s) => s.hi[2] > shin.plane.point[2] && s.lo[2] < shin.plane.point[2],
        )
      )
        continue;
      const bottom = selectLegShells(
        body,
        mesh,
        foot,
        shoe,
        bounds,
        shin.plane.point[2],
        check,
      );
      if (!bottom) continue;
      moved.set(thigh, whole);
      moved.set(shin, middle);
      moved.set(foot, bottom);
      break;
    }
    if (!moved.has(thigh)) return;
  }
  return cuts.map((c) => moved.get(c) ?? c);
}
