/**
 * The spots one location offers a gun, best looking first. Every firing
 * direction is one picture of the armor; a spot is a place in that picture
 * with armor under the whole rear end of the gun at both detail levels.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Vector3 } from 'three';

import type { FrameVec3 } from '@/components/gameplay/miniatureHierarchy/frames';
import type { MechLocation } from '@/types/construction/CriticalSlotAllocation';

import { customMountSeats } from '@/components/gameplay/miniatureAssets/seatHardware';
import { groupBounds } from '@/components/gameplay/miniatureAssets/surfaces';
import {
  LEVELS,
  MountLevel,
} from '@/components/gameplay/miniatureAssets/weaponGeometry';
import {
  HardpointFacing,
  type ISeatHardpoint,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { MechPartGroup } from '@/components/gameplay/tabletop/mechKitParts';

import type { IGunShape } from './gunShape';
import type { IMech } from './mech';

import { seatScene } from '../gallery/seatProjection';
import { meshTree } from '../mounts/checks';
import {
  bearing,
  faceOf,
  footprint,
  Refusal,
  type IBearing,
  type IFace,
  type IFootprint,
} from './face';
import { spotScore, type INeighbor } from './rank';
import { isBuried } from './solid';

export interface IAim {
  readonly forward: FrameVec3;
  readonly up: FrameVec3;
  /** Degrees from straight ahead. */
  readonly angle: number;
}

/** A gun which is already there, by its seat and the size it needs. */
export interface IStanding {
  readonly seat: ISeatHardpoint;
  readonly width: number;
  readonly height: number;
}

export interface ISpotCandidate {
  readonly aim: IAim;
  readonly x: number;
  readonly z: number;
  readonly score: number;
  readonly foot: IFootprint;
}

export interface ISpotList {
  readonly candidates: readonly ISpotCandidate[];
  /** Spots looked at, and why the refused ones could not take the gun. */
  readonly looked: number;
  readonly refused: ReadonlyMap<string, number>;
  readonly aims: number;
}

/** A gun looks crooked when it is turned farther than this from straight
 * ahead, or from the first gun, only to follow the armor. */
export const TURNS = [8] as const;
/** A first gun within this angle of the axis lends its direction. */
const ALONG_AXIS = 25;
const DEGREES = 180 / Math.PI;

const round = (v: number) => Math.round(v * 1e12) / 1e12 || 0;

/** The direction of the axis turned right by `yaw` and tipped up by `pitch`. */
export function turned(
  facing: HardpointFacing,
  yaw: number,
  pitch: number,
): IAim {
  const sign = facing === HardpointFacing.REAR ? -1 : 1;
  const [cy, sy] = [Math.cos(yaw / DEGREES), Math.sin(yaw / DEGREES)];
  const [cp, sp] = [Math.cos(pitch / DEGREES), Math.sin(pitch / DEGREES)];
  return {
    forward: [round(sy * cp), round(sign * cy * cp), round(sp)],
    up: [round(-sy * sp), round(-sign * cy * sp), round(cp)],
    angle: Math.hypot(yaw, pitch),
  };
}

/** Straight ahead, the directions of the guns already there, then turns. */
export function aimsFor(
  facing: HardpointFacing,
  firstGuns: readonly ISeatHardpoint[],
): IAim[] {
  const straight = turned(facing, 0, 0);
  const own = firstGuns.flatMap(({ anchor: { rest } }) => {
    const cosine = rest.forward.reduce(
      (sum, v, i) => sum + v * straight.forward[i],
      0,
    );
    const angle = Math.acos(Math.min(1, cosine)) * DEGREES;
    return angle > 0.5 && angle <= ALONG_AXIS
      ? // Parallel to the first gun counts as straight.
        [{ forward: rest.forward, up: rest.up, angle: 0 }]
      : [];
  });
  const rest = TURNS.flatMap((t) => [
    turned(facing, t, 0),
    turned(facing, -t, 0),
    turned(facing, 0, t),
    turned(facing, 0, -t),
  ]);
  const seen = new Set<string>();
  return [...own, straight, ...rest].filter((aim) => {
    const key = aim.forward.map((v) => v.toFixed(3)).join();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export const mirrored = (location: MechLocation): MechLocation | undefined => {
  const other = location.includes('Left')
    ? location.replace('Left', 'Right')
    : location.replace('Right', 'Left');
  return other === location ? undefined : (other as MechLocation);
};

export interface ISpotRequest {
  readonly location: MechLocation;
  readonly facing: HardpointFacing;
  readonly shape: IGunShape;
  /** Guns which the new one stands beside, of any location. */
  readonly standing: readonly IStanding[];
  /** Seats of the mirrored location with guns, the new ones included. */
  readonly twins: readonly ISeatHardpoint[];
  /** The mirrored location has guns without a point too. */
  readonly twinNeeds: boolean;
}

export interface ISpots {
  find(request: ISpotRequest): ISpotList;
  /** The mirror image of a body point on the other side of a location. */
  mirror(
    point: readonly number[],
    location: MechLocation,
  ): readonly [number, number, number];
  /** The same spot at one level, as that level's armor has it. */
  at(
    level: MountLevel,
    aim: IAim,
    shape: IGunShape,
    x: number,
    z: number,
    location: MechLocation,
  ): { face: IFace; foot: IFootprint | Refusal };
  face(level: MountLevel, aim: IAim): IFace | undefined;
  /** A spot at one level, and the depth at which the whole rear end of the
   * gun is inside the body there, if there is one. */
  settle(
    level: MountLevel,
    aim: IAim,
    shape: IGunShape,
    x: number,
    z: number,
    location: MechLocation,
  ): { face: IFace; foot: IFootprint; held?: number } | Refusal;
  /** What a seat of the body rests on with its bore at this place. */
  bearing(
    level: MountLevel,
    face: IFace,
    seat: Pick<ISeatHardpoint, 'location' | 'section' | 'group'>,
    shape: IGunShape,
    x: number,
    depth: number,
    z: number,
  ): IBearing;
}

/** Free space between two guns which are stacked or side by side. */
const GAPS = [0.15, 0.7];
/** Seats of both sides within this height of each other are a pair. */
const LEVEL_PAIR = 3;
/** Spots whose guns score within this of each other are one place. */
const SAME_PLACE = 0.3;

export function createSpots(mech: IMech): ISpots {
  const scenes = Object.fromEntries(
    LEVELS.map((level) => [
      level,
      seatScene(
        mech.surfaces[level],
        mech.geometry,
        mech.tables[level].sectionCuts ?? [],
      ),
    ]),
  );
  // The prints are not all centered on zero, and a torso may sit off the
  // middle of the arms and legs. The two seats of a pair of locations show
  // where its own middle is.
  const hull = groupBounds(mech.surfaces.studio, MechPartGroup.Upper);
  const seats = customMountSeats(mech.tables.studio).filter(
    (s) => !s.extraPoint,
  );
  const middleOf = (location: MechLocation) => {
    const other = mirrored(location);
    for (const own of seats.filter((s) => s.location === location)) {
      const [x, , z] = own.anchor.rest.origin;
      const twin = seats.find(
        (s) =>
          s.location === other &&
          s.facing === own.facing &&
          Math.abs(s.anchor.rest.origin[2] - z) < LEVEL_PAIR,
      );
      if (twin) return (x + twin.anchor.rest.origin[0]) / 2;
    }
    return (hull.lo[0] + hull.hi[0]) / 2;
  };
  const mirror = ([x, y, z]: readonly number[], location: MechLocation) =>
    [2 * middleOf(location) - x, y, z] as const;
  const faces = new Map<string, IFace | undefined>();
  const trees = new Map<string, ReturnType<typeof meshTree>>();

  function face(level: MountLevel, aim: IAim): IFace | undefined {
    const key = [level, ...aim.forward, ...aim.up].join();
    if (!faces.has(key)) {
      const view = scenes[level]?.along(aim);
      faces.set(key, view && faceOf(view));
    }
    return faces.get(key);
  }

  function at(
    level: MountLevel,
    aim: IAim,
    shape: IGunShape,
    x: number,
    z: number,
    location: MechLocation,
  ) {
    const found = face(level, aim)!;
    return { face: found, foot: footprint(found, shape, x, z, location) };
  }

  /** Whether a point of the rear end of a gun there is inside the body. */
  function inside(
    level: MountLevel,
    found: IFace,
    group: MechPartGroup,
    x: number,
    depth: number,
    z: number,
  ) {
    const key = level + group;
    let tree = trees.get(key);
    if (!tree)
      trees.set(
        key,
        (tree = meshTree(
          mech.surfaces[level].filter((s) => s.group === group),
        )),
      );
    const along = new Vector3(...found.forward);
    const whole = tree;
    return (p: IGunShape['breechPoints'][number]) =>
      isBuried(
        whole,
        new Vector3(...found.world(x + p.x, depth + p.rear, z + p.z)),
        along,
      );
  }

  function settle(
    level: MountLevel,
    aim: IAim,
    shape: IGunShape,
    x: number,
    z: number,
    location: MechLocation,
  ) {
    const there = at(level, aim, shape, x, z, location);
    const { foot } = there;
    if (typeof foot === 'string') return foot;
    // A thin skin may leave part of the rear end in a hollow just behind
    // it. The seat may then go forward, short of the armor's back edge.
    const { depth, back, sample } = foot;
    const held = [0, 1, 2, 3]
      .map((i) => depth + (i * Math.max(0, back - 0.06 - depth)) / 3)
      .find((d) =>
        shape.breechPoints.every(
          inside(level, there.face, sample.group, x, d, z),
        ),
      );
    return { face: there.face, foot, held };
  }

  function rests(
    level: MountLevel,
    found: IFace,
    seat: Pick<ISeatHardpoint, 'location' | 'section' | 'group'>,
    shape: IGunShape,
    x: number,
    depth: number,
    z: number,
  ): IBearing {
    const { location, section, group } = seat;
    const points = shape.breechPoints;
    let held: number | undefined;
    return {
      ...bearing(found, shape, x, depth, z, location, section),
      // Rays are dear, and most places fail on the armor's picture already.
      get held() {
        return (held ??=
          points.filter(inside(level, found, group, x, depth, z)).length /
          points.length);
      },
    };
  }

  /** Places worth trying in one picture: beside the guns there, mirrored,
   * in the middle of each plate, and a grid over the whole location. */
  function places(found: IFace, request: ISpotRequest): [number, number][] {
    const { location, shape, standing, twins } = request;
    const width = shape.section.x1 - shape.section.x0;
    const height = shape.section.z1 - shape.section.z0;
    // A gun's middle may lie off its bore.
    const cx = (shape.section.x0 + shape.section.x1) / 2;
    const cz = (shape.section.z0 + shape.section.z1) / 2;
    const list: [number, number][] = [];
    const own = standing.filter((s) => s.seat.location === location);
    for (const other of own) {
      const [x, , z] = found.local(other.seat.anchor.rest.origin);
      for (const gap of GAPS) {
        const dx = (other.width + width) / 2 + gap;
        const dz = (other.height + height) / 2 + gap;
        list.push([x + dx, z], [x - dx, z], [x, z + dz], [x, z - dz]);
      }
    }
    for (const seat of twins) {
      const [x, , z] = found.local(mirror(seat.anchor.rest.origin, location));
      list.push([x, z]);
    }
    for (const plate of found.plates(location)) {
      list.push([plate.x - cx, plate.z - cz]);
      for (const other of own) {
        const [x, , z] = found.local(other.seat.anchor.rest.origin);
        // The pair centered on the plate.
        list.push([2 * plate.x - x, z], [x, 2 * plate.z - z]);
      }
    }
    const spots = found.spots(location);
    if (spots.length) {
      const xs = spots.map((s) => s[0]),
        zs = spots.map((s) => s[1]);
      const step = Math.max(0.5, Math.min(width, height) / 4);
      for (let x = Math.min(...xs); x <= Math.max(...xs); x += step)
        for (let z = Math.min(...zs); z <= Math.max(...zs); z += step)
          list.push([x, z]);
    }
    const seen = new Set<string>();
    return list.filter(([x, z]) => {
      const key = x.toFixed(1) + ',' + z.toFixed(1);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }

  function find(request: ISpotRequest): ISpotList {
    const { location, facing, shape, standing, twins } = request;
    const aims = aimsFor(
      facing,
      standing.filter((s) => s.seat.location === location).map((s) => s.seat),
    );
    const width = shape.section.x1 - shape.section.x0;
    const height = shape.section.z1 - shape.section.z0;
    const cx = (shape.section.x0 + shape.section.x1) / 2;
    const cz = (shape.section.z0 + shape.section.z1) / 2;
    const refused = new Map<string, number>();
    const candidates: ISpotCandidate[] = [];
    const forearm = (section: string) => section.includes('forearm');
    let looked = 0;
    const twin = request.twinNeeds ? mirrored(location) : undefined;
    /** Whether the mirror image of a spot holds the gun as well. */
    const imageFits = (aim: IAim, seat: readonly number[]) => {
      if (!twin) return false;
      const flip = ([x, y, z]: FrameVec3): FrameVec3 => [-x || 0, y, z];
      const other = face(MountLevel.Studio, {
        ...aim,
        forward: flip(aim.forward),
        up: flip(aim.up),
      });
      if (!other) return false;
      const [x, , z] = other.local(mirror(seat, location));
      return typeof footprint(other, shape, x, z, twin) !== 'string';
    };
    const onForearm = aims.some((aim) =>
      face(MountLevel.Studio, aim)
        ?.view.visible.get(location)
        ?.some((s) => forearm(s.section)),
    );
    for (const aim of aims) {
      const found = face(MountLevel.Studio, aim);
      if (!found?.view.visible.get(location)) continue;
      const near = standing.flatMap(({ seat, width: w, height: h }) => {
        const { forward, origin } = seat.anchor.rest;
        // Only guns which point roughly the same way stand beside.
        const same = forward.reduce((s, v, i) => s + v * aim.forward[i], 0);
        if (same < 0.8) return [];
        const [x, along, z] = found.local(origin);
        const pixel = found.pixel(x, z);
        const own = seat.location === location;
        return [{ x, z, along, width: w, height: h, pixel, own }];
      });
      const images = twins.map((seat) => {
        const [x, , z] = found.local(mirror(seat.anchor.rest.origin, location));
        return [x, z] as const;
      });
      for (const [x, z] of places(found, request)) {
        looked++;
        const foot = footprint(found, shape, x, z, location);
        if (typeof foot === 'string') {
          refused.set(foot, (refused.get(foot) ?? 0) + 1);
          continue;
        }
        const neighbors: INeighbor[] = near
          // A gun far in front or behind does not crowd this one.
          .filter((n) => Math.abs(n.along - foot.depth) < 4)
          .map((n) => ({
            ...n,
            behind: n.along - foot.depth,
            samePlate:
              !!foot.plate && found.plate(location, n.pixel) === foot.plate,
          }));
        const ahead = near.filter((n) => n.own).map((n) => n.along);
        const score = spotScore({
          x: x + cx,
          z: z + cz,
          width,
          height,
          angle: aim.angle,
          plate: foot.plate,
          neighbors,
          uneven: foot.uneven,
          onPlate: foot.onPlate,
          covered: foot.covered,
          mirrored: images.some(([mx, mz]) => Math.hypot(x - mx, z - mz) < 0.5),
          pairs: imageFits(aim, found.world(x, foot.depth, z)),
          offForearm:
            location.includes('Arm') &&
            onForearm &&
            !forearm(foot.sample.section),
          setBack: ahead.length
            ? Math.max(0, Math.min(...ahead) - foot.depth)
            : 0,
        });
        if (score === undefined) {
          const why = 'it would stand in a gun which is there';
          refused.set(why, (refused.get(why) ?? 0) + 1);
          continue;
        }
        candidates.push({ aim, x, z, score, foot });
      }
    }
    candidates.sort((a, b) => a.score - b.score);
    // Of neighboring spots in one direction only the best is tried.
    const kept: ISpotCandidate[] = [];
    for (const c of candidates)
      if (
        !kept.some(
          (k) =>
            k.aim === c.aim && Math.hypot(k.x - c.x, k.z - c.z) < SAME_PLACE,
        )
      )
        kept.push(c);
    return { candidates: kept, looked, refused, aims: aims.length };
  }

  return { find, mirror, at, face, settle, bearing: rests };
}
