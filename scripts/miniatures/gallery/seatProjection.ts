/**
 * Orthographic samples of actual armor. The renderer picks the first
 * triangle on each ray, so a recess behind another limb is never a seat.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type {
  FrameVec3,
  IFrame,
} from '@/components/gameplay/miniatureHierarchy/frames';
import type { ISectionCut } from '@/components/gameplay/miniatureHierarchy/hardpoints';
import type { MechLocation } from '@/types/construction/CriticalSlotAllocation';

import { groupBounds } from '@/components/gameplay/miniatureAssets/surfaces';
import { transformByFrame } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import {
  inBounds,
  signedDist,
} from '@/components/gameplay/miniatureHierarchy/bodySegmentationClip';
import {
  applyFrame,
  IDENTITY_FRAME,
  invertFrame,
} from '@/components/gameplay/miniatureHierarchy/frames';
import { gallerySeatGroup } from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { planeFrame } from '@/components/gameplay/miniatureHierarchy/planarClip';
import {
  sectionTreeForConfiguration,
  SectionId as S,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { rasterize } from '@/components/gameplay/tabletop/miniatureRendering/depthBuffer';

import type { IGalleryGeometry } from './types';

import { quadSeatHull, type IQuadSeatHull } from './quadSeatHull';

export interface ISeatSample {
  readonly at: FrameVec3;
  readonly pixel: number;
  readonly group: G;
  readonly section: S;
  readonly location: MechLocation;
  readonly incidence: number;
}

export interface ISeatView {
  readonly forward: FrameVec3;
  readonly up: FrameVec3;
  readonly width: number;
  readonly density: number;
  readonly depth: Float32Array;
  readonly samples: readonly (ISeatSample | undefined)[];
  readonly visible: ReadonlyMap<MechLocation, readonly ISeatSample[]>;
}

export interface ISeatScene {
  readonly geometry: IGalleryGeometry;
  readonly hull?: IQuadSeatHull;
  readonly cuts: readonly ISectionCut[];
  readonly bottom: number;
  readonly height: number;
  /** Signed yaw and elevation from the requested facing, in radians. */
  view(rear: boolean, yaw?: number, elevation?: number): ISeatView;
  /** Reuse an existing bore exactly, without an angle round trip. */
  along(frame: Pick<IFrame, 'forward' | 'up'>, fine?: boolean): ISeatView;
  /** Double the sampling density only for an unresolved patch. */
  resample(view: ISeatView): ISeatView;
}

/** Some artist shells have reversed triangle winding. The visual renderer
 * culls one side, but either side physically blocks a muzzle. Reverse a
 * copy of the index order for this measurement only. */
function doubleSided(surface: IMiniatureSurface): IMiniatureSurface {
  const source = surface.indices;
  const indices = new Uint32Array(2 * source.length);
  indices.set(source);
  for (let i = 0; i < source.length; i++)
    indices[indices.length - 1 - i] = source[i];
  return { ...surface, indices };
}

/** Share a projection across locations. Hidden contacts may need a
 * different bore direction to clear the neighboring armor. */
export function seatScene(
  surfaces: readonly IMiniatureSurface[],
  geometry: IGalleryGeometry,
  cuts: readonly ISectionCut[],
): ISeatScene | undefined {
  const upper = groupBounds(surfaces, G.Upper),
    lower = groupBounds(surfaces, G.Lower);
  const bottom = Math.min(upper.lo[2], lower.lo[2]);
  const height = Math.max(upper.hi[2], lower.hi[2]) - bottom;
  if (!Number.isFinite(height) || height <= 0) return;
  const hull = quadSeatHull(geometry, cuts, lower);
  const owner = classify(
    geometry,
    cuts,
    bottom + (height * geometry.waist) / 100,
    hull,
  );
  const mesh = surfaces.map(doubleSided);
  const views = new Map<string, ISeatView>();
  const along: ISeatScene['along'] = ({ forward, up }, fine = false) => {
    const rows = fine ? 320 : 160;
    const key = [...forward, ...up, rows].join();
    let image = views.get(key);
    if (!image) {
      image = projectSeats(mesh, owner, height, forward, up, rows);
      views.set(key, image);
    }
    return image;
  };
  return {
    geometry,
    hull,
    cuts,
    bottom,
    height,
    along,
    resample({ forward, up, density }) {
      return projectSeats(
        mesh,
        owner,
        height,
        forward,
        up,
        Math.round(2 * density * height),
      );
    },
    view(rear, yaw = 0, elevation = 0) {
      const x = Math.sin(yaw),
        y = (rear ? -1 : 1) * Math.cos(yaw);
      const rise = Math.sin(elevation),
        run = Math.cos(elevation);
      const forward: FrameVec3 = [x * run, y * run, rise];
      const up: FrameVec3 = rise
        ? [-x * rise, -y * rise, run]
        : IDENTITY_FRAME.up;
      return along({ forward, up });
    },
  };
}

/** The deepest applicable cut owns the armor. A low, forward cockpit
 * can lie inside a side torso cut, so give its own plane precedence. */
function classify(
  geometry: IGalleryGeometry,
  cuts: readonly ISectionCut[],
  waist: number,
  hull?: IQuadSeatHull,
) {
  const nodes = sectionTreeForConfiguration(geometry.configuration)
    .filter((n) => geometry.sections.includes(n.id))
    .map((n) => ({
      ...n,
      seatGroup: gallerySeatGroup(n.location, geometry.rigid, cuts),
    }));
  const center = nodes.find((n) => n.id === S.CENTER_TORSO);
  const zones = nodes
    .slice()
    .reverse()
    .sort((a, b) => Number(b.id === S.HEAD) - Number(a.id === S.HEAD))
    .flatMap((node) =>
      cuts
        .filter((c) => c.section === node.id)
        .map((c) => ({
          node,
          group: c.group,
          bounds: c.bounds,
          frame: planeFrame(c.plane.point, c.plane.normal),
        })),
    );
  return (group: G, [x, y, z]: FrameVec3) => {
    for (const zone of zones) {
      if (
        group === zone.group &&
        (!zone.bounds || inBounds(x, y, z, zone.bounds)) &&
        signedDist(x, y, z, zone.frame) > 0
      )
        return zone.node;
    }
    if (hull)
      return x >= hull.left && x <= hull.right && z >= hull.hip
        ? center
        : undefined;
    // The torso survives every non-fatal removal. Never turn an unclassified
    // pelvis, foot or hole between the legs into a chest mount.
    return group === G.Upper || (geometry.rigid && z >= waist)
      ? center
      : undefined;
  };
}

function projectSeats(
  surfaces: readonly IMiniatureSurface[],
  owner: ReturnType<typeof classify>,
  height: number,
  forward: FrameVec3,
  up: FrameVec3,
  rows: number,
): ISeatView {
  const frame = { ...IDENTITY_FRAME, forward, up };
  // Rows and columns must follow the seat even for a straight barrel.
  // Rolling the plate or turning it backwards changes the local grid.
  const rotated =
    forward.some((v, i) => v !== IDENTITY_FRAME.forward[i]) ||
    up.some((v, i) => v !== IDENTITY_FRAME.up[i]);
  const mesh = rotated
    ? transformByFrame(surfaces, invertFrame(frame))
    : surfaces;
  const view = rasterize(mesh, rows / height, [0, 1, 0]);
  const { width, density, depth } = view;
  const samples = new Array<ISeatSample | undefined>(depth.length);
  const visible = new Map<MechLocation, ISeatSample[]>();
  for (let pixel = 0; pixel < depth.length; pixel++) {
    if (!Number.isFinite(depth[pixel])) continue;
    const { group, material } = mesh[view.surface[pixel]];
    if (material === M.Eye || material === M.Glint) continue;
    const x = view.x + ((pixel % width) + 0.5) / density;
    const z = -(view.y + (Math.floor(pixel / width) + 0.5) / density);
    const at: FrameVec3 = rotated
      ? applyFrame(frame, [x, depth[pixel], z])
      : [x, depth[pixel], z];
    const node = owner(group, at);
    if (!node || node.seatGroup !== group) continue;
    const incidence = Math.abs(view.normals[3 * pixel + 1]) || 0;
    const sample = {
      at,
      pixel,
      group,
      section: node.id,
      location: node.location,
      incidence,
    };
    samples[pixel] = sample;
    const list = visible.get(node.location);
    if (list) list.push(sample);
    else visible.set(node.location, [sample]);
  }
  return { forward, up, width, density, depth, samples, visible };
}
