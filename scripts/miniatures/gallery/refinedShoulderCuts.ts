/**
 * A vertical shoulder cut can leave part of a bent elbow or a loose strip
 * of the wrist. Follow the hanging part below the joint without moving
 * the original shoulder wall or its torso weapon contacts.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import {
  SectionCutMode,
  type ISectionCut,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import {
  sectionSubtree,
  SectionId as S,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';

import { jumpContours } from './jumpCuts';
import { sliceHardware } from './stripCandidates';
import { galleryBounds, stripMesh, type IStripMesh } from './stripMesh';
import { closedCascade, createSectionGeometryCheck } from './verifySections';

// Transverse sections in the visible gap immediately below the shoulder
// casting, as a fraction of each print's full height.
const joints = new Map([
  ['warhammer-primitive', 0.635],
  ['archer-primitive', 0.68],
  ['thunderbolt-primitive', 0.68],
]);

/** The slice kernel follows connected vertices and includes intersections
 * with the section plane. Project the outer arm to positive X. A shear
 * measures the same connected piece along an inclined inside edge. */
function below(mesh: IStripMesh, z: number, sign: number, slope: number) {
  const p = mesh.positions;
  const positions = new Float32Array(p.length);
  for (let i = 0; i < p.length; i += 3) {
    positions[i] = sign * p[i] + slope * (p[i + 2] - z);
    positions[i + 1] = p[i + 2];
    positions[i + 2] = p[i + 1];
  }
  return sliceHardware(
    { ...mesh, positions },
    -z,
    -1,
    new Uint8Array(mesh.shells.length).fill(1),
  );
}

function hangingElbow(
  mesh: IStripMesh,
  bounds: ReturnType<typeof galleryBounds>,
  z: number,
  wall: ISectionCut,
): ISectionCut | undefined {
  const {
    upper: { lo, hi },
    height,
  } = bounds;
  const sign = wall.plane.normal[0];
  const edge = sign * wall.plane.point[0];
  const sections = below(mesh, z, sign, 0);
  const hanging = (p: (typeof sections)[number]) =>
    p.lo[0] > 0 &&
    p.hi[0] > edge &&
    p.crossings > 0 &&
    z - p.lo[1] > height * 0.12;
  const parts = sections.filter(hanging);
  const [limb] = parts;
  if (parts.length !== 1 || limb.protected || limb.lo[0] >= edge) return;
  const trunk = sections.find(
    (p) => p.shell === limb.shell && p.lo[0] < 0 && p.hi[0] > 0,
  );
  if (!trunk) return;
  const inside = limb.lo[0] - height * 0.0016;
  // The Archer elbow overlaps the lower belt in front view. Tip the
  // inside plane away from that belt and measure the elbow again.
  const slope = trunk.hi[0] >= inside ? 0.16 : 0;
  let intercept = inside;
  if (slope) {
    const inclined = below(mesh, z, sign, slope).filter(hanging);
    if (inclined.length !== 1 || inclined[0].shell !== limb.shell) return;
    intercept = inclined[0].lo[0] - height * 0.0006;
  }
  const length = Math.hypot(1, slope);
  return {
    section: wall.section,
    group: G.Upper,
    mode: SectionCutMode.CLIP_AND_CAP,
    plane: {
      point: [sign * intercept, 0, z],
      normal: [sign / length, 0, slope / length],
    },
    clipBounds: true,
    bounds: {
      lo: [sign > 0 ? inside : lo[0], lo[1], lo[2]],
      hi: [sign < 0 ? -inside : hi[0], hi[1], z],
    },
  };
}

/** On the Dervish the two shoulder plates and the chest are distinct
 * contours above the axles. Cut each axle halfway across its visible gap. */
function shoulderPlate(
  rims: ReturnType<typeof jumpContours>,
  bounds: ReturnType<typeof galleryBounds>,
  wall: ISectionCut,
): ISectionCut | undefined {
  const [left, chest, right] = rims;
  if (
    rims.length !== 3 ||
    left.max.x >= chest.min.x ||
    right.min.x <= chest.max.x ||
    chest.min.x >= 0 ||
    chest.max.x <= 0
  )
    return;
  const sign = wall.plane.normal[0];
  const plate = sign < 0 ? left : right;
  const old = wall.plane.point[0];
  if (!(plate.min.x < old && old < plate.max.x)) return;
  const x =
    sign < 0 ? (left.max.x + chest.min.x) / 2 : (right.min.x + chest.max.x) / 2;
  const {
    upper: { lo, hi },
    floor,
    height,
  } = bounds;
  // The hip crowns extend beyond the axle. A 1:4 incline through the
  // gap beneath the elbow leaves the waist and its original rim intact.
  // The box gives the axle a vertical face above that incline.
  const length = Math.hypot(4, 1);
  return {
    section: wall.section,
    group: G.Upper,
    mode: SectionCutMode.CLIP_AND_CAP,
    plane: {
      point: [x, 0, floor + height * 0.72],
      normal: [(4 * sign) / length, 0, 1 / length],
    },
    clipBounds: true,
    bounds:
      sign < 0 ? { lo, hi: [x, hi[1], hi[2]] } : { lo: [x, lo[1], lo[2]], hi },
  };
}

export function refinedShoulderCuts(
  modelId: string,
  surfaces: readonly IMiniatureSurface[],
  cuts: readonly ISectionCut[],
): readonly ISectionCut[] {
  const dervish = modelId === 'dervish-dv-6m';
  const fraction = dervish ? 0.87 : joints.get(modelId);
  if (!fraction) return cuts;
  const bounds = galleryBounds(surfaces);
  const { lo, hi } = bounds.upper;
  const z = bounds.floor + bounds.height * fraction;
  if (!(lo[2] < z && z < hi[2])) return cuts;
  const mesh = stripMesh(surfaces, G.Upper);
  const rims = dervish
    ? jumpContours(mesh, z).sort((a, b) => a.min.x - b.min.x)
    : undefined;
  const check = createSectionGeometryCheck(surfaces);
  const result = [...cuts];
  for (const [sign, arm, torso] of [
    [-1, S.LEFT_UPPER_ARM, S.LEFT_TORSO],
    [1, S.RIGHT_UPPER_ARM, S.RIGHT_TORSO],
  ] as const) {
    const walls = cuts.filter((c) => c.section === arm);
    const [wall] = walls;
    if (
      walls.length !== 1 ||
      wall.group !== G.Upper ||
      wall.mode !== SectionCutMode.CLIP_AND_CAP ||
      wall.plane.normal[0] !== sign
    )
      return cuts;
    const extra = rims
      ? shoulderPlate(rims, bounds, wall)
      : hangingElbow(mesh, bounds, z, wall);
    if (!extra) return cuts;
    if (check(extra).length || !closedCascade(surfaces, [...cuts, extra], wall))
      return cuts;
    const lost = segmentBodySurfaces(surfaces, sectionSubtree(torso), cuts);
    if (segmentBodySurfaces(lost.surfaces, [arm], [extra]).removedTriangles)
      return cuts;
    result.push(extra);
  }
  return result;
}
