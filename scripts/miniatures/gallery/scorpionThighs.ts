/**
 * The Scorpion's four legs rise above its roof before turning down to the
 * feet. Follow each welded leg out of its own corner of the hull.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { FrameVec3 } from '@/components/gameplay/miniatureHierarchy/frames';

import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import { inBounds } from '@/components/gameplay/miniatureHierarchy/bodySegmentationClip';
import {
  SectionCutMode,
  type ISectionCut,
  type ISectionCutPlane,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import {
  sectionSubtree,
  SectionId as S,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';

import { retainsStump } from './cutsNested';
import { sliceHardware } from './stripCandidates';
import { stripMesh, type IStripMesh } from './stripMesh';
import { createSectionGeometryCheck } from './verifySections';

interface ILevel {
  readonly surfaces: readonly IMiniatureSurface[];
  readonly mesh: IStripMesh;
  readonly cuts: readonly ISectionCut[];
}

export interface IScorpionThighPlan {
  readonly scorpionThighs?: ReadonlyMap<S, ISectionCut>;
}

/** Sampling the raised knees as new gun mounts would move the two
 * rear sockets. Replace the old thigh planes only for section loss. */
export function applyScorpionThighs(
  cuts: readonly ISectionCut[],
  plan?: IScorpionThighPlan,
): readonly ISectionCut[] {
  const thighs = plan?.scorpionThighs;
  return thighs ? cuts.map((c) => thighs.get(c.section) ?? c) : cuts;
}

function isolate(
  { surfaces, mesh, cuts }: ILevel,
  section: S,
  plane: ISectionCutPlane,
): ISectionCut | undefined {
  const chain = sectionSubtree(section);
  const [leg, ...duplicates] = cuts.filter((c) => c.section === section);
  const below = cuts.filter(
    (c) => c.section !== section && chain.includes(c.section),
  );
  if (
    !leg?.bounds ||
    duplicates.length ||
    below.length !== 2 ||
    !leg.clipBounds ||
    leg.mode !== SectionCutMode.CLIP_AND_CAP ||
    leg.group !== G.Lower ||
    leg.plane.normal[2] !== -1 ||
    mesh.shells.length !== 1
  )
    return;
  const { point, normal } = plane;
  const project = (x: number, y: number) => x * normal[0] + y * normal[1];
  const depth = project(point[0], point[1]);
  // sliceHardware partitions the vertices beyond its Y coordinate.
  // Keep the two original plan coordinates for the exact XY envelope.
  const source = mesh.positions;
  const positions = new Float32Array(source.length);
  let reach = -Infinity;
  for (let i = 0; i < source.length; i += 3) {
    const x = source[i],
      y = source[i + 1],
      z = source[i + 2];
    positions[i] = x;
    positions[i + 1] = project(x, y);
    positions[i + 2] = y;
    if (z < leg.plane.point[2] && inBounds(x, y, z, leg.bounds))
      reach = Math.max(reach, positions[i + 1]);
  }
  if (!(reach > depth)) return;
  const parts = sliceHardware(
    { ...mesh, positions },
    depth,
    1,
    new Uint8Array([1]),
  );
  const [legPart, ...other] = parts.filter((p) => p.hi[1] >= reach);
  if (!legPart || other.length || legPart.protected || legPart.crossings < 3)
    return;
  // Stop the box halfway across the measured gap to the nearest
  // neighbor, keeping both the nose and side armor on the chassis.
  const { lo, hi } = legPart;
  let gap = depth / 8;
  for (const p of parts)
    if (p !== legPart)
      gap = Math.min(
        gap,
        Math.max(
          lo[0] - p.hi[0],
          lo[2] - p.hi[2],
          p.lo[0] - hi[0],
          p.lo[2] - hi[2],
        ),
      );
  if (gap <= 0) return;
  const margin = gap / 2;
  const a = leg.bounds.lo,
    b = leg.bounds.hi;
  const cut: ISectionCut = {
    ...leg,
    plane,
    bounds: {
      lo: [
        Math.max(a[0], lo[0] - margin),
        Math.max(a[1], lo[2] - margin),
        a[2],
      ],
      hi: [
        Math.min(b[0], hi[0] + margin),
        Math.min(b[1], hi[2] + margin),
        b[2],
      ],
    },
  };
  if (
    createSectionGeometryCheck(surfaces)(cut).length ||
    !retainsStump(surfaces, cut, below)
  )
    return;
  const stump = segmentBodySurfaces(surfaces, [section], [cut]);
  if (stripMesh(stump.surfaces, G.Lower).shells.length === 1) return cut;
}

export function pairedScorpionThighs(
  studio: ILevel,
  board: ILevel,
):
  | {
      readonly studio: ReadonlyMap<S, ISectionCut>;
      readonly board: ReadonlyMap<S, ISectionCut>;
    }
  | undefined {
  const high = new Map<S, ISectionCut>(),
    low = new Map<S, ISectionCut>();
  for (const [section, x, y] of [
    [S.FRONT_LEFT_THIGH, -1, 1],
    [S.FRONT_RIGHT_THIGH, 1, 1],
    [S.REAR_LEFT_THIGH, -1, -1],
    [S.REAR_RIGHT_THIGH, 1, -1],
  ] as const) {
    const corner = ({ cuts }: ILevel) =>
      cuts.find(
        (c) =>
          c.section === (x < 0 ? S.LEFT_TORSO : S.RIGHT_TORSO) &&
          c.plane.normal[0] === x,
      )?.bounds;
    const a = corner(studio),
      b = corner(board);
    if (!a || !b) return;
    const u = x < 0 ? Math.min(a.lo[0], b.lo[0]) : Math.max(a.hi[0], b.hi[0]);
    const v = y < 0 ? Math.min(a.lo[1], b.lo[1]) : Math.max(a.hi[1], b.hi[1]);
    if (x * u <= 0 || y * v <= 0) return;
    const normal: FrameVec3 = [x * Math.SQRT1_2, y * Math.SQRT1_2, 0];
    // A cut tangent to a raised knee can split the cap. Retry one
    // twenty-fourth of the way toward the center along the diagonal.
    const inset = (x * u + y * v) / 48;
    for (const shift of [0, inset]) {
      const plane: ISectionCutPlane = {
        normal,
        point: [u - x * shift, v - y * shift, 0],
      };
      const first = isolate(studio, section, plane);
      const second = first && isolate(board, section, plane);
      if (!first || !second) continue;
      high.set(section, first);
      low.set(section, second);
      break;
    }
    if (!high.has(section)) return;
  }
  return { studio: high, board: low };
}
