/**
 * Keep paired dorsal ornaments and welded roof fixtures with their own flank.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { MechConfiguration } from '@/types/unit/BattleMechInterfaces';

import { groupBounds } from '@/components/gameplay/miniatureAssets/surfaces';
import { inBounds } from '@/components/gameplay/miniatureHierarchy/bodySegmentationClip';
import { applyFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import {
  SectionCutMode as Mode,
  type ISectionCut,
  type ISectionCutBounds,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import {
  SectionId as S,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import type { IStripMesh } from './stripMesh';
import type { IRemoval } from './types';

import { joinedFlank } from './cutsGunHousing';
import { centralRadar } from './cutsRadar';
import { selectsExactly } from './cutsShell';
import { envelope } from './repairArm';
import { uprightSlices } from './shoulderContacts';
import { span } from './stripShellGeometry';
import { StripSupports } from './stripSupports';
import { closedCascade, createSectionGeometryCheck } from './verifySections';

type Body = readonly IMiniatureSurface[];
type Walls = readonly [ISectionCut, ISectionCut];

/** The banner may project behind its mast. Neither shell need be nested
 * inside the other, but they must touch and both must straddle the cut. */
function rearOrnaments(
  body: Body,
  mesh: IStripMesh,
  walls: Walls,
  paired: readonly IRemoval[],
  eye: ISectionCutBounds,
): ISectionCut[] | undefined {
  const width = eye.hi[0] - eye.lo[0];
  const groups = walls.map(({ plane }) => {
    const wall = plane.point[0];
    return mesh.shells.filter(
      (s) =>
        s.lo[0] < wall &&
        s.hi[0] > wall &&
        (wall < 0 ? s.hi[0] < eye.lo[0] : s.lo[0] > eye.hi[0]) &&
        s.hi[1] < 0 &&
        span(s, 1) > width &&
        s.lo[2] > eye.lo[2] - width &&
        s.hi[2] > eye.hi[2] + width &&
        span(s, 2) > 2 * width,
    );
  });
  if (
    !groups[0].length ||
    groups[0].length > 2 ||
    groups[0].length !== groups[1].length
  )
    return;
  const [left, right] = groups.map(envelope);
  const tolerance = width / 8;
  if (
    Math.abs(left.lo[0] + right.hi[0]) > tolerance ||
    Math.abs(left.hi[0] + right.lo[0]) > tolerance ||
    [1, 2].some(
      (i) =>
        Math.abs(left.lo[i] - right.lo[i]) > tolerance ||
        Math.abs(left.hi[i] - right.hi[i]) > tolerance,
    )
  )
    return;

  const contacts = new StripSupports(mesh);
  const result: ISectionCut[] = [];
  for (const [i, parts] of groups.entries()) {
    const bounds = i === 0 ? left : right;
    if (
      paired.some((r) => inBounds(...r.center, bounds)) ||
      parts.some((s) => s.triangles.some((t) => mesh.protectedFaces.has(t))) ||
      (parts[1] && !contacts.neighbors(parts[0].id).includes(parts[1].id)) ||
      !parts.some((s) =>
        contacts.neighbors(s.id).some((id) => {
          const support = mesh.shells[id];
          return support.lo[2] < bounds.lo[2] && support.hi[1] > 0;
        }),
      ) ||
      !contacts.accept(parts.flatMap((s) => s.triangles))
    )
      return;
    // Keep the front quarter of the selector clear of decorative rivets.
    // Removal depends on a shell's centroid, never on trimming the part.
    const { lo, hi } = bounds;
    const candidate: ISectionCut = {
      section: walls[i].section,
      group: G.Upper,
      mode: Mode.REMOVE_SHELLS,
      plane: { point: [0, 0, lo[2]], normal: [0, 0, 1] },
      bounds: { lo, hi: [hi[0], hi[1] - (hi[1] - lo[1]) / 4, hi[2]] },
    };
    if (selectsExactly(body, mesh, candidate, parts)) {
      result.push(candidate);
      continue;
    }
    // Simplification can move a trailing vane's centroid inside the
    // ornament. Keep the middle half and verify exact membership again.
    const inset: ISectionCut = {
      ...candidate,
      bounds: {
        lo: [lo[0], lo[1] + (hi[1] - lo[1]) / 4, lo[2]],
        hi: candidate.bounds!.hi,
      },
    };
    if (!selectsExactly(body, mesh, inset, parts)) return;
    result.push(inset);
  }
  return result;
}

/** A lamp opposite a welded launcher shares the torso shell. Look just
 * above the helmet for two distinct shoulders straddling their own wall.
 * The center spine must lie entirely between the two horizontal trims. */
function weldedFixtures(
  body: Body,
  mesh: IStripMesh,
  walls: Walls,
  paired: readonly IRemoval[],
  head: ISectionCut,
  width: number,
): ISectionCut[] | undefined {
  if (!head.clipBounds || !head.bounds || head.plane.normal[1] !== 1) return;
  const { lo, hi } = head.bounds;
  const base = hi[2] + width / 4;
  const elevated = paired.filter((r) => r.center[2] + r.height / 2 >= base);
  const [root] = elevated;
  if (
    elevated.length !== 1 ||
    root.rear ||
    root.kind !== 'trim' ||
    (root.location !== L.LEFT_TORSO && root.location !== L.RIGHT_TORSO) ||
    root.center[2] <= base
  )
    return;
  const fixtures = uprightSlices(mesh)(base).filter(
    (p) => p.lo[0] < lo[0] || p.hi[0] > hi[0],
  );
  if (fixtures.length !== 2) return;
  const [left, right] = fixtures.sort((a, b) => a.lo[0] - b.lo[0]);
  if (
    left.shell !== right.shell ||
    left.hi[0] >= lo[0] ||
    right.lo[0] <= hi[0] ||
    Math.abs(left.lo[0] + right.hi[0]) > width / 4 ||
    Math.abs(left.hi[0] + right.lo[0]) > width / 4 ||
    fixtures.some(
      (p, i) =>
        p.protected ||
        p.crossings < 3 ||
        p.hi[1] < base + width ||
        p.lo[0] >= walls[i].plane.point[0] ||
        p.hi[0] <= walls[i].plane.point[0],
    )
  )
    return;
  const mount = root.location === L.LEFT_TORSO ? left : right;
  const [x, y, z] = root.center;
  // uprightSlices reports [x, z, -y]. Allow only the measured lip's
  // rounding tolerance at the front face of the known trimmed weapon.
  if (
    x <= mount.lo[0] ||
    x >= mount.hi[0] ||
    z >= mount.hi[1] ||
    -y < mount.lo[2] - width / 100 ||
    -y > mount.hi[2]
  )
    return;
  const upper = groupBounds(body, G.Upper);
  // Isolate the flank before clipping at the base. Reversing these
  // planes would subdivide the retained center spine on a welded hull.
  return walls.map(({ section, plane }, i) => ({
    section,
    group: G.Upper,
    mode: Mode.CLIP_AND_CAP,
    clipBounds: true,
    plane: { point: [i === 0 ? lo[0] : hi[0], 0, base], normal: plane.normal },
    bounds: {
      lo: [upper.lo[0], upper.lo[1], base],
      hi: upper.hi,
    },
  }));
}

/** On a centered head launcher, narrow rear vents can break free on
 * both sides of the firing deck. Approach only halfway to the head box,
 * and require both severed flanks to regain support from the visor. */
function clearRearVents(
  body: Body,
  cuts: readonly ISectionCut[],
  walls: Walls,
  head: ISectionCut,
  paired: readonly IRemoval[],
  configuration: MechConfiguration,
): readonly ISectionCut[] {
  const launcher = paired.find((r) => r.location === L.HEAD && r.openings);
  if (
    !launcher?.face ||
    !head.clipBounds ||
    !head.bounds ||
    launcher.rear ||
    launcher.face.wells?.length !== launcher.openings ||
    !inBounds(...launcher.center, head.bounds) ||
    paired.some(
      (r) =>
        r !== launcher &&
        r.location !== L.LEFT_ARM &&
        r.location !== L.RIGHT_ARM,
    )
  )
    return cuts;
  const check = createSectionGeometryCheck(body);
  const rim = launcher.face.outline.map(([x, z]) =>
    applyFrame(launcher.face!.frame, [x, 0, z]),
  );
  const clearance = launcher.height * 0.75;
  const floor = Math.min(...rim.map((p) => p[2])) - clearance;
  const { lo, hi } = groupBounds(body, G.Upper);
  if (floor <= head.bounds.lo[2]) return cuts;
  const adjusted = new Map<ISectionCut, ISectionCut>();
  const caps: ISectionCut[] = [];
  for (const [i, wall] of walls.entries()) {
    const sign = wall.plane.normal[0];
    const limit = sign * (i ? head.bounds.hi[0] : head.bounds.lo[0]);
    const outside = sign * wall.plane.point[0];
    const omitted = sectionSubtree(wall.section, configuration);
    const side = cuts.filter((c) => omitted.includes(c.section));
    if (
      wall.bounds ||
      limit <= 0 ||
      outside <= limit ||
      sign * launcher.center[0] + launcher.width / 2 <= outside ||
      side.length !== 2 ||
      !side.some((c) => c.mode === Mode.REMOVE_SHELLS && c.group === G.Upper) ||
      joinedFlank(body, side, sign)
    )
      return cuts;
    // Leave a shelf below the lowest tube. A single plane would shave
    // the backing off the projecting ends of the surviving head battery.
    const next: ISectionCut = {
      ...wall,
      plane: {
        point: [(sign * (limit + outside)) / 2, 0, 0],
        normal: wall.plane.normal,
      },
      bounds: { lo, hi: [hi[0], hi[1], floor] },
      clipBounds: true,
    };
    const tip = Math.max(...rim.map((p) => sign * p[0])) + clearance;
    const cap: ISectionCut = {
      ...wall,
      plane: { point: [sign * tip, 0, 0], normal: wall.plane.normal },
    };
    const candidate = [...side.map((c) => (c === wall ? next : c)), cap];
    if (
      check(next).length ||
      check(cap).length ||
      !closedCascade(body, candidate, next, configuration) ||
      !joinedFlank(body, candidate, sign)
    )
      return cuts;
    adjusted.set(wall, next);
    caps.push(cap);
  }
  return [...cuts.map((c) => adjusted.get(c) ?? c), ...caps];
}

export function registerRoofAttachments(
  body: Body,
  cuts: readonly ISectionCut[],
  paired: readonly IRemoval[],
  configuration: MechConfiguration,
  mesh: IStripMesh,
  eye: ISectionCutBounds,
  head: ISectionCut,
): readonly ISectionCut[] {
  const walls = cuts.filter(
    (c) => c.section === S.LEFT_TORSO || c.section === S.RIGHT_TORSO,
  );
  if (
    walls.length !== 2 ||
    walls[0].section !== S.LEFT_TORSO ||
    walls[1].section !== S.RIGHT_TORSO ||
    walls.some(
      (w, i) =>
        w.group !== G.Upper ||
        w.mode !== Mode.CLIP_AND_CAP ||
        w.plane.normal[0] !== (i === 0 ? -1 : 1),
    )
  )
    return cuts;
  const sides: Walls = [walls[0], walls[1]];
  const radar = centralRadar(
    body,
    cuts,
    paired,
    configuration,
    mesh,
    eye,
    head,
  );
  if (radar) return radar;
  const additions =
    rearOrnaments(body, mesh, sides, paired, eye) ??
    weldedFixtures(body, mesh, sides, paired, head, eye.hi[0] - eye.lo[0]);
  if (!additions)
    return clearRearVents(body, cuts, sides, head, paired, configuration);
  const combined = [...cuts, ...additions];
  const check = createSectionGeometryCheck(body);
  return additions.every(
    (c) => !check(c).length && closedCascade(body, combined, c, configuration),
  )
    ? combined
    : cuts;
}
