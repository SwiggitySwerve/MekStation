/**
 * Repair an open cockpit seam or an isolated visor roof on an artist print.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import { reachesCut } from '@/components/gameplay/miniatureHierarchy/boundedClip';
import {
  SectionCutMode,
  type ISectionCut,
  type ISectionCutBounds,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartMaterial as M,
  MechPartGroup as G,
} from '@/components/gameplay/tabletop/mechKitParts';

import { openSeamOnly } from './cutsSeams';
import { selectsExactly } from './cutsShell';
import { envelope, touchingShells } from './repairArm';
import { stripMesh } from './stripMesh';
import { StripSupports } from './stripSupports';

function clearsTorso(
  head: ISectionCut,
  cuts: readonly ISectionCut[],
  bounds: ISectionCutBounds,
) {
  return !cuts.some(
    (c) =>
      c.group === head.group &&
      (c.section === S.LEFT_TORSO || c.section === S.RIGHT_TORSO) &&
      reachesCut(bounds, c.plane),
  );
}

/** The entire neck can be nearer the front of the print than the bearing.
 * Try the measured back of that cockpit before widening a cut through
 * the whole rear deck, so a rear-facing center mount can stay in place. */
export function retryForwardCockpit(
  head: ISectionCut,
  cuts: readonly ISectionCut[],
  eye: ISectionCutBounds,
  unit: number,
  check: (cut: ISectionCut) => readonly string[],
): ISectionCut {
  if (
    head.section !== S.HEAD ||
    !head.clipBounds ||
    !head.bounds ||
    head.plane.normal[2] !== 1
  )
    return head;
  const { lo, hi } = head.bounds;
  const y = head.plane.point[1];
  if (
    y <= Math.max(lo[1], hi[1] / 2) ||
    y > eye.lo[1] - 2 * unit ||
    !openSeamOnly(head, check)
  )
    return head;
  const bounds: ISectionCutBounds = { lo: [lo[0], y, lo[2]], hi };
  const trial = { ...head, bounds };
  return clearsTorso(head, cuts, bounds) && !check(trial).length ? trial : head;
}

/** A visor can span several shells with a separate insert above it.
 * Require a single connected helmet, inside the shoulders, without a
 * weapon or an ornament that also supports the rest of the miniature. */
function multipartHelmet(
  body: readonly IMiniatureSurface[],
  head: ISectionCut,
  cuts: readonly ISectionCut[],
  eye: ISectionCutBounds,
  unit: number,
): ISectionCut | undefined {
  if (head.group !== G.Upper || !head.bounds) return;
  const mesh = stripMesh(body, head.group);
  const glass = mesh.shells.filter((s) =>
    s.triangles.some((t) => mesh.materialByTriangle[t] === M.Eye),
  );
  const nose = head.plane.normal[1] === 1;
  if (nose ? glass.length !== 1 : glass.length < 2) return;
  const details = mesh.shells.filter(
    (s) => s.lo[2] > eye.hi[2] && s.lo[0] >= eye.lo[0] && s.hi[0] <= eye.hi[0],
  );
  const joined = touchingShells(mesh, [...glass, ...details], glass[0]);
  if (joined.size < 2 || glass.some((s) => !joined.has(s))) return;
  // A single visor needs a separate, painted crest above it. Ordinary
  // armor details over an integral cockpit do not identify a helmet.
  if (
    nose &&
    !details.some(
      (s) =>
        joined.has(s) &&
        s.triangles.some((t) => mesh.materialByTriangle[t] === M.Helmet),
    )
  )
    return;
  const parts = [...joined];
  const bounds = envelope(parts);
  const width = eye.hi[0] - eye.lo[0];
  if (
    bounds.lo[2] < head.bounds.lo[2] ||
    bounds.hi[2] > head.bounds.hi[2] + unit ||
    bounds.hi[1] - bounds.lo[1] > 3 * width ||
    bounds.hi[0] - bounds.lo[0] > 2.5 * width ||
    !clearsTorso(head, cuts, bounds)
  )
    return;
  const faces = parts.flatMap((s) => s.triangles);
  if (faces.some((t) => mesh.materialByTriangle[t] === M.Weapon)) return;
  const support = new StripSupports(mesh);
  if (
    parts.some(
      (s) =>
        !glass.includes(s) &&
        support.neighbors(s.id).some((n) => !joined.has(mesh.shells[n])),
    ) ||
    !support.accept(faces)
  )
    return;
  const trial: ISectionCut = {
    section: head.section,
    group: head.group,
    mode: SectionCutMode.REMOVE_SHELLS,
    plane: { point: head.plane.point, normal: nose ? [0, 0, 1] : [0, 1, 0] },
    bounds,
  };
  return selectsExactly(body, mesh, trial, parts) ? trial : undefined;
}

/** A sealed cut can leave a canopy roof or the underside of a projecting
 * chin floating. Follow one isolated piece capped at the exact cut height,
 * retaining every other shell. */
function includeLooseCap(
  body: readonly IMiniatureSurface[],
  head: ISectionCut,
  cuts: readonly ISectionCut[],
  unit: number,
  check: (cut: ISectionCut) => readonly string[],
): ISectionCut {
  const { lo, hi } = head.bounds!;
  const before = segmentBodySurfaces(body, [S.HEAD], [head]);
  const mesh = stripMesh(before.surfaces, head.group);
  const contacts = new StripSupports(mesh);
  const {
    normal,
    point: [x, y, z],
  } = head.plane;
  const chin = normal[2] === 1;
  const cap = Math.fround(chin ? z : hi[2]);
  const onCap = (t: number) =>
    mesh.materialByTriangle[t] === M.Frame &&
    [0, 1, 2].every(
      (i) => mesh.positions[3 * mesh.indices[3 * t + i] + 2] === cap,
    );
  const loose = mesh.shells.filter(
    (s) =>
      (chin
        ? s.hi[2] === cap &&
          s.lo[2] > Math.max(lo[2] + unit / 8, z - unit) &&
          s.lo[1] > y / 2 &&
          s.hi[1] > y
        : s.lo[2] === cap && s.hi[2] <= hi[2] + 4 * unit && s.lo[1] > y) &&
      s.lo[0] > lo[0] &&
      s.hi[0] < hi[0] &&
      s.hi[1] <= hi[1] &&
      s.triangles.some(onCap) &&
      !s.triangles.some((t) => mesh.materialByTriangle[t] === M.Weapon) &&
      !contacts.neighbors(s.id).length &&
      !mesh.shells.some((other) => contacts.embedded(s.id, other.id)),
  );
  if (loose.length !== 1) return head;
  const [piece] = loose;
  const trial: ISectionCut = chin
    ? { ...head, plane: { normal, point: [x, y, piece.lo[2] - unit / 8] } }
    : { ...head, bounds: { lo, hi: [hi[0], hi[1], piece.hi[2] + unit / 8] } };
  return clearsTorso(head, cuts, trial.bounds!) &&
    !check(trial).length &&
    selectsExactly(body, mesh, trial, loose)
    ? trial
    : head;
}

export function retryHeadSeam(
  body: readonly IMiniatureSurface[],
  head: ISectionCut,
  cuts: readonly ISectionCut[],
  eye: ISectionCutBounds,
  unit: number,
  check: (cut: ISectionCut) => readonly string[],
  seed: ISectionCut = head,
): ISectionCut {
  if (head.section !== S.HEAD || !head.clipBounds || !head.bounds) return head;
  // A front cut can close through the face while leaving a separate
  // crest. For that shape, prefer the complete helmet at both levels
  // whenever the original nose cut was open.
  const source = seed.plane.normal[1] === 1 ? seed : head;
  if (openSeamOnly(source, check)) {
    const helmet = multipartHelmet(body, source, cuts, eye, unit);
    if (helmet && !check(helmet).length) return helmet;
  }
  const { lo, hi } = head.bounds;
  const {
    normal,
    point: [x, y, z],
  } = head.plane;
  const back = eye.lo[1] - 2 * unit;
  const recessed =
    normal[1] === 1 &&
    y < 0 &&
    back > 0 &&
    eye.hi[1] - eye.lo[1] > eye.hi[0] - eye.lo[0];
  const projecting =
    normal[2] === 1 &&
    head.group === G.Upper &&
    y > eye.hi[0] - eye.lo[0] &&
    y <= back;
  if (!openSeamOnly(head, check))
    return (recessed || projecting) &&
      head.mode === SectionCutMode.CLIP_AND_CAP &&
      !check(head).length
      ? includeLooseCap(body, head, cuts, unit, check)
      : head;
  const fit = (bounds: ISectionCutBounds, plane = head.plane) => {
    if (!clearsTorso(head, cuts, bounds)) return;
    const trial = { ...head, bounds, plane };
    if (!check(trial).length) return trial;
  };

  // A forward nose can lose cheek width while keeping its floor and
  // neck height. An upright helmet must still enclose its full crown
  // when the earlier width retry is blocked by a torso plane.
  const margin = Math.min(
    (hi[0] - lo[0]) / 8,
    eye.lo[0] - lo[0] - unit,
    hi[0] - eye.hi[0] - unit,
  );
  for (const step of [0.125, 0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75]) {
    if (normal[1] !== 1) break;
    const d = step * unit;
    if (d <= margin) {
      const narrower = fit({
        lo: [lo[0] + d, lo[1], lo[2]],
        hi: [hi[0] - d, hi[1], hi[2]],
      });
      if (narrower) return narrower;
    }
    // On low noses the top wall can graze a separate overhead panel.
    if (step <= 0.5 && hi[2] - d >= eye.hi[2] + 2 * unit) {
      const lower = fit({ lo, hi: [hi[0], hi[1], hi[2] - d] });
      if (lower) return lower;
    }
    // retryOpenCut already tried parallel planes within one unit. Leave
    // half the original depth of the nose and at least two units of armor.
    if (step > 1 && d <= (eye.lo[1] - y) / 2 && y + d <= eye.lo[1] - 2 * unit) {
      const forward = fit(head.bounds, { normal, point: [x, y + d, z] });
      if (forward) return forward;
    }
  }
  // A long visor can reach forward farther than its width. If the
  // measured plane lies behind the bearing, keep the full face but
  // place its rear wall two units behind the rearmost glass.
  if (recessed) {
    const face = fit(head.bounds, { normal, point: [x, back, z] });
    if (face) return face;
  }
  // A projecting dome can be higher than the shoulders but too wide
  // for an upright neck slice. Take the face forward of that same neck,
  // retaining the roof and a two-unit cheek on either side of the glass.
  if (
    normal[2] === 1 &&
    y > 0 &&
    y <= back &&
    !clearsTorso(head, cuts, head.bounds)
  ) {
    const left = eye.lo[0] - 2 * unit,
      right = eye.hi[0] + 2 * unit;
    const floor = Math.max(z, eye.lo[2] - 4 * unit);
    const bounds: ISectionCutBounds = {
      lo: [left, lo[1], floor],
      hi: [right, hi[1], hi[2]],
    };
    if (
      left >= lo[0] &&
      right <= hi[0] &&
      right - left >= 0.75 * (hi[0] - lo[0]) &&
      floor <= eye.lo[2] - 2 * unit
    ) {
      const face = fit(bounds, { point: head.plane.point, normal: [0, 1, 0] });
      if (face) return face;
    }
  }
  return head;
}
