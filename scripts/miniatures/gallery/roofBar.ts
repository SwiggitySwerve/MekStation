/**
 * A transverse roof bar spans the shoulders but rests on the center mast.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import { inBounds } from '@/components/gameplay/miniatureHierarchy/bodySegmentationClip';
import {
  SectionCutMode as Mode,
  type ISectionCut,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import type { IRemoval } from './types';

import { selectsExactly } from './cutsShell';
import { stripMesh, type IStripMesh } from './stripMesh';
import { ShellContacts } from './stripSupports';
import { closedCascade, createSectionGeometryCheck } from './verifySections';

type Shell = IStripMesh['shells'][number];

function locateRoof(
  mesh: IStripMesh,
  cuts: readonly ISectionCut[],
  paired: readonly IRemoval[],
) {
  const index = cuts.findIndex((c) => c.section === S.HEAD),
    head = cuts[index];
  const lens = paired.find((r) => r.location === L.HEAD && !r.rear && r.axis);
  if (
    !head?.bounds ||
    !head.clipBounds ||
    head.group !== G.Upper ||
    head.plane.normal[2] !== 1 ||
    !lens ||
    lens.center[1] >= 0 ||
    lens.center[2] <= head.plane.point[2]
  )
    return;
  const { lo, hi } = head.bounds;
  const bars = mesh.shells.filter(
    (p) =>
      p.lo[0] < lo[0] &&
      p.hi[0] > hi[0] &&
      p.lo[2] > head.plane.point[2] &&
      p.hi[1] < lens.center[1] - lens.width,
  );
  if (bars.length !== 1) return;
  const [bar] = bars;
  return { index, head, lo, hi, bar, clear: (bar.hi[1] + lens.center[1]) / 2 };
}

/** The bar rests on the spine, while its forward optic projects into
 * the head lane. A narrow vertical cut alone severs both ends. */
export function holdRoofBar(
  body: readonly IMiniatureSurface[],
  mesh: IStripMesh,
  cuts: ISectionCut[],
  paired: readonly IRemoval[],
): number | undefined {
  const roof = locateRoof(mesh, cuts, paired);
  if (!roof) return;
  const { index, head, lo, hi, bar, clear } = roof;
  const trial: ISectionCut = {
    ...head,
    bounds: { lo: [lo[0], clear, lo[2]], hi },
  };
  if (createSectionGeometryCheck(body)(trial).length) return;
  const after = stripMesh(
    segmentBodySurfaces(body, [S.HEAD], [trial]).surfaces,
    G.Upper,
  );
  // Bounded clipping can subdivide a retained face at either side wall.
  // Require a single shell spanning both ends, still touching the spine.
  const kept = after.shells.filter((p) =>
    bar.lo.every((v, i) => p.lo[i] === v && p.hi[i] === bar.hi[i]),
  );
  if (
    kept.length !== 1 ||
    !new ShellContacts(after)
      .neighbors(kept[0].id)
      .some((i) => after.shells[i].lo[2] < lo[2])
  )
    return;
  cuts[index] = trial;
  return bar.lo[2];
}

/** A flank loss should not change the intact armor used to fit rear
 * weapons. Apply these masks after the sockets have been measured. */
export function registerRoofBarFlanks(
  body: readonly IMiniatureSurface[],
  mesh: IStripMesh,
  cuts: readonly ISectionCut[],
  paired: readonly IRemoval[],
): readonly ISectionCut[] | undefined {
  const roof = locateRoof(mesh, cuts, paired);
  // Only a bar already registered to the optic and checked for a spine
  // contact on head loss has this exact clearance.
  if (!roof || roof.lo[1] !== roof.clear) return;
  const { index, head, lo, hi, bar } = roof;
  const links = new ShellContacts(mesh);
  const result = cuts.slice();
  const walls: ISectionCut[] = [];
  let left = lo[0],
    right = hi[0];
  for (const id of [S.LEFT_TORSO, S.RIGHT_TORSO]) {
    const i = cuts.findIndex((c) => c.section === id);
    if (i < 0 || cuts[i].plane.normal[0] !== (id === S.LEFT_TORSO ? -1 : 1))
      return;
    const flank = flankUnderBar(body, mesh, links, paired, bar, cuts[i]);
    if (!flank) return;
    const [cap, fixture] = flank;
    result[i] = cap;
    walls.push(cap);
    if (!fixture?.bounds) continue;
    // The inboard edge of a separate lamp can intrude into the old
    // head selector. Stop at its base without shaving that edge off.
    if (id === S.LEFT_TORSO) left = Math.max(left, fixture.bounds.hi[0]);
    else right = Math.min(right, fixture.bounds.lo[0]);
    result.push(fixture);
  }
  if (left !== lo[0] || right !== hi[0]) {
    const trial: ISectionCut = {
      ...head,
      bounds: { lo: [left, lo[1], lo[2]], hi: [right, hi[1], hi[2]] },
    };
    if (createSectionGeometryCheck(body)(trial).length) return;
    result[index] = trial;
  }
  if (walls.every((wall) => closedCascade(body, result, wall))) return result;
}

/** A tilted bar can sit lower than the armor on the opposite side. Measure
 * the gap on this side only, including long edges that cross the wall. */
function flankHeight(mesh: IStripMesh, shell: Shell, wall: ISectionCut) {
  const { positions: p, indices } = mesh;
  const x = wall.plane.point[0],
    sign = wall.plane.normal[0];
  let bottom = Infinity,
    top = -Infinity;
  const include = (z: number) => {
    bottom = Math.min(bottom, z);
    top = Math.max(top, z);
  };
  for (const face of shell.triangles) {
    for (let i = 0; i < 3; i++) {
      const a = 3 * indices[3 * face + i];
      const b = 3 * indices[3 * face + ((i + 1) % 3)];
      const da = sign * (p[a] - x),
        db = sign * (p[b] - x);
      if (da > 0) include(p[a + 2]);
      if (da > 0 !== db > 0)
        include(p[a + 2] + ((p[b + 2] - p[a + 2]) * da) / (da - db));
    }
  }
  return { bottom, top };
}

/** Stop the torso cut in clear air above the shoulder. A separate fixture
 * reaching into the gap leaves whole with its flank, ahead of the bar. */
function flankUnderBar(
  body: readonly IMiniatureSurface[],
  mesh: IStripMesh,
  links: ShellContacts,
  paired: readonly IRemoval[],
  bar: Shell,
  wall: ISectionCut,
): ISectionCut[] | undefined {
  if (!wall.bounds || !wall.clipBounds || wall.mode !== Mode.CLIP_AND_CAP)
    return;
  const { lo, hi } = wall.bounds;
  const { bottom } = flankHeight(mesh, bar, wall);
  if (!Number.isFinite(bottom) || bottom > hi[2]) return;
  const sign = wall.plane.normal[0];
  const extras: ISectionCut[] = [];
  let peak = -Infinity;
  for (const shell of mesh.shells) {
    if (shell === bar) continue;
    const { top } = flankHeight(mesh, shell, wall);
    if (top < bottom) {
      peak = Math.max(peak, top);
      continue;
    }
    const support = links.neighbors(shell.id);
    if (
      extras.length ||
      shell.lo[1] <= bar.hi[1] ||
      sign * (sign < 0 ? shell.hi[0] : shell.lo[0]) <= 0 ||
      shell.triangles.some((t) => mesh.protectedFaces.has(t)) ||
      paired.some((r) => inBounds(...r.center, shell)) ||
      support.length !== 1 ||
      !links.neighbors(bar.id).includes(support[0])
    )
      return;
    const extra: ISectionCut = {
      group: wall.group,
      section: wall.section,
      mode: Mode.REMOVE_SHELLS,
      bounds: { lo: shell.lo, hi: shell.hi },
      plane: { point: [0, 0, shell.lo[2]], normal: [0, 0, 1] },
    };
    if (!selectsExactly(body, mesh, extra, [shell])) return;
    extras.push(extra);
  }
  if (peak <= lo[2]) return;
  const cap: ISectionCut = {
    ...wall,
    bounds: { lo, hi: [hi[0], hi[1], (peak + bottom) / 2] },
  };
  const check = createSectionGeometryCheck(body);
  const trial = [cap, ...extras];
  if (trial.every((c) => !check(c).length)) return trial;
}
