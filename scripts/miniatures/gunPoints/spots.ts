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
  surroundings,
  type IBearing,
  type IFace,
  type IFootprint,
} from './face';
import {
  faultsOf,
  LOOKS_LIMIT,
  spotCosts,
  type INeighbor,
  type ISpot,
  type SpotCost,
} from './rank';
import { isBuried } from './solid';

export interface IAim {
  readonly forward: FrameVec3;
  readonly up: FrameVec3;
  /** Degrees from the first gun, or from straight ahead without one. */
  readonly angle: number;
}

/** A gun which is already there, by its seat and the size it needs. */
export interface IStanding {
  readonly seat: ISeatHardpoint;
  readonly width: number;
  readonly height: number;
  /** Every gun of the seat should leave it: it is in no new gun's way. */
  readonly leaving?: boolean;
}

export interface ISpotCandidate {
  readonly aim: IAim;
  readonly x: number;
  readonly z: number;
  readonly score: number;
  readonly foot: IFootprint;
}

/** A spot which holds the gun and looks stuck on, and why. */
export interface IPoorSpot {
  /** The sum of its faults. */
  readonly score: number;
  readonly origin: FrameVec3;
  readonly section: string;
  readonly costs: readonly SpotCost[];
}

export interface ISpotList {
  /** Spots which look good enough, best first. */
  readonly candidates: readonly ISpotCandidate[];
  /** The best looking spot of those which do not. */
  readonly poor?: IPoorSpot;
  /** Spots looked at, and why the refused ones could not take the gun. */
  readonly looked: number;
  readonly refused: ReadonlyMap<string, number>;
  readonly aims: number;
}

/** A first gun within this angle of the axis lends its direction. A turn of
 * a new gun alone, to follow the armor, looks crooked and is not tried. */
const ALONG_AXIS = 10;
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

const degrees = (a: readonly number[], b: readonly number[]) => {
  const cosine = a.reduce((sum, v, i) => sum + v * b[i], 0);
  const angle = Math.acos(Math.min(1, cosine)) * DEGREES;
  return angle > 0.5 ? angle : 0;
};

/** The directions of the committed guns of the location which are about
 * straight, then straight ahead. An extra point lends none. */
export function aimsFor(
  facing: HardpointFacing,
  firstGuns: readonly ISeatHardpoint[],
): IAim[] {
  const straight = turned(facing, 0, 0);
  const own = firstGuns.flatMap(({ extraPoint, anchor: { rest } }) =>
    !extraPoint && degrees(rest.forward, straight.forward) <= ALONG_AXIS
      ? // Parallel to the first gun counts as straight.
        [{ forward: rest.forward, up: rest.up, angle: 0 }]
      : [],
  );
  const angle = own.length
    ? Math.min(...own.map((a) => degrees(a.forward, straight.forward)))
    : 0;
  const seen = new Set<string>();
  return [...own, { ...straight, angle }].filter((aim) => {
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
  /** What the ranking sees of a gun at one place of one direction. */
  look(
    request: ISpotRequest,
    aim: IAim,
  ): ((x: number, z: number, foot: IFootprint) => ISpot) | undefined;
  /** The exact mirror image of a spot, on the other side which `request`
   * asks for; nothing when the gun cannot stand or looks stuck on there. */
  image(request: ISpotRequest, of: ISpotCandidate): ISpotCandidate | undefined;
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

const total = (costs: readonly SpotCost[]) =>
  costs.reduce((sum, [, cost]) => sum + cost, 0);

/** The parts of an arm from the body outward. */
const ARM_PARTS = ['shoulder', 'upper-arm', 'forearm', 'hand'];
/** A gun this far in front or behind is not beside another one. */
const NEARBY = 4;
/** A mirror image is this exact. */
const EXACT = 0.05;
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
    // The exact mirror images first: of places close by, the first one stays.
    for (const seat of twins) {
      const [x, , z] = found.local(mirror(seat.anchor.rest.origin, location));
      list.push([x, z]);
    }
    const own = standing.filter((s) => s.seat.location === location);
    for (const other of own) {
      const [x, , z] = found.local(other.seat.anchor.rest.origin);
      for (const gap of GAPS) {
        const dx = (other.width + width) / 2 + gap;
        const dz = (other.height + height) / 2 + gap;
        list.push([x + dx, z], [x - dx, z], [x, z + dz], [x, z - dz]);
      }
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

  const flip = ([x, y, z]: FrameVec3): FrameVec3 => [-x || 0, y, z];
  const flipped = (aim: IAim): IAim => ({
    ...aim,
    forward: flip(aim.forward),
    up: flip(aim.up),
  });
  const part = (section: string) =>
    ARM_PARTS.findIndex((name) => section.endsWith(name));

  /** The guns of the body with which this location came, facing this way. */
  const firstGuns = ({ location, facing, standing }: ISpotRequest) =>
    standing.filter(
      ({ seat }) =>
        !seat.extraPoint &&
        seat.location === location &&
        seat.facing === facing,
    );

  function look(request: ISpotRequest, aim: IAim) {
    const { location, shape, standing, twins } = request;
    const found = face(MountLevel.Studio, aim);
    if (!found?.view.visible.get(location)) return;
    const width = shape.section.x1 - shape.section.x0;
    const height = shape.section.z1 - shape.section.z0;
    const cx = (shape.section.x0 + shape.section.x1) / 2;
    const cz = (shape.section.z0 + shape.section.z1) / 2;
    const twin = request.twinNeeds ? mirrored(location) : undefined;
    /** Whether the mirror image of a spot holds the gun as well. */
    const imageFits = (seat: readonly number[]) => {
      if (!twin) return false;
      const other = face(MountLevel.Studio, flipped(aim));
      if (!other) return false;
      const [x, depth, z] = other.local(mirror(seat, location));
      if (typeof footprint(other, shape, x, z, twin) === 'string') return false;
      return standing.every(({ seat: there, width: w, height: h, leaving }) => {
        if (there.location !== twin || leaving) return true;
        const [ox, along, oz] = other.local(there.anchor.rest.origin);
        return (
          Math.abs(along - depth) >= NEARBY ||
          Math.abs(ox - x - cx) >= (w + width) / 2 ||
          Math.abs(oz - z - cz) >= (h + height) / 2
        );
      });
    };
    const firsts = firstGuns(request);
    // The part of an arm which carries its gun, or else its outermost one.
    const carrier = location.includes('Arm')
      ? Math.min(
          ARM_PARTS.indexOf('forearm'),
          Math.max(
            ...(firsts.length
              ? firsts.map(({ seat }) => part(seat.section))
              : (found.view.visible.get(location) ?? []).map((s) =>
                  part(s.section),
                )),
          ),
        )
      : -1;
    const near = standing.flatMap(({ seat, width: w, height: h, leaving }) => {
      const { forward, origin } = seat.anchor.rest;
      // Only guns which point roughly the same way stand beside.
      const same = forward.reduce((s, v, i) => s + v * aim.forward[i], 0);
      if (same < 0.8) return [];
      const [x, along, z] = found.local(origin);
      const pixel = found.pixel(x, z);
      const own = seat.location === location;
      const first = own && !seat.extraPoint;
      return [{ x, z, along, width: w, height: h, pixel, own, first, leaving }];
    });
    // What a gun of a one-sided location may line up with across.
    const lines = mirrored(location)
      ? []
      : [
          middleOf(location),
          ...firsts.map(({ seat }) => seat.anchor.rest.origin[0]),
        ];
    const images = twins.flatMap((seat) => {
      const { forward, origin } = seat.anchor.rest;
      const turn = flip(forward as FrameVec3);
      return degrees(turn, aim.forward)
        ? []
        : [found.local(mirror(origin, location))];
    });
    const size = Math.max(width, height);
    return (x: number, z: number, foot: IFootprint): ISpot => {
      const neighbors: INeighbor[] = near
        // A gun far in front or behind does not crowd this one.
        .filter((n) => !n.leaving && Math.abs(n.along - foot.depth) < NEARBY)
        .map((n) => ({
          ...n,
          behind: n.along - foot.depth,
          samePlate:
            !!foot.plate && found.plate(location, n.pixel) === foot.plate,
        }));
      const own = near.filter((n) => n.own);
      const ahead = (
        own.some((n) => n.first) ? own.filter((n) => n.first) : own
      ).map((n) => n.along);
      const seat = found.world(x, foot.depth, z);
      const far = firsts.map(
        ({ seat: { anchor } }) =>
          Math.hypot(...anchor.rest.origin.map((v, i) => v - seat[i])) / size,
      );
      return {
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
        mirrored: images.some(
          ([mx, along, mz]) =>
            Math.hypot(x - mx, z - mz) < EXACT &&
            Math.abs(along - foot.depth) < 1,
        ),
        pairs: imageFits(seat),
        twinNeeds: !!twin,
        onArm: location.includes('Arm'),
        offArm: carrier >= 0 && part(foot.sample.section) < carrier,
        setBack: ahead.length
          ? Math.max(0, Math.min(...ahead) - foot.depth)
          : 0,
        far: far.length ? Math.min(...far) : 0,
        aside: lines.length
          ? Math.min(...lines.map((line) => Math.abs(seat[0] - line))) / width
          : 0,
        ...surroundings(found, shape, x, z, foot, location),
      };
    };
  }

  function image(
    request: ISpotRequest,
    of: ISpotCandidate,
  ): ISpotCandidate | undefined {
    const { location, shape } = request;
    const other = mirrored(location)!;
    const from = face(MountLevel.Studio, of.aim)!;
    // The image on this side of a spot of the other one.
    const aim = flipped(of.aim);
    const see = look(request, aim);
    if (!see) return;
    const found = face(MountLevel.Studio, aim)!;
    const [x, , z] = found.local(
      mirror(from.world(of.x, of.foot.depth, of.z), other),
    );
    const foot = footprint(found, shape, x, z, location);
    if (typeof foot === 'string') return;
    const costs = spotCosts(see(x, z, foot));
    if (!costs || faultsOf(costs) > LOOKS_LIMIT) return;
    return { aim, x, z, score: total(costs), foot };
  }

  function find(request: ISpotRequest): ISpotList {
    const { location, facing, shape, standing } = request;
    const aims = aimsFor(
      facing,
      standing.filter((s) => s.seat.location === location).map((s) => s.seat),
    );
    const refused = new Map<string, number>();
    const candidates: ISpotCandidate[] = [];
    let looked = 0;
    let poor: IPoorSpot | undefined;
    for (const aim of aims) {
      const see = look(request, aim);
      if (!see) continue;
      const found = face(MountLevel.Studio, aim)!;
      for (const [x, z] of places(found, request)) {
        looked++;
        const foot = footprint(found, shape, x, z, location);
        if (typeof foot === 'string') {
          refused.set(foot, (refused.get(foot) ?? 0) + 1);
          continue;
        }
        const costs = spotCosts(see(x, z, foot));
        if (costs === undefined) {
          const why = 'it would stand in a gun which is there';
          refused.set(why, (refused.get(why) ?? 0) + 1);
          continue;
        }
        const faults = faultsOf(costs);
        if (faults <= LOOKS_LIMIT)
          candidates.push({ aim, x, z, score: total(costs), foot });
        else {
          const why = 'it would look stuck on there';
          refused.set(why, (refused.get(why) ?? 0) + 1);
          if (!poor || faults < poor.score)
            poor = {
              score: faults,
              origin: found.world(x, foot.depth, z),
              section: foot.sample.section,
              costs,
            };
        }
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
    return { candidates: kept, poor, looked, refused, aims: aims.length };
  }

  return { find, look, image, mirror, at, face, settle, bearing: rests };
}
