/** Where a scripted effect meets a miniature on the tabletop.
 *
 * A fitted artist model is measured through the same ground pass as the
 * painted figure: camera turn, body facing, torso twist and posture. A unit
 * without fitted parts is drawn as the tactical marker, so its effects meet
 * the marker plate. No procedural model is ever built here.
 * @spec openspec/changes/add-guided-battle-demo/specs/tactical-map-interface/spec.md
 */
import type { IMechToken } from '@/types/gameplay';

import { isTokenVisibleToViewer } from '@/components/gameplay/fogVisibility';
import {
  projectTabletopVertex,
  type ITabletopProjection,
} from '@/components/gameplay/HexMapDisplay/tabletopProjection';

import type { IBattleMiniature } from '../battleMiniatures/types';

import { miniaturePose } from '../battleMiniatures/pose';
import { SectionId } from '../miniatureHierarchy/sectionHierarchy';
import { MechPartMaterial, type IMechPart } from '../tabletop/mechKitParts';
import {
  placeOnGround,
  transformMeshVectors,
  type IMechPose,
} from '../tabletop/mechMeshGround';
import { tabletopMiniature } from '../tabletop/tabletopMiniature';

export interface IPoint {
  readonly x: number;
  readonly y: number;
}

export enum DemoFigurePick {
  /** The forward face of the fitted weapons. */
  Muzzle = 'muzzle',
  /** The body region named by a hit location, the centre torso by default. */
  Contact = 'contact',
}

export type DemoMiniatures = ReadonlyMap<string, IBattleMiniature>;

/** Height of the tactical marker above the plinth, as painted by
 * TabletopMech and reserved by TabletopLabels.modelBounds. */
const MARKER_LIFT = 4;
/** The forward tenth of the weapons' depth is their muzzle face. */
const MUZZLE_BAND = 0.1;

enum Region {
  Head = 'head',
  CentreTorso = 'centre-torso',
  LeftTorso = 'left-torso',
  RightTorso = 'right-torso',
  LeftArm = 'left-arm',
  RightArm = 'right-arm',
  LeftLeg = 'left-leg',
  RightLeg = 'right-leg',
}

/** Segmented artist sections in each region. */
const REGION_SECTIONS: Readonly<Record<Region, readonly SectionId[]>> = {
  [Region.Head]: [SectionId.HEAD],
  [Region.CentreTorso]: [SectionId.CENTER_TORSO],
  [Region.LeftTorso]: [SectionId.LEFT_TORSO],
  [Region.RightTorso]: [SectionId.RIGHT_TORSO],
  [Region.LeftArm]: [
    SectionId.LEFT_UPPER_ARM,
    SectionId.LEFT_FOREARM,
    SectionId.LEFT_HAND,
  ],
  [Region.RightArm]: [
    SectionId.RIGHT_UPPER_ARM,
    SectionId.RIGHT_FOREARM,
    SectionId.RIGHT_HAND,
  ],
  [Region.LeftLeg]: [
    SectionId.LEFT_THIGH,
    SectionId.LEFT_SHIN,
    SectionId.LEFT_FOOT,
  ],
  [Region.RightLeg]: [
    SectionId.RIGHT_THIGH,
    SectionId.RIGHT_SHIN,
    SectionId.RIGHT_FOOT,
  ],
};

function regionOf(location: string | undefined): Region {
  if (!location) return Region.CentreTorso;
  if (location === 'head') return Region.Head;
  const left = location.startsWith('left_');
  if (location.includes('_arm')) return left ? Region.LeftArm : Region.RightArm;
  if (location.includes('_leg') && location !== 'center_leg')
    return left ? Region.LeftLeg : Region.RightLeg;
  if (location.startsWith('left_torso')) return Region.LeftTorso;
  if (location.startsWith('right_torso')) return Region.RightTorso;
  return Region.CentreTorso;
}

/** Normalised position inside the unsectioned body's own box: `w` across
 * (left negative), `h` up from the lowest point. Model left is negative x. */
interface IBodyPlace {
  readonly w: number;
  readonly h: number;
}

/** Body regions of a merged surface, by share of its measured box. */
const REGION_BANDS: Readonly<Record<Region, (p: IBodyPlace) => boolean>> = {
  [Region.Head]: ({ w, h }) => h > 0.88 && Math.abs(w) < 0.3,
  [Region.CentreTorso]: ({ w, h }) =>
    Math.abs(w) <= 0.25 && h >= 0.5 && h <= 0.88,
  [Region.LeftTorso]: ({ w, h }) => w < -0.15 && w >= -0.55 && h >= 0.5,
  [Region.RightTorso]: ({ w, h }) => w > 0.15 && w <= 0.55 && h >= 0.5,
  [Region.LeftArm]: ({ w, h }) => w < -0.55 && h > 0.4,
  [Region.RightArm]: ({ w, h }) => w > 0.55 && h > 0.4,
  [Region.LeftLeg]: ({ w, h }) => w < -0.05 && h < 0.4,
  [Region.RightLeg]: ({ w, h }) => w > 0.05 && h < 0.4,
};

interface ISample {
  readonly part: IMechPart;
  /** Model space before tilt, used only to classify the vertex. */
  readonly model: readonly [number, number, number];
  /** Screen offset from the unit's anchor, as painted. */
  readonly screen: IPoint;
}

const sampled = new WeakMap<readonly IMechPart[], Map<string, ISample[]>>();

function samplesOf(parts: readonly IMechPart[], pose: IMechPose): ISample[] {
  const key = `${pose.headingSteps}|${pose.twistSteps}|${pose.posture}`;
  let byPose = sampled.get(parts);
  if (!byPose) {
    byPose = new Map();
    sampled.set(parts, byPose);
  }
  const cached = byPose.get(key);
  if (cached) return cached;
  // Identical vertex placement to measureMechModelBounds and the raster.
  const ground = placeOnGround(parts, pose, projectTabletopVertex);
  const out: ISample[] = [];
  for (const { part, centre } of ground.parts) {
    if (!part.skin) {
      const [x, y] = ground.toScreen(centre);
      out.push({ part, model: part.center, screen: { x, y } });
      continue;
    }
    const local = part.skin.positions;
    const placed = transformMeshVectors(
      local,
      ground.axesOf(part),
      centre,
      part.size,
    );
    for (let i = 0; i + 2 < local.length; i += 3) {
      const [x, y] = ground.toScreen([placed[i], placed[i + 1], placed[i + 2]]);
      out.push({
        part,
        model: [
          part.center[0] + local[i] * part.size[0],
          part.center[1] + local[i + 1] * part.size[1],
          part.center[2] + local[i + 2] * part.size[2],
        ],
        screen: { x, y },
      });
    }
  }
  byPose.set(key, out);
  return out;
}

function mean(samples: readonly ISample[]): IPoint | undefined {
  if (!samples.length) return undefined;
  let x = 0,
    y = 0;
  for (const { screen } of samples) {
    x += screen.x;
    y += screen.y;
  }
  return { x: x / samples.length, y: y / samples.length };
}

function contactOn(samples: readonly ISample[], region: Region): IPoint {
  const sectioned = samples.some(({ part }) => part.section !== undefined);
  const pick = (r: Region): IPoint | undefined => {
    if (sectioned) {
      const ids = new Set<string>(REGION_SECTIONS[r]);
      return mean(samples.filter(({ part }) => ids.has(part.section ?? '')));
    }
    if (r === Region.Head) {
      const visor = mean(
        samples.filter(({ part }) => part.material === MechPartMaterial.Eye),
      );
      if (visor) return visor;
    }
    const body = samples.filter(
      ({ part }) => part.material !== MechPartMaterial.Weapon,
    );
    let half = 0,
      low = Infinity,
      high = -Infinity;
    for (const { model } of body) {
      half = Math.max(half, Math.abs(model[0]));
      low = Math.min(low, model[2]);
      high = Math.max(high, model[2]);
    }
    const inside = REGION_BANDS[r];
    return mean(
      body.filter(({ model }) =>
        inside({
          w: half ? model[0] / half : 0,
          h: high > low ? (model[2] - low) / (high - low) : 0.5,
        }),
      ),
    );
  };
  return (
    pick(region) ?? pick(Region.CentreTorso) ?? mean(samples) ?? { x: 0, y: 0 }
  );
}

function muzzleOn(samples: readonly ISample[]): IPoint | undefined {
  const weapons = samples.filter(
    ({ part }) => part.material === MechPartMaterial.Weapon,
  );
  if (!weapons.length) return undefined;
  let back = Infinity,
    front = -Infinity;
  for (const { model } of weapons) {
    back = Math.min(back, model[1]);
    front = Math.max(front, model[1]);
  }
  // Model forward is +y; the painted figure maps it to the unit's facing.
  const face = front - (front - back) * MUZZLE_BAND;
  return mean(weapons.filter(({ model }) => model[1] >= face));
}

/** The marker plate's centre, the same for every heading. */
export function demoMarkerOffset(): IPoint {
  return projectTabletopVertex(0, 0, MARKER_LIFT, 0);
}

/** Offset from the unit's lifted hex anchor, before tabletop spacing. */
export function demoFigureOffset(
  token: IMechToken,
  rotationStep: number,
  fitted: readonly IMechPart[] | undefined,
  pick: DemoFigurePick,
  location?: string,
): IPoint {
  if (!fitted?.length || !isTokenVisibleToViewer(token))
    return demoMarkerOffset();
  const { posture } = tabletopMiniature(token);
  const pose = miniaturePose(token, posture);
  const samples = samplesOf(fitted, {
    ...pose,
    headingSteps: rotationStep + pose.headingSteps,
  });
  return (
    (pick === DemoFigurePick.Muzzle ? muzzleOn(samples) : undefined) ??
    contactOn(samples, regionOf(location))
  );
}

/** A point on the figure in the effects layer's upright world units. */
export function demoFigurePoint(
  token: IMechToken,
  projection: ITabletopProjection,
  spacing: ReadonlyMap<string, number>,
  miniatures: DemoMiniatures,
  pick: DemoFigurePick,
  location?: string,
): IPoint {
  const ground = projection.screen(token.position);
  const offset = demoFigureOffset(
    token,
    projection.rotationStep,
    miniatures.get(token.unitId)?.parts,
    pick,
    location,
  );
  return {
    x: ground.x + (spacing.get(token.unitId) ?? 0) + offset.x,
    y: ground.y + offset.y,
  };
}
