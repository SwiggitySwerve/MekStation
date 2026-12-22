/**
 * Measure candidate damage cuts on a single converted artist model.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { FrameVec3 } from '@/components/gameplay/miniatureHierarchy/frames';

import { groupBounds } from '@/components/gameplay/miniatureAssets/surfaces';
import { defaultBipedSectionCuts } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import {
  SectionCutMode,
  type ISectionCut,
  type ISectionCutBounds,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import {
  legChainsForConfiguration,
  SectionId as S,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { IGalleryGeometry } from './types';

import { keepMastOnTorso } from './cutsArmMast';
import { retryForwardCockpit, retryHeadSeam } from './cutsHead';
import { legBounds } from './cutsLegs';
import { boundQuadTorso } from './cutsQuadTorso';
import { retryReach } from './cutsReach';
import {
  avoidSeams,
  retryHeadWidth,
  retryNeckSeam,
  retryOpenCut,
} from './cutsSeams';
import { wholeFoot, wholeHelmet, wholeLimb } from './cutsShell';
import { retryStride } from './cutsStride';
import { galleryEyes, stripMesh, type IStripMesh } from './stripMesh';
import { createSectionGeometryCheck } from './verifySections';

const sides = [
  {
    sign: -1,
    torso: S.LEFT_TORSO,
    arm: S.LEFT_UPPER_ARM,
    forearm: S.LEFT_FOREARM,
    hand: S.LEFT_HAND,
  },
  {
    sign: 1,
    torso: S.RIGHT_TORSO,
    arm: S.RIGHT_UPPER_ARM,
    forearm: S.RIGHT_FOREARM,
    hand: S.RIGHT_HAND,
  },
] as const;

const clip = (
  section: S,
  group: G,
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

/** Some prints include an isolated detail on the upper motion group far
 * below the elbow. A clear gap larger than that entire detail keeps it
 * out of the wrist and forearm without trimming the artist geometry. */
function armRegion(
  mesh: IStripMesh,
  region: ISectionCutBounds,
  waist: number,
  unit: number,
): ISectionCutBounds {
  const shells = mesh.shells
    .filter(
      ({ lo, hi }) =>
        hi[0] >= region.lo[0] && lo[0] <= region.hi[0] && hi[2] >= region.lo[2],
    )
    .sort((a, b) => a.lo[2] - b.lo[2]);
  if (shells.length < 2) return region;
  const bottom = shells[0].lo[2];
  let top = shells[0].hi[2];
  for (let i = 1; i < shells.length && top < waist; i++) {
    const next = shells[i];
    const gap = next.lo[2] - top;
    if (gap > Math.max(top - bottom, 8 * unit)) {
      const [x, y] = region.lo;
      return { lo: [x, y, top + gap / 2], hi: region.hi };
    }
    top = Math.max(top, next.hi[2]);
  }
  return region;
}

/** A raised or reaching arm needs cuts along its reach. A hanging arm
 * requires them down its length, even when it extends below the waist. */
function armSpan(
  surfaces: readonly IMiniatureSurface[],
  group: G,
  b: ISectionCutBounds,
) {
  let back = Infinity,
    front = -Infinity,
    low = Infinity,
    high = -Infinity;
  for (const s of surfaces) {
    if (s.group !== group) continue;
    for (const index of s.indices) {
      const v = index * 3;
      const x = s.positions[v],
        y = s.positions[v + 1],
        z = s.positions[v + 2];
      if (x < b.lo[0] || x > b.hi[0] || z < b.lo[2]) continue;
      low = Math.min(low, z);
      high = Math.max(high, z);
      back = Math.min(back, y);
      front = Math.max(front, y);
    }
  }
  return front - back > high - low
    ? ({ axis: 1, from: back, to: front, normal: [0, 1, 0] } as const)
    : ({ axis: 2, from: high, to: low, normal: [0, 0, -1] } as const);
}

function measurePose(
  surfaces: readonly IMiniatureSurface[],
  geometry: IGalleryGeometry,
) {
  const group = geometry.rigid ? G.Lower : G.Upper;
  const top = groupBounds(surfaces, group);
  const legs = groupBounds(surfaces, G.Lower);
  if (!top.has || !legs.has)
    throw Error('Missing motion group for gallery cuts');
  const floor = Math.min(legs.lo[2], top.lo[2]);
  const height = Math.max(legs.hi[2], top.hi[2]) - floor;
  const unit = height / 100;
  if (
    [top, legs].some((b) =>
      b.hi.some((v, i) => !Number.isFinite(v - b.lo[i]) || v <= b.lo[i]),
    )
  )
    throw Error('Invalid pose group extent for gallery cuts');
  return { group, top, legs, floor, unit };
}

export function fitGalleryCuts(
  surfaces: readonly IMiniatureSurface[],
  geometry: IGalleryGeometry,
): ISectionCut[] {
  const { group, top, legs, floor, unit } = measurePose(surfaces, geometry);
  // Rigid models have one mesh group. Take the same anatomical proportions
  // as a starting point without changing ownership of any source surface.
  const seed = defaultBipedSectionCuts(
    geometry.rigid
      ? [...surfaces, ...surfaces.map((s) => ({ ...s, group: G.Upper }))]
      : surfaces,
  );
  const template = (section: S) =>
    seed.find((c) => c.section === section)!.plane.point;

  const [x, y, z, w, h] = geometry.cockpit;
  const { eye, lowerEye, headGroup } = galleryEyes(surfaces, group);
  const left = eye.has ? eye.lo[0] : (x - w) * unit;
  const right = eye.has ? eye.hi[0] : (x + w) * unit;
  const eyeBottom = eye.has ? eye.lo[2] : floor + (z - 1.3) * unit;
  const depth = eye.has ? eye.lo[1] : y * unit;
  const center = (left + right) / 2;
  const neck = Math.max(4, Math.abs(h)) * unit;
  const margin = Math.max(2 * unit, w * unit * 0.4);
  const headBounds = headGroup === group ? top : legs;
  // A nose below the shoulders (e.g. a missile carrier) breaks off
  // forward. Its cockpit is not the highest point of the print.
  const nose = eyeBottom < floor + 78 * unit;
  const lowerMesh = stripMesh(surfaces, G.Lower);
  const upperMesh = geometry.rigid ? lowerMesh : stripMesh(surfaces, G.Upper);
  const fit = (cut: ISectionCut, travel: number) =>
    avoidSeams(cut.group === G.Lower ? lowerMesh : upperMesh, cut, travel);
  const cuts = [
    fit(
      clip(
        S.HEAD,
        headGroup,
        [center, depth - neck, eyeBottom - neck],
        nose ? [0, 1, 0] : [0, 0, 1],
        {
          lo: [left - margin, headBounds.lo[1], eyeBottom - neck * 1.6],
          hi: [
            right + margin,
            headBounds.hi[1],
            nose ? eyeBottom + neck * 2 : headBounds.hi[2],
          ],
        },
      ),
      Math.min(neck * 0.55, 4 * unit),
    ),
  ];

  const waist = floor + geometry.waist * unit;
  // Rigid recipe waist may describe a turret above the eye. On such
  // models reserve the bearing and the cockpit for the central body.
  const hip =
    geometry.rigid || lowerEye.has
      ? Math.max(floor + 25 * unit, Math.min(waist, eyeBottom - 6 * unit))
      : Math.min(waist, legs.hi[2]);
  const torsoFloor = geometry.rigid ? hip : top.lo[2];
  const middle = (top.lo[0] + top.hi[0]) / 2;
  const radius = (top.hi[0] - top.lo[0]) / 2;
  const axis = Math.min(top.hi[0], Math.max(top.lo[0], 0));
  for (const { sign, torso, arm, forearm, hand } of sides) {
    const edge = sign < 0 ? top.lo[0] : top.hi[0];
    const visor = headGroup === group ? (sign < 0 ? left : right) : axis;
    // Fit each side independently about the print's bearing. One
    // outstretched arm must not push the opposite plane through the eye.
    const lateral = (id: S) => {
      const fraction = Math.abs(template(id)[0] - middle) / radius;
      const reach = Math.max(
        sign * (visor - axis) + unit,
        Math.abs(edge - axis) * fraction,
      );
      return axis + sign * reach;
    };
    const sideBounds = (limit: number): ISectionCutBounds => ({
      lo: [sign < 0 ? top.lo[0] : limit, top.lo[1], torsoFloor],
      hi: [sign < 0 ? limit : top.hi[0], top.hi[1], top.hi[2]],
    });
    const flank = sideBounds(axis);
    const wall = lateral(torso);
    const gap = Math.abs(lateral(arm) - wall);
    const slide = Math.min(3 * unit, gap * 0.4);
    cuts.push(
      fit(
        clip(
          torso,
          group,
          [wall, 0, 0],
          [sign, 0, 0],
          geometry.rigid ? flank : undefined,
        ),
        Math.min(slide, Math.abs(wall - visor) * 0.75),
      ),
    );
    if (!geometry.sections.includes(arm)) continue;
    const initialArm = fit(
      clip(
        arm,
        group,
        [lateral(arm), 0, 0],
        [sign, 0, 0],
        geometry.rigid ? flank : undefined,
      ),
      slide,
    );
    const armCut =
      geometry.rigid && geometry.configuration === C.BIPED && eye.has
        ? keepMastOnTorso(upperMesh, initialArm, eyeBottom - neck, eye.lo, unit)
        : initialArm;
    const shoulder = armCut.plane.point[0];
    cuts.push(wholeLimb(surfaces, upperMesh, armCut));
    const region = armRegion(upperMesh, sideBounds(shoulder), waist, unit);
    const span = armSpan(surfaces, group, region);
    if (!Number.isFinite(span.from)) continue;
    for (const id of [forearm, hand]) {
      const t = (top.hi[2] - template(id)[2]) / (top.hi[2] - top.lo[2]);
      const point: [number, number, number] = [shoulder, 0, 0];
      point[span.axis] = span.from + t * (span.to - span.from);
      cuts.push(
        fit(
          clip(id, group, point, span.normal, region),
          Math.min(Math.abs(span.to - span.from) * 0.1, 3 * unit),
        ),
      );
    }
  }

  const chains = legChainsForConfiguration(geometry.configuration);
  const joint = (id: S, base: number) =>
    base +
    ((template(id)[2] - legs.lo[2]) * (hip - base)) / (legs.hi[2] - legs.lo[2]);
  const kneeHeight = joint(S.LEFT_SHIN, legs.lo[2]);
  const lanes = legBounds(
    surfaces,
    legs,
    hip,
    chains.length,
    lowerMesh,
    kneeHeight,
  );
  const thighHeight = legs.lo[2] + (hip - legs.lo[2]) * 0.78;
  for (const { location, thigh, shin, foot } of chains) {
    const lane = lanes.get(location);
    if (!lane) throw Error('Cannot assign foot contacts to ' + location);
    const { bounds, sole } = lane;
    // Hip and knee heights follow the pelvis. An ankle on a lifted leg
    // must start at that foot's own sole, above the shared ground plane.
    const lower = (id: S, level: number, base = legs.lo[2]) =>
      fit(
        clip(id, G.Lower, [0, 0, level], [0, 0, -1], bounds),
        Math.min(3 * unit, (hip - base) * 0.075),
      );
    const knee = lower(shin, kneeHeight);
    const ankle = lower(foot, joint(S.LEFT_FOOT, sole), sole);
    const side = bounds.lo[0] === legs.lo[0] ? S.LEFT_TORSO : S.RIGHT_TORSO;
    const flank =
      geometry.rigid && chains.length === 4
        ? cuts.find((c) => c.section === side)
        : undefined;
    cuts.push(
      wholeLimb(
        surfaces,
        lowerMesh,
        lower(thigh, thighHeight),
        flank ? { shin: knee, hip, wall: flank.plane.point[0] } : undefined,
      ),
      knee,
      chains.length === 4
        ? wholeFoot(surfaces, lowerMesh, ankle, knee, sole)
        : ankle,
    );
  }
  // Shell selection uses bounds only to identify a connected component.
  // Opt in to clipping the box faces after whole-limb selection is complete.
  const bounded =
    geometry.rigid && chains.length === 4
      ? boundQuadTorso(lowerMesh, cuts)
      : cuts;
  return bounded
    .filter((c) => geometry.sections.includes(c.section))
    .map((c) =>
      c.mode === SectionCutMode.CLIP_AND_CAP && c.bounds
        ? { ...c, clipBounds: true }
        : c,
    );
}

/** Retry failed seams, including a shared wall between striding legs.
 * Feed these exact cuts to seat fitting and the final independent review. */
export function refineGalleryCuts(
  surfaces: readonly IMiniatureSurface[],
  geometry: IGalleryGeometry,
  cuts: readonly ISectionCut[],
): ISectionCut[] {
  const { unit, top, legs, group } = measurePose(surfaces, geometry);
  const check = createSectionGeometryCheck(surfaces);
  const { eye, headGroup } = galleryEyes(surfaces, group);
  const retry = (cut: ISectionCut) =>
    retryOpenCut(
      cut,
      unit,
      cut.group === G.Lower ? legs : top,
      cuts,
      check,
      eye.has ? eye.lo[2] : undefined,
    );
  const refined = cuts.map(retry);
  const head = refined.findIndex(
    (c) => c.section === S.HEAD && c.group === headGroup,
  );
  if (eye.has && head >= 0) {
    const cockpit = retryForwardCockpit(
      refined[head],
      refined,
      eye,
      unit,
      check,
    );
    const width = retryHeadWidth(cockpit, refined, unit, check);
    const helmet = wholeHelmet(surfaces, width, unit, check);
    const neck = retryNeckSeam(helmet, unit, check);
    refined[head] = retryHeadSeam(
      surfaces,
      neck,
      refined,
      eye,
      unit,
      check,
      cuts[head],
    );
  }
  for (const { torso, arm, forearm, hand } of sides) {
    const [t, a, f, h] = [torso, arm, forearm, hand].map((id) =>
      refined.findIndex((c) => c.section === id),
    );
    if (Math.min(t, a, f, h) < 0) continue;
    const reach = retryReach(
      surfaces,
      refined[t],
      refined[a],
      refined[f],
      refined[h],
      check,
    );
    if (reach) [refined[a], refined[f], refined[h]] = reach;
  }
  return retryStride(
    surfaces,
    legChainsForConfiguration(geometry.configuration),
    refined,
    unit,
    check,
    retry,
  );
}

/** Keep the original planes alongside the fitted cuts for the adjustment audit. */
export function galleryCutPlan(
  surfaces: readonly IMiniatureSurface[],
  geometry: IGalleryGeometry,
): { seed: ISectionCut[]; refined: ISectionCut[] } {
  const seed = fitGalleryCuts(surfaces, geometry);
  return { seed, refined: refineGalleryCuts(surfaces, geometry, seed) };
}
