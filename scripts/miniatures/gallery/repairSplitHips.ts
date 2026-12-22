/**
 * A horizontal conversion seam can leave two upper thigh pieces on each
 * side of a broad torso. Rejoin their original rims before fitting an arm
 * or torso cut. The central pelvis must survive either complete leg loss.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { groupBounds } from '@/components/gameplay/miniatureAssets/surfaces';
import {
  SectionCutMode as Mode,
  type ISectionCut,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import {
  legChainsForConfiguration,
  SectionId,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { IFragmentRepair } from './repairFragments';
import type { IRemoval } from './types';

import { legContacts, nestedLeg, selectLegShells } from './cutsLegSeams';
import { selectsExactly } from './cutsShell';
import { moveShells } from './moveShells';
import { envelope, movedShells } from './repairArm';
import { stripMesh, type IStripMesh } from './stripMesh';
import { ShellContacts } from './stripSupports';
import { createSectionGeometryCheck } from './verifySections';

type Shell = IStripMesh['shells'][number];
const side = (s: Shell) => (s.hi[0] < 0 ? -1 : s.lo[0] > 0 ? 1 : 0);

/** A raked torso rack and a matching arm rack sit above a wide shared
 * pelvis. The horizontal conversion seam runs through the middle casting,
 * both transverse axles and both thigh sockets. Reunite all five original
 * rims and trace each leg outside the three shared pelvis pieces. */
function repairBearingRims(
  body: readonly IMiniatureSurface[],
  cuts: readonly ISectionCut[],
  paired: readonly IRemoval[],
): IFragmentRepair | undefined {
  const rack = paired.find((r) => r.location === L.RIGHT_TORSO && r.face?.ramp);
  if (
    !rack?.openings ||
    rack.rear ||
    !paired.some(
      (r) =>
        r.location === L.RIGHT_ARM &&
        !r.rear &&
        r.face?.wells?.length === rack.openings,
    )
  )
    return;
  const waist = groupBounds(body, G.Lower).hi[2];
  const upper = stripMesh(body, G.Upper);
  const caps = upper.shells.filter((s) => s.lo[2] === waist);
  const core = caps.filter((s) => !side(s));
  if (
    caps.length !== 5 ||
    core.length !== 3 ||
    caps.some((s) => s.triangles.some((t) => upper.protectedFaces.has(t)))
  )
    return;
  const joined = moveShells(
    body,
    G.Upper,
    caps.map((s) => s.id),
    'leg-rim',
  );
  if (!joined) return;
  const { surfaces } = joined;
  const lower = stripMesh(surfaces, G.Lower);
  const moved = movedShells(lower, joined.triangles);
  const pelvis = moved.filter((s) => !side(s));
  if (
    moved.length !== caps.length ||
    pelvis.length !== core.length ||
    moved.some((s) => s.lo[2] >= waist || s.hi[2] <= waist)
  )
    return;
  const { component, touches } = legContacts(lower);
  if (component(pelvis[0], pelvis).length !== pelvis.length) return;
  const limbs = lower.shells.filter((s) => !pelvis.includes(s));
  const check = createSectionGeometryCheck(surfaces);
  const changes = new Map<SectionId, ISectionCut>();
  const seen = new Set<Shell>();
  const repairs = [
    {
      section: SectionId.PELVIS,
      shells: core.map((s) => s.id),
      triangles: core.reduce((sum, s) => sum + s.triangles.length, 0),
    },
  ];
  for (const chain of legChainsForConfiguration(C.BIPED)) {
    const sign = chain.location === L.LEFT_LEG ? -1 : 1;
    const original = caps.find((s) => side(s) === sign);
    const root = moved.find((s) => side(s) === sign);
    const [thigh, shin, foot] = [chain.thigh, chain.shin, chain.foot].map(
      (id) => cuts.find((c) => c.section === id),
    );
    if (
      !original ||
      !root ||
      !thigh?.bounds ||
      !shin ||
      !foot ||
      [thigh, shin, foot].some(
        (c) => c.group !== G.Lower || c.plane.normal[2] !== -1,
      ) ||
      !pelvis.some((s) => touches(s, root))
    )
      return;
    const parts = component(root, limbs);
    if (parts.some((p) => seen.has(p))) return;
    for (const p of parts) seen.add(p);
    const knee = shin.plane.point[2],
      ankle = foot.plane.point[2],
      hip = thigh.plane.point[2];
    const calf = parts.filter((s) => s !== root && s.lo[2] < root.lo[2]);
    const shoe = calf.filter((s) => s.hi[2] < root.lo[2]);
    if (
      ankle >= knee ||
      knee >= hip ||
      hip >= waist ||
      !shoe.some((s) => s.lo[2] < ankle) ||
      !calf.some((s) => touches(s, root)) ||
      component(calf[0], calf).length !== calf.length ||
      component(shoe[0], shoe).length !== shoe.length
    )
      return;
    const { lo, hi } = thigh.bounds;
    const bounds = { lo, hi: [hi[0], hi[1], root.hi[2]] as const };
    const at = (c: ISectionCut, z: number): ISectionCut => ({
      ...c,
      plane: { point: [0, 0, z], normal: c.plane.normal },
    });
    // Keep the transverse axle with the pelvis. The high knee guard
    // stays on the thigh when only the shin leaves.
    const whole = selectLegShells(
      surfaces,
      lower,
      at(thigh, waist - (waist - hip) / 4),
      parts,
      bounds,
      waist,
      check,
    );
    const middle = selectLegShells(
      surfaces,
      lower,
      at(shin, root.lo[2]),
      calf,
      bounds,
      hip,
      check,
    );
    const boot = selectLegShells(
      surfaces,
      lower,
      at(foot, (knee + ankle) / 2),
      shoe,
      bounds,
      knee,
      check,
    );
    if (
      !whole ||
      !middle ||
      !boot ||
      !nestedLeg(surfaces, whole, [middle, boot]) ||
      !nestedLeg(surfaces, middle, [boot])
    )
      return;
    for (const c of [whole, middle, boot]) changes.set(c.section, c);
    repairs.push({
      section: chain.thigh,
      shells: [original.id],
      triangles: original.triangles.length,
    });
  }
  if (seen.size !== limbs.length) return;
  return {
    surfaces,
    cuts: cuts.map((c) => changes.get(c.section) ?? c),
    repairs,
  };
}

export function repairSplitHips(
  body: readonly IMiniatureSurface[],
  cuts: readonly ISectionCut[],
  configuration: C,
  paired: readonly IRemoval[],
): IFragmentRepair | undefined {
  if (configuration !== C.BIPED) return;
  const chin = paired.find(
    (r) => r.location === L.HEAD && !r.rear && r.openings,
  );
  if (!chin) return repairBearingRims(body, cuts, paired);
  if (
    ![L.LEFT_TORSO, L.RIGHT_TORSO].every((location) =>
      paired.some(
        (r) =>
          r.location === location && !r.rear && r.openings === chin.openings,
      ),
    )
  )
    return;
  const upper = stripMesh(body, G.Upper);
  const waist = groupBounds(body, G.Lower).hi[2];
  const caps = upper.shells.filter((s) => s.lo[2] === waist && side(s));
  const plates = upper.shells.filter((s) => s.hi[2] < waist);
  const [plate] = plates;
  if (
    plates.length !== 1 ||
    !side(plate) ||
    ![-1, 1].every(
      (sign) => caps.filter((s) => side(s) === sign).length === 2,
    ) ||
    new ShellContacts(upper).neighbors(plate.id).length
  )
    return;

  // The paired seams must match edge for edge, while the knee guard
  // must remain a separate shell. Record ids from the original mesh.
  const joined = moveShells(
    body,
    G.Upper,
    caps.map((s) => s.id),
    'leg-rim',
  );
  if (!joined) return;
  const loose = stripMesh(joined.surfaces, G.Upper).shells.filter(
    (s) => s.hi[2] < waist,
  );
  if (loose.length !== 1) return;
  const guard = moveShells(joined.surfaces, G.Upper, [loose[0].id]);
  if (!guard) return;
  const { surfaces } = guard;
  const lower = stripMesh(surfaces, G.Lower);
  const moved = movedShells(lower, joined.triangles + guard.triangles);
  const middle = lower.shells.filter((s) => !side(s));
  if (
    moved.length !== caps.length + 1 ||
    middle.length !== 1 ||
    moved.includes(middle[0])
  )
    return;
  const { touches, component } = legContacts(lower);
  const check = createSectionGeometryCheck(surfaces);
  const changed = new Map<SectionId, ISectionCut>();
  const repairs = [];
  for (const chain of legChainsForConfiguration(configuration)) {
    const sign = chain.location === L.LEFT_LEG ? -1 : 1;
    const [thigh, shin, foot] = [chain.thigh, chain.shin, chain.foot].map(
      (id) => cuts.find((c) => c.section === id),
    );
    if (
      !thigh ||
      !shin ||
      !foot ||
      thigh.mode !== Mode.REMOVE_SHELLS ||
      [thigh, shin, foot].some(
        (c) => c.group !== G.Lower || c.plane.normal[2] !== -1,
      )
    )
      return;
    const parts = lower.shells.filter((s) => side(s) === sign);
    const roots = parts.filter((s) => s.hi[2] > waist);
    const source = [...caps, plate].filter((s) => side(s) === sign);
    if (
      roots.length !== 2 ||
      roots.some(
        (s) => s.lo[2] >= waist || !moved.includes(s) || !touches(s, middle[0]),
      ) ||
      component(roots[0], parts).length !== parts.length ||
      parts.some((s) => s.triangles.some((t) => lower.protectedFaces.has(t))) ||
      !parts.some((s) => s.lo[2] < foot.plane.point[2]) ||
      moved.filter((s) => side(s) === sign).length !== source.length
    )
      return;
    const bounds = envelope(parts);
    const whole: ISectionCut = {
      ...thigh,
      bounds,
      plane: { point: [0, 0, bounds.hi[2]], normal: thigh.plane.normal },
    };
    if (
      !selectsExactly(surfaces, lower, whole, parts) ||
      check(whole).length ||
      !nestedLeg(surfaces, whole, [shin, foot])
    )
      return;
    changed.set(chain.thigh, whole);
    repairs.push({
      section: chain.thigh,
      shells: source.map((s) => s.id),
      triangles: source.reduce((n, s) => n + s.triangles.length, 0),
    });
  }
  return {
    surfaces,
    cuts: cuts.map((c) => changed.get(c.section) ?? c),
    repairs,
  };
}
