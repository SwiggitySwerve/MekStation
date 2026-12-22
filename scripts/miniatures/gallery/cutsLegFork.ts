/**
 * On a forked knee the calibrated thigh selector may take only the calf.
 * Recover the two separate struts only when both run back to one housing.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { ISectionCut } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import type { IStripMesh } from './stripMesh';

import { legContacts, selectLegShells } from './cutsLegSeams';
import { selectsExactly } from './cutsShell';
import { envelope } from './repairArm';

type Shell = IStripMesh['shells'][number];

export function forkedKnee(
  body: readonly IMiniatureSurface[],
  mesh: IStripMesh,
  thigh: ISectionCut,
  shin: ISectionCut,
  calf: Shell[],
  rest: Shell[],
  check: (c: ISectionCut) => readonly string[],
): [ISectionCut, ISectionCut] | undefined {
  const knee = shin.plane.point[2],
    hip = thigh.plane.point[2];
  const { lo, hi } = thigh.bounds!;
  const outside = (s: Shell) =>
    [0, 1].some((i) => s.lo[i] < lo[i] || s.hi[i] > hi[i]);
  const shafts = calf.filter((s) => s.hi[2] > knee);
  if (shafts.length !== 1 || calf.some(outside)) return;
  const [shaft] = shafts;
  const { touches, component } = legContacts(mesh);
  const struts = rest.filter((s) => calf.some((t) => touches(s, t)));
  if (
    struts.length !== 2 ||
    struts.some(
      (s) =>
        outside(s) ||
        s.lo[2] >= knee ||
        s.hi[2] <= hip ||
        s.triangles.some((t) => mesh.protectedFaces.has(t)) ||
        !touches(s, shaft),
    )
  )
    return;

  // Both supports sit on opposite sides of the same moving part. An
  // accessory or a plate pinned only to a strut must block this repair.
  const [a, b] = struts;
  if (
    ![0, 1].some((i) => {
      const mid = (shaft.lo[i] + shaft.hi[i]) / 2;
      return (
        (a.hi[i] < mid && b.lo[i] > mid) || (b.hi[i] < mid && a.lo[i] > mid)
      );
    })
  )
    return;
  const stump = rest.filter((s) => !struts.includes(s));
  const anchor = stump.find(
    (s) => s.lo[2] > hip && struts.every((t) => touches(s, t)),
  );
  if (!anchor) return;
  const held = component(anchor, stump);
  if (
    held.length === 1 ||
    stump.some((s) => !held.includes(s) && struts.some((t) => touches(s, t)))
  )
    return;
  const z = (hip + Math.min(a.hi[2], b.hi[2])) / 2;
  const limb = [...calf, ...struts];
  const whole: ISectionCut = {
    ...thigh,
    bounds: envelope(limb),
    plane: { point: [0, 0, z], normal: thigh.plane.normal },
  };
  if (!selectsExactly(body, mesh, whole, limb) || check(whole).length) return;
  const lower = selectLegShells(
    body,
    mesh,
    shin,
    calf,
    shin.bounds!,
    hip,
    check,
  );
  if (lower) return [whole, lower];
}
