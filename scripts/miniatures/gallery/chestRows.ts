/**
 * Two pairs of launcher shells can form a V below a removable helmet.
 * The lower pair flanks the bearing, inside the normal torso search.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { applyFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import {
  SectionCutMode as Mode,
  type ISectionCut,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { rosterStatus } from './rosters';
import type { IGalleryGeometry, IRemoval, IStripResult } from './types';

import { segmentedLip } from './launcherOutline';
import { printedInsert, printedPart } from './printedInsert';
import { pairedRemovals } from './registration';
import { distance } from './seats';
import { backs, removalShortfall, supported } from './stripCandidates';
import { launcherPlate } from './stripLaunchers';
import {
  galleryBounds,
  stripMesh,
  StripEdits,
  type IStripMesh,
} from './stripMesh';
import { closedCascade, createSectionGeometryCheck } from './verifySections';

const flanks = [L.LEFT_TORSO, L.RIGHT_TORSO];
const shortfalls = flanks.map((location) =>
  removalShortfall({ location, rear: false, openings: 10 }, 1, 2),
);
const rack = (r: IRemoval) => flanks.includes(r.location);
function banks(mesh: IStripMesh, height: number) {
  const found: IRemoval[] = [];
  const supports = new Set<number>();
  for (const { id: shell, lo, hi, triangles } of mesh.shells) {
    if (
      lo[2] < height * 0.42 ||
      hi[2] > height * 0.82 ||
      Math.max(Math.abs(hi[0]), Math.abs(lo[0])) > height * 0.22 ||
      hi[1] <= 0 ||
      triangles.some((t) => mesh.protectedFaces.has(t))
    )
      continue;
    const part = { kind: 'shell' as const, shell, lo, hi };
    if (!launcherPlate(mesh, part, 1, height, 10)) continue;
    const fit = supported(mesh, part, 1, height, true);
    const face = segmentedLip(mesh, shell, 10);
    if (!fit || fit.support === undefined || !face?.wells) return;
    supports.add(fit.support);
    const { center, width, height: h, reach } = fit;
    if (
      reach <= 0 ||
      reach > Math.min(width, h) / 4 ||
      Math.abs(face.width - width) > 0.1 * width ||
      Math.abs(face.height - h) > 0.1 * h
    )
      return;
    found.push({
      location: center[0] < 0 ? L.LEFT_TORSO : L.RIGHT_TORSO,
      rear: false,
      kind: 'shell',
      center,
      width,
      height: h,
      reach,
      openings: 10,
      removedTriangles: triangles.length,
      capTriangles: 0,
      face,
    });
  }
  if (found.length !== 4 || supports.size !== 1) return;
  return found;
}

/** Require mirrored rows on one front plane, with the inner ends of
 * the lower pair nearly touching and no launcher across the center. */
function arrangement(rows: readonly IRemoval[]) {
  if (rows.length !== 4) return;
  const sorted = rows.slice().sort((a, b) => a.center[0] - b.center[0]);
  const [a, b, c, d] = sorted;
  const w = b.width,
    tolerance = w * 0.04;
  if (
    rows.some(
      (r) =>
        r.kind !== 'shell' ||
        r.rear ||
        r.capTriangles ||
        r.openings !== 10 ||
        r.face?.wells?.length !== 10 ||
        !r.reach ||
        Math.abs(r.center[1] - a.center[1]) > tolerance ||
        Math.abs(r.reach - a.reach!) > tolerance,
    )
  )
    return;
  for (const [left, right] of [
    [a, d],
    [b, c],
  ]) {
    if (
      left.location !== L.LEFT_TORSO ||
      right.location !== L.RIGHT_TORSO ||
      distance(
        [-left.center[0], left.center[1], left.center[2]],
        right.center,
      ) > tolerance ||
      Math.abs(left.width - right.width) > tolerance ||
      Math.abs(left.height - right.height) > tolerance
    )
      return;
  }
  if (
    Math.abs(c.center[0] - b.center[0] - w) > tolerance ||
    b.height <= w ||
    a.height >= a.width ||
    b.center[0] - a.center[0] < w / 2 ||
    b.center[0] - a.center[0] > w ||
    a.center[2] - b.center[2] < w / 2 ||
    a.center[2] - b.center[2] > w
  )
    return;
  return sorted;
}

function stripRows(original: readonly IMiniatureSurface[], base: IStripResult) {
  if (!shortfalls.every((s) => base.warnings.includes(s))) return;
  const upper = base.removals.filter(rack);
  if (upper.length !== 2) return;
  const mesh = stripMesh(original, G.Upper);
  const rows = banks(mesh, galleryBounds(original).height);
  const sorted = rows && arrangement(rows);
  if (!sorted) return;
  const [a, b, c, d] = sorted;
  if (
    ![a, d].every((r) =>
      upper.some(
        (u) =>
          u.location === r.location &&
          !u.rear &&
          u.openings === r.openings &&
          u.kind === 'shell' &&
          u.removedTriangles === r.removedTriangles &&
          distance(r.center, u.center) < 1e-5,
      ),
    )
  )
    return;
  const rest = stripMesh(base.surfaces, G.Upper),
    edits = new StripEdits(rest);
  for (const r of [b, c]) {
    const part = printedPart(rest, r);
    if (!part || !edits.remove(part.triangles)) return;
  }
  const surfaces = edits.apply(base.surfaces);
  const bare = stripMesh(surfaces, G.Upper);
  if (!bare.shells.some((s) => sorted.every((r) => backs(bare, s, r)))) return;
  const removals = [...base.removals.filter((r) => !rack(r)), a, d, b, c];
  return {
    mesh,
    strip: {
      surfaces,
      removals,
      warnings: base.warnings.filter((w) => !shortfalls.includes(w)),
    },
  };
}

export function pairedChestRows(
  studio: readonly IMiniatureSurface[],
  board: readonly IMiniatureSurface[],
  stripped: { high: IStripResult; low: IStripResult },
  geometry: IGalleryGeometry,
  status: ReturnType<typeof rosterStatus>,
):
  | { high: IStripResult; low: IStripResult; faces: ReadonlySet<IRemoval> }
  | undefined {
  if (
    geometry.rigid ||
    geometry.configuration !== C.BIPED ||
    status.weapons.some((w) => w.location === L.CENTER_TORSO) ||
    flanks.some((loc) => {
      const weapons = status.weapons.filter((w) => w.location === loc);
      return (
        weapons.length !== 2 ||
        weapons.some(
          (w) => w.isRearMounted !== false || w.style !== 'missile.lrm.s2.r10',
        )
      );
    })
  )
    return;
  const high = stripRows(studio, stripped.high);
  const low = high && stripRows(board, stripped.low);
  if (!high || !low) return;
  const pairs = pairedRemovals(
    high.strip.removals.filter(rack),
    low.strip.removals.filter(rack),
  );
  if (pairs.size !== 4) return;
  for (const [a, b] of pairs) {
    const lip = b.face!;
    const fine = printedInsert(high.mesh, b, lip),
      coarse = printedInsert(low.mesh, a, lip);
    if (!fine || !coarse) return;
    const pool = new Set(a.face!.wells!);
    for (const well of lip.wells!) {
      const { x, z, radius } = well;
      const at = applyFrame(lip.frame, [x, 0, z]);
      const match = [...pool].filter(
        (w) =>
          distance(at, applyFrame(a.face!.frame, [w.x, 0, w.z])) < radius / 2 &&
          Math.abs(w.radius - radius) < radius * 0.4,
      );
      if (match.length !== 1 || !fine.open(well) || !coarse.open(well)) return;
      pool.delete(match[0]);
    }
  }
  return { high: high.strip, low: low.strip, faces: new Set(pairs.keys()) };
}

/** Below a separate helmet, the backing of the inner row can cross
 * the original arm cut. Limit the transfer to the forward plate below
 * the chin. A third of the gap between lower centers stays on the core. */
export function registerChestRows(
  body: readonly IMiniatureSurface[],
  cuts: readonly ISectionCut[],
  paired: readonly IRemoval[],
  configuration: C,
  head: ISectionCut,
): readonly ISectionCut[] {
  if (
    configuration !== C.BIPED ||
    head.mode !== Mode.REMOVE_SHELLS ||
    head.group !== G.Upper ||
    !head.bounds ||
    paired.some((r) => r.location === L.CENTER_TORSO)
  )
    return cuts;
  const racks = arrangement(paired.filter(rack));
  if (!racks) return cuts;
  const [a, b, c, d] = racks;
  const check = createSectionGeometryCheck(body);
  const result = cuts.slice();
  for (const [section, sign, bottom, top] of [
    [S.LEFT_TORSO, -1, b, a],
    [S.RIGHT_TORSO, 1, c, d],
  ] as const) {
    const walls = cuts.filter(
      (s) => s.section === section && s.mode === Mode.CLIP_AND_CAP,
    );
    const [side] = walls;
    if (
      walls.length !== 1 ||
      side.group !== G.Upper ||
      side.plane.normal[0] !== sign ||
      sign * side.plane.point[0] <= sign * bottom.center[0]
    )
      return cuts;
    const w = bottom.width;
    const outer = side.plane.point[0] + sign * w * 0.01;
    const ceiling = head.bounds.lo[2] - top.reach! / 2;
    if (ceiling <= top.center[2] + top.height / 2 || bottom.center[1] <= w / 2)
      return cuts;
    const plate: ISectionCut = {
      section,
      group: G.Upper,
      mode: Mode.CLIP_AND_CAP,
      plane: { normal: [sign, 0, 0], point: [(sign * w) / 6, 0, 0] },
      clipBounds: true,
      bounds: {
        lo: [
          sign < 0 ? outer : 0,
          bottom.center[1] - w / 2,
          bottom.center[2] - bottom.height / 2,
        ],
        hi: [sign < 0 ? 0 : outer, top.center[1] + w / 2, ceiling],
      },
    };
    if (
      check(plate).length ||
      !closedCascade(body, [...result, plate], side, configuration)
    )
      return cuts;
    result.push(plate);
  }
  return result;
}
