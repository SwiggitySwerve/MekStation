/**
 * A contour can close while leaving the top of a calf plate in midair.
 * Measure that detached cap and retest the complete damaged leg.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { ISectionCut } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import { MechPartMaterial as M } from '@/components/gameplay/tabletop/mechKitParts';

import { nestedLeg } from './cutsLegSeams';
import { stripMesh } from './stripMesh';
import { ShellContacts } from './stripSupports';

type Body = readonly IMiniatureSurface[];

/** Only a new, horizontal cap with no load path to the rest of the
 * print counts. An existing detached bolt outside the cut stays put. */
function tip(body: Body, cut: ISectionCut, span: number, pad: number) {
  const { surfaces } = segmentBodySurfaces(body, [cut.section], [cut]);
  const mesh = stripMesh(surfaces, cut.group);
  const contacts = new ShellContacts(mesh);
  const z = cut.plane.point[2];
  const atJoint = (index: number) =>
    Math.abs(mesh.positions[mesh.indices[index] * 3 + 2] - z) < pad / 10;
  const capped = mesh.shells.filter(
    (s) =>
      Math.abs(s.lo[2] - z) < pad / 10 &&
      s.hi[2] - z < span &&
      !s.triangles.some((t) => mesh.protectedFaces.has(t)) &&
      s.triangles.some(
        (t) =>
          mesh.materialByTriangle[t] === M.Frame &&
          atJoint(t * 3) &&
          atJoint(t * 3 + 1) &&
          atJoint(t * 3 + 2),
      ),
  );
  const loose = new Set(capped.map((s) => s.id));
  for (const s of capped) {
    if (contacts.neighbors(s.id).every((id) => loose.has(id))) continue;
    const held = new Set([s.id]);
    for (const id of held) {
      loose.delete(id);
      for (const next of contacts.neighbors(id))
        if (loose.has(next)) held.add(next);
    }
  }
  if (loose.size)
    return Math.max(...[...loose].map((id) => mesh.shells[id].hi[2]));
}

export function clearQuadCaps(
  body: Body,
  row: ISectionCut[],
  unit: number,
  check: (c: ISectionCut) => readonly string[],
): void {
  if (row.some((c) => !c?.bounds || check(c).length)) return;
  const pad = unit / 50;
  for (const [i, c] of row.entries()) {
    if (!c.clipBounds || c.plane.normal[2] !== -1) continue;
    const z = c.plane.point[2];
    const span = Math.min(
      i ? row[i - 1].plane.point[2] - z : Infinity,
      row[i + 1] ? z - row[i + 1].plane.point[2] : z - c.bounds!.lo[2],
    );
    if (span <= 0) continue;
    const end = tip(body, c, span, pad);
    if (end === undefined || end - z > span / 4) continue;
    // If taking the lip would approach the next joint, a lower cut may
    // leave its support intact. Keep at least three quarters of both gaps.
    const steps = [end + pad - z, span / 5, span / 4, -span / 5, -span / 4];
    let layers = 2;
    while (steps.length) {
      const step = steps.shift()!;
      if (Math.abs(step) > span / 4) continue;
      const trial: ISectionCut = {
        ...c,
        plane: { point: [0, 0, z + step], normal: c.plane.normal },
      };
      if (check(trial).length) continue;
      const next = tip(body, trial, span, pad);
      if (next !== undefined) {
        // Overlapping trim can expose another lip at the new height.
        // Follow the measured edges, without walking up the whole limb.
        if (step > 0 && layers > 0) {
          steps.unshift(next + pad - z);
          layers--;
        }
        continue;
      }
      const [thigh, shin, foot] = row.map((k) => (k === c ? trial : k));
      if (
        !nestedLeg(body, shin, [foot]) ||
        !nestedLeg(body, thigh, [shin, foot])
      )
        continue;
      row[i] = trial;
      break;
    }
  }
}
