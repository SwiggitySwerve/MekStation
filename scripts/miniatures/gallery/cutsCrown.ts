/**
 * Keep a separate helmet crest attached to the visor, even where its
 * unpainted tips extend over the shoulder plates.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { MechConfiguration } from '@/types/unit/BattleMechInterfaces';

import { groupBounds } from '@/components/gameplay/miniatureAssets/surfaces';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import {
  SectionCutMode as Mode,
  type ISectionCut,
  type ISectionCutBounds,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import {
  sectionSubtree,
  SectionId as S,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';

import type { IRemoval } from './types';

import { mirroredChestWall } from './chestBanks';
import { registerHelmetBrim } from './cutsBrim';
import { selectsExactly } from './cutsShell';
import { galleryEyes, stripMesh, type IStripMesh } from './stripMesh';
import { span } from './stripShellGeometry';
import { ShellContacts } from './stripSupports';
import { closedCascade, createSectionGeometryCheck } from './verifySections';

type Shell = IStripMesh['shells'][number];
function helmetParts(mesh: IStripMesh, eye: ISectionCutBounds, floor: number) {
  const width = eye.hi[0] - eye.lo[0];
  const painted = mesh.shells.filter((s) =>
    s.triangles.some((t) => mesh.protectedFaces.has(t)),
  );
  const crests = painted.filter(
    (s) =>
      s.lo[2] > eye.hi[2] &&
      s.lo[0] < eye.lo[0] &&
      s.hi[0] > eye.hi[0] &&
      s.lo[1] > 0 &&
      span(s, 1) < width &&
      s.triangles.some((t) => mesh.materialByTriangle[t] === M.Helmet),
  );
  if (crests.length !== 1) return;
  const [crest] = crests;
  const compact = (s: Shell) =>
    s.lo[2] > floor &&
    s.lo[0] > eye.lo[0] - width * 1.25 &&
    s.hi[0] < eye.hi[0] + width * 1.25 &&
    s.lo[1] > -width * 1.5 &&
    s.hi[1] < eye.hi[1] + width &&
    s.hi[2] < eye.hi[2] + width * 3;
  if (!painted.every(compact)) return;
  const contacts = new ShellContacts(mesh);
  const claimed = new Set(painted.map((s) => s.id));
  const joined = new Set([crest.id]);
  for (const id of joined)
    for (const next of contacts.neighbors(id))
      if (claimed.has(next)) joined.add(next);
  if (
    joined.size !== painted.length ||
    contacts.neighbors(crest.id).some((id) => !claimed.has(id))
  )
    return;
  const parts = [...painted];
  // Some details on the far temple carry the hull paint. Only a compact
  // ear piece above the visor, in physical contact with the helmet, belongs.
  for (const s of mesh.shells)
    if (
      !claimed.has(s.id) &&
      compact(s) &&
      s.lo[2] > eye.lo[2] &&
      s.triangles.every(
        (t) =>
          mesh.materialByTriangle[t] === M.Armor ||
          mesh.materialByTriangle[t] === M.Trim,
      ) &&
      contacts.neighbors(s.id).some((id) => claimed.has(id))
    )
      parts.push(s);
  return parts;
}

/** A closed cut can still leave the top of a raised vent floating beside
 * the helmet. Require a path through actual shell contacts to the center. */
function supportedCollar(
  body: readonly IMiniatureSurface[],
  cuts: readonly ISectionCut[],
  section: S,
  configuration: MechConfiguration,
  neck: number,
  sign: number,
) {
  const loss = segmentBodySurfaces(
    body,
    sectionSubtree(section, configuration),
    cuts,
  );
  const mesh = stripMesh(loss.surfaces, G.Upper);
  const contacts = new ShellContacts(mesh);
  const flank = (s: Shell) => (sign < 0 ? s.hi[0] < 0 : s.lo[0] > 0);
  return mesh.shells.every((s) => {
    if (s.hi[2] < neck || !flank(s)) return true;
    const chain = new Set([s.id]);
    for (const current of chain)
      for (const next of contacts.neighbors(current)) {
        if (!flank(mesh.shells[next])) return true;
        chain.add(next);
      }
    return false;
  });
}

/** Highest plane below every painted corner for this rise toward the
 * shoulder and the rear vent. The front lip stays below the chin. */
function collarHeight(mesh: IStripMesh, rise: number, rear: number) {
  let height = Infinity;
  const { positions: p, indices } = mesh;
  for (const t of mesh.protectedFaces)
    for (let i = 0; i < 3; i++) {
      const v = indices[3 * t + i] * 3;
      height = Math.min(height, p[v + 2] - rise * p[v] + rear * p[v + 1]);
    }
  return height;
}

export function registerHelmetCrown(
  body: readonly IMiniatureSurface[],
  cuts: readonly ISectionCut[],
  configuration: MechConfiguration,
  mesh = stripMesh(body, G.Upper),
  paired: readonly IRemoval[] = [],
): readonly ISectionCut[] {
  const head = cuts.find((c) => c.section === S.HEAD);
  if (
    !head?.bounds ||
    !head.clipBounds ||
    head.group !== G.Upper ||
    head.mode !== Mode.CLIP_AND_CAP
  )
    return cuts;
  const { eye, headGroup } = galleryEyes(body, G.Upper);
  if (!eye.has || headGroup !== G.Upper) return cuts;
  const parts = helmetParts(mesh, eye, head.bounds.lo[2]);
  if (!parts)
    return registerHelmetBrim(
      body,
      cuts,
      configuration,
      mesh,
      paired,
      head,
      eye,
    );
  const pad = (eye.hi[0] - eye.lo[0]) * 0.002;
  const min = (i: number) => Math.min(...parts.map((p) => p.lo[i])) - pad;
  const max = (i: number) => Math.max(...parts.map((p) => p.hi[i])) + pad;
  const neck = min(2);
  const helmet: ISectionCut = {
    section: S.HEAD,
    group: G.Upper,
    mode: Mode.REMOVE_SHELLS,
    plane: { point: [0, 0, neck], normal: [0, 0, 1] },
    bounds: { lo: [min(0), min(1), neck], hi: [max(0), max(1), max(2)] },
  };
  const check = createSectionGeometryCheck(body);
  if (!selectsExactly(body, mesh, helmet, parts) || check(helmet).length)
    return cuts;
  const upper = groupBounds(body, G.Upper);
  let result = cuts.map((c) => (c === head ? helmet : c));
  for (const [section, sign] of [
    [S.LEFT_TORSO, -1],
    [S.RIGHT_TORSO, 1],
  ] as const) {
    const index = result.findIndex((c) => c.section === section);
    const side = result[index];
    if (
      !side ||
      side.group !== G.Upper ||
      side.mode !== Mode.CLIP_AND_CAP ||
      side.plane.normal[0] !== sign
    )
      return cuts;

    // Once the raised crest has its own selector, the measured launcher
    // wall can continue through the whole chest below it. A separate
    // front-only plate would leave a recessed back wall on the lost side.
    const smaller = result.filter(
      (c) =>
        c !== side && c.section === section && c.mode === Mode.CLIP_AND_CAP,
    );
    const [plate] = smaller;
    if (
      plate &&
      (smaller.length > 1 ||
        !plate.clipBounds ||
        !plate.bounds ||
        plate.group !== side.group ||
        plate.plane.normal[0] !== sign ||
        plate.bounds.hi[2] !== head.plane.point[2] ||
        plate.bounds.lo[1] < 0 ||
        sign * plate.plane.point[0] <= 0 ||
        sign * plate.plane.point[0] >= sign * side.plane.point[0])
    )
      return cuts;
    if (plate) result = result.filter((c) => c !== plate);
    const wall = (plate ?? side).plane.point[0];
    const { lo, hi } = side.bounds ?? upper;
    // Cut down from the neck first. Starting with the vertical wall would
    // subdivide the retained crest triangles even outside the final box.
    const edge = sign < 0 ? min(0) : max(0);
    const shoulder: ISectionCut = {
      section,
      group: G.Upper,
      mode: Mode.REMOVE_SHELLS,
      plane: { point: [edge, 0, 0], normal: [sign, 0, 0] },
    };
    if (check(shoulder).length) return cuts;
    result.push(shoulder);
    // Try a flat plane first. If it strands a shoulder rim, slope it up
    // toward the lost flank and back. Preserve the painted corners in
    // either case and move the inner wall at most 5% of the visor width.
    const offsets = plate ? [0] : [0, 8, 16, 24];
    const trials = offsets.map((offset) => ({
      candidate: wall + sign * pad * offset,
      offset,
    }));
    // A rear vent on a decimated hull may need the same small clearance
    // from the mirrored wall as from the original wall.
    if (!plate) {
      for (const offset of offsets.toReversed()) {
        const candidate = mirroredChestWall(
          cuts,
          paired,
          side,
          neck,
          pad * offset,
        );
        if (candidate !== undefined) trials.unshift({ candidate, offset });
      }
      // Overlapping chest castings leave a shared bearing. Once the
      // helmet is independent, retain one and a half tube radii per side
      // for the center torso. The complete cascade must still close.
      const joined = paired.filter((r) => r.face?.centerSeam);
      if (joined.length === 2) {
        const radius = Math.min(
          ...joined.flatMap((r) => r.face!.wells!.map((w) => w.radius)),
        );
        trials.unshift({ candidate: sign * 1.5 * radius, offset: 0 });
      }
    }
    fit: for (const { candidate, offset } of trials) {
      for (const slope of [0, 0.25, 0.5]) {
        const rise = slope * sign,
          rear = slope ? 0.25 : 0;
        const ceiling = collarHeight(mesh, rise, rear) - pad;
        for (const drop of offset ? [0] : [0, 2, 5, 10]) {
          const collar = ceiling - drop * pad;
          const lower: ISectionCut = {
            ...side,
            plane: { point: [0, 0, collar], normal: [rise, -rear, -1] },
            bounds: {
              lo: [sign < 0 ? lo[0] : candidate, lo[1], lo[2]],
              hi: [sign < 0 ? candidate : hi[0], hi[1], hi[2]],
            },
            clipBounds: true,
          };
          if (check(lower).length) continue;
          result[index] = lower;
          const closed = closedCascade(body, result, lower, configuration);
          if (
            closed &&
            supportedCollar(body, result, section, configuration, neck, sign)
          )
            break fit;
          result[index] = side;
          // Lowering a closed plane would only leave more of the loose rim.
          if (closed) break;
        }
      }
    }
    if (result[index] === side) return cuts;
  }
  return result;
}
