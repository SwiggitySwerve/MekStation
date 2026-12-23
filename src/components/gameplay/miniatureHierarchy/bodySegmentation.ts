/**
 * Pure, browser-safe (zero Node, zero Three.js) anatomical section
 * segmentation and cross-section capping on real artist miniature meshes.
 * @spec openspec/changes/artist-model-hotswap-no-procedural-fallback/specs/unit-sprite-system/spec.md
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { MechPartGroup } from '@/components/gameplay/tabletop/mechKitParts';

import type { IMiniatureSurface } from '../miniatureAssets/format';
import type { IClipResult } from './boundedClip';
import type { FrameVec3 } from './frames';

import { groupBounds } from '../miniatureAssets/surfaces';
import {
  applyClipAndCapCut,
  inBounds,
  releaseCutMemory,
  signedDist,
} from './bodySegmentationClip';
import { leaveScraps } from './cutScraps';
import {
  SectionCutMode,
  type ISectionCut,
  type ISectionCutBounds,
} from './hardpoints';
import { keepTriangles, shellsOf } from './meshShells';
import { planeFrame } from './planarClip';
import { SectionId } from './sectionHierarchy';

export interface ISegmentationResult {
  readonly surfaces: readonly IMiniatureSurface[];
  /** Of the cuts themselves, before scraps are put back without their caps. */
  readonly removedTriangles: number;
  readonly capTriangles: number;
}

// The enum orders parents before their descendants across all body layouts.
const SECTION_ORDER: ReadonlyMap<SectionId, number> = new Map(
  Object.values(SectionId).map((id, index) => [id, index]),
);

const clipCut = (
  section: SectionId,
  group: MechPartGroup,
  point: FrameVec3,
  normal: FrameVec3,
  bounds?: ISectionCutBounds,
): ISectionCut => ({
  section,
  group,
  mode: SectionCutMode.CLIP_AND_CAP,
  plane: { point, normal },
  ...(bounds ? { bounds } : {}),
});

/** Deterministic fallback cuts derived from lower/upper surface AABBs for
 * gallery biped prints that lack calibrated sectionCuts. */
export function defaultBipedSectionCuts(
  surfaces: readonly IMiniatureSurface[],
): readonly ISectionCut[] {
  const cuts: ISectionCut[] = [];
  const u = groupBounds(surfaces, MechPartGroup.Upper);
  const l = groupBounds(surfaces, MechPartGroup.Lower);

  if (u.has) {
    const [x0, y0, z0] = u.lo;
    const [x1, y1, z1] = u.hi;
    const w = Math.max(1e-3, x1 - x0);
    const h = Math.max(1e-3, z1 - z0);
    const cx = (x0 + x1) / 2;
    const lb: ISectionCutBounds = {
      lo: [x0 - 1, y0 - 1, z0 - 1],
      hi: [cx - w * 0.26, y1 + 1, z1 + 1],
    };
    const rb: ISectionCutBounds = {
      lo: [cx + w * 0.26, y0 - 1, z0 - 1],
      hi: [x1 + 1, y1 + 1, z1 + 1],
    };
    const G = MechPartGroup.Upper;
    cuts.push(
      clipCut(SectionId.HEAD, G, [cx, 0, z0 + h * 0.78], [0, 0, 1], {
        lo: [cx - w * 0.24, y0 - 1, z0 + h * 0.72],
        hi: [cx + w * 0.24, y1 + 1, z1 + 1],
      }),
      clipCut(SectionId.LEFT_TORSO, G, [cx - w * 0.16, 0, 0], [-1, 0, 0]),
      clipCut(SectionId.RIGHT_TORSO, G, [cx + w * 0.16, 0, 0], [1, 0, 0]),
      clipCut(SectionId.LEFT_UPPER_ARM, G, [cx - w * 0.3, 0, 0], [-1, 0, 0]),
      clipCut(SectionId.RIGHT_UPPER_ARM, G, [cx + w * 0.3, 0, 0], [1, 0, 0]),
      clipCut(
        SectionId.LEFT_FOREARM,
        G,
        [cx - w * 0.3, 0, z0 + h * 0.48],
        [0, 0, -1],
        lb,
      ),
      clipCut(
        SectionId.RIGHT_FOREARM,
        G,
        [cx + w * 0.3, 0, z0 + h * 0.48],
        [0, 0, -1],
        rb,
      ),
      clipCut(
        SectionId.LEFT_HAND,
        G,
        [cx - w * 0.3, 0, z0 + h * 0.22],
        [0, 0, -1],
        lb,
      ),
      clipCut(
        SectionId.RIGHT_HAND,
        G,
        [cx + w * 0.3, 0, z0 + h * 0.22],
        [0, 0, -1],
        rb,
      ),
    );
  }
  if (l.has) {
    const [x0, y0, z0] = l.lo;
    const [x1, y1, z1] = l.hi;
    const w = Math.max(1e-3, x1 - x0);
    const h = Math.max(1e-3, z1 - z0);
    const cx = (x0 + x1) / 2;
    const lb: ISectionCutBounds = {
      lo: [x0 - 1, y0 - 1, z0 - 1],
      hi: [cx, y1 + 1, z1 + 1],
    };
    const rb: ISectionCutBounds = {
      lo: [cx, y0 - 1, z0 - 1],
      hi: [x1 + 1, y1 + 1, z1 + 1],
    };
    const G = MechPartGroup.Lower;
    cuts.push(
      clipCut(SectionId.LEFT_THIGH, G, [cx - w * 0.16, 0, 0], [-1, 0, 0]),
      clipCut(SectionId.RIGHT_THIGH, G, [cx + w * 0.16, 0, 0], [1, 0, 0]),
      clipCut(SectionId.LEFT_SHIN, G, [cx, 0, z0 + h * 0.56], [0, 0, -1], lb),
      clipCut(SectionId.RIGHT_SHIN, G, [cx, 0, z0 + h * 0.56], [0, 0, -1], rb),
      clipCut(SectionId.LEFT_FOOT, G, [cx, 0, z0 + h * 0.16], [0, 0, -1], lb),
      clipCut(SectionId.RIGHT_FOOT, G, [cx, 0, z0 + h * 0.16], [0, 0, -1], rb),
    );
  }
  return cuts;
}

function applyRemoveShellsCut(
  surfaces: readonly IMiniatureSurface[],
  cut: ISectionCut,
): {
  readonly surfaces: IMiniatureSurface[];
  readonly removedTriangles: number;
} {
  const frame = planeFrame(cut.plane.point, cut.plane.normal);
  const targets = surfaces
    .map((s, i) => (s.group === cut.group && s.indices.length > 0 ? i : -1))
    .filter((i) => i >= 0);
  if (targets.length === 0)
    return { surfaces: [...surfaces], removedTriangles: 0 };

  const { shells } = shellsOf(targets.map((i) => surfaces[i]));
  const stats = new Map<number, [number, number, number, number]>();
  targets.forEach((sIdx, t) => {
    const s = surfaces[sIdx];
    for (let i = 0; i < s.indices.length; i += 3) {
      const [a, b, c] = [s.indices[i], s.indices[i + 1], s.indices[i + 2]];
      const root = shells[t][i / 3];
      let st = stats.get(root);
      if (!st) {
        st = [0, 0, 0, 0];
        stats.set(root, st);
      }
      for (let d = 0; d < 3; d++) {
        st[d] +=
          (s.positions[3 * a + d] +
            s.positions[3 * b + d] +
            s.positions[3 * c + d]) /
          3;
      }
      st[3]++;
    }
  });

  const removedShells = new Set<number>();
  for (const [root, [sx, sy, sz, n]] of stats) {
    const [cx, cy, cz] = [sx / n, sy / n, sz / n];
    if (
      signedDist(cx, cy, cz, frame) > 0 &&
      (!cut.bounds || inBounds(cx, cy, cz, cut.bounds))
    ) {
      removedShells.add(root);
    }
  }
  if (removedShells.size === 0)
    return { surfaces: [...surfaces], removedTriangles: 0 };

  let removedTriangles = 0;
  const targetSlot = new Map(targets.map((sIdx, t) => [sIdx, t]));
  const out: IMiniatureSurface[] = [];

  for (let sIdx = 0; sIdx < surfaces.length; sIdx++) {
    const s = surfaces[sIdx];
    const slot = targetSlot.get(sIdx);
    if (slot === undefined) {
      out.push(s);
      continue;
    }
    const rest = keepTriangles(s, (t) => !removedShells.has(shells[slot][t]));
    removedTriangles += (s.indices.length - rest.indices.length) / 3;
    if (rest.indices.length > 0) out.push(rest);
  }
  return { surfaces: out, removedTriangles };
}

/** Take one section off the surfaces, with the repair or without it. */
export function applySectionCut(
  surfaces: readonly IMiniatureSurface[],
  cut: ISectionCut,
  repair = false,
): IClipResult {
  return cut.mode === SectionCutMode.REMOVE_SHELLS
    ? { ...applyRemoveShellsCut(surfaces, cut), capTriangles: 0 }
    : applyClipAndCapCut(surfaces, cut, repair);
}

export interface ISegmentationOptions {
  /** Close an outline that a plane without box walls leaves open, but not that
   * of a thin scrap. The game asks for this, because it cuts most prints with
   * guessed planes. Gallery tools must not: they look for planes that close
   * without help, and a plane that does gives the same result either way. */
  readonly repair?: boolean;
  /** Sections whose cut is left as it is all the same. */
  readonly unrepaired?: readonly SectionId[];
}

/** Segments real artist mesh surfaces for the given omitted SectionIds.
 * Preserves exact reference identity on `surfaces` when `omitted` is empty.
 * Offline tools can pass their own `applyCut`, to keep steps they repeat. */
export function segmentBodySurfaces(
  surfaces: readonly IMiniatureSurface[],
  omitted: readonly SectionId[],
  cuts?: readonly ISectionCut[],
  { repair, unrepaired }: ISegmentationOptions = {},
  applyCut: typeof applySectionCut = applySectionCut,
): ISegmentationResult {
  if (omitted.length === 0)
    return { surfaces, removedTriangles: 0, capTriangles: 0 };

  const omittedSet = new Set(omitted);
  const sourceCuts =
    cuts && cuts.length > 0 ? cuts : defaultBipedSectionCuts(surfaces);
  const matching = sourceCuts.filter((cut) => omittedSet.has(cut.section));
  if (matching.length === 0)
    return { surfaces, removedTriangles: 0, capTriangles: 0 };

  const ordered = matching.slice().sort((a, b) => {
    const dm =
      (a.mode === SectionCutMode.REMOVE_SHELLS ? 0 : 1) -
      (b.mode === SectionCutMode.REMOVE_SHELLS ? 0 : 1);
    return dm !== 0
      ? dm
      : (SECTION_ORDER.get(a.section) ?? 0) -
          (SECTION_ORDER.get(b.section) ?? 0);
  });

  let current: readonly IMiniatureSurface[] = surfaces;
  let removedTriangles = 0;
  let capTriangles = 0;
  for (const cut of ordered) {
    const repaired = repair && !unrepaired?.includes(cut.section);
    const step = applyCut(current, cut, repaired);
    const alone =
      step.plain && current !== surfaces ? applyCut(surfaces, cut, true) : step;
    current = leaveScraps(current, step, cut, alone);
    removedTriangles += step.removedTriangles;
    capTriangles += step.capTriangles;
  }
  releaseCutMemory();
  return { surfaces: current, removedTriangles, capTriangles };
}
