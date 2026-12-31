/**
 * Puts a loadout's weapons on the connection points of a body. It draws only
 * the weapons it is given, each in its own location and facing, and says which
 * it could not place.
 * @spec docs/miniature-weapon-mounts.md
 */
import type { ModuleStyle } from '../miniatureAssets/weapons';
import type { IMiniatureMount } from '../miniatureWorkshop/loadout/types';

import { parseStyle } from '../miniatureAssets/weapons/styles';
import { gunFactors } from '../miniatureAssets/weaponSize';
import { weaponModuleStyle } from '../miniatureAssets/weaponStyle';
import {
  applyFrame,
  type FrameVec3,
  type IFrame,
} from '../miniatureHierarchy/frames';
import {
  WEAPON_FITTINGS,
  type IWeaponSeat,
  type IWeaponShape,
} from './fittings';
import { seatedFrame } from './seatFrame';
import { usualWeaponFaces } from './weaponFaces';

export interface IFittedWeapon {
  readonly mount: IMiniatureMount;
  readonly seat: IWeaponSeat;
  readonly shape: IWeaponShape;
  readonly frame: IFrame;
  /** Every shape this weapon can have here without running into another one:
   * its usual shape, then the others, best first. */
  readonly options: readonly IWeaponShape[];
}

export interface IWeaponFit {
  readonly weapons: readonly IFittedWeapon[];
  /** Weapons with no free point, or no shape which suits the one left. */
  readonly leftOff: readonly IMiniatureMount[];
}

/** The player's shapes: point id to shape id. */
export type ShapeChoices = Readonly<Record<string, string | undefined>>;

/** A weapon type without shapes of its own borrows those of its nearest kin. */
const KIN: Readonly<Record<string, string | undefined>> = {
  rotary: 'autocannon',
  rocket: 'missile',
};

/** The modelled style of its family nearest to this one. The caliber or tube
 * count shows most, then the variant, where a plain gun stands in for a rare
 * one, then the size. */
export function modelledStyle(
  style: ModuleStyle,
  modelled: readonly ModuleStyle[],
): ModuleStyle | undefined {
  if (modelled.includes(style)) return style;
  const want = parseStyle(style);
  const family = KIN[want.family] ?? want.family;
  const ranked = modelled
    .map((other) => ({ other, have: parseStyle(other) }))
    .filter(({ have }) => have.family === family)
    .map(({ other, have }) => ({
      other,
      variant: have.variant === want.variant ? 0 : have.variant ? 2 : 1,
      rating: Math.abs((have.rating ?? 0) - (want.rating ?? 0)),
      size: Math.abs(have.size - want.size),
    }));
  ranked.sort(
    (a, b) => a.rating - b.rating || a.variant - b.variant || a.size - b.size,
  );
  return ranked[0]?.other;
}

/** How far a weapon is from what a point was made for: mostly how much larger
 * or smaller it is, so a heavy gun takes the heavy gun's port. The points of
 * the stock weapons fill first, so a design leaves no port bare. */
function mismatch(
  { style: made }: IWeaponSeat,
  style: ModuleStyle,
  faces: ReadonlyMap<ModuleStyle, number>,
): number {
  if (made === style) return 0;
  if (!made) return 20;
  const [own, stock] = [faces.get(style), faces.get(made)];
  const ratio = own && stock ? Math.abs(Math.log(own / stock)) : 1;
  const kin = parseStyle(made).family === parseStyle(style).family;
  return 0.01 + ratio + (kin ? 0 : 0.35);
}

/** Boxes may touch by this much, in body units, as neighbors' rims do. */
const TOUCH = 0.3;
type Box = readonly [number[], number[]];

function boxOf(shape: IWeaponShape, frame: IFrame): Box {
  const [lo, hi] = shape.box;
  const corners = Array.from({ length: 8 }, (_, i) =>
    applyFrame(frame, [
      (i & 1 ? hi : lo)[0],
      (i & 2 ? hi : lo)[1],
      (i & 4 ? hi : lo)[2],
    ] as FrameVec3),
  );
  const axis = (pick: typeof Math.min) =>
    [0, 1, 2].map((d) => pick(...corners.map((c) => c[d])));
  return [axis(Math.min), axis(Math.max)];
}
/** How deep two boxes reach into each other. Below zero they are apart. */
const depth = (a: Box, b: Box): number =>
  Math.min(
    ...[0, 1, 2].map(
      (d) => Math.min(a[1][d], b[1][d]) - Math.max(a[0][d], b[0][d]),
    ),
  );

interface ICandidate {
  readonly shape: IWeaponShape;
  readonly frame: IFrame;
  readonly box: Box;
}

interface IRequest {
  readonly mount: IMiniatureMount;
  readonly style: ModuleStyle;
  readonly seats: readonly {
    readonly seat: IWeaponSeat;
    readonly cost: number;
    readonly options: readonly ICandidate[];
    /** Options for automatic placement. The player can still pick any
     * compatible housing after the points are settled. */
    readonly defaults: readonly ICandidate[];
  }[];
}

/** The points which can take this weapon, the closest match first. */
function openSeats(
  { mount, style }: Omit<IRequest, 'seats'>,
  seats: readonly IWeaponSeat[],
  shapes: readonly IWeaponShape[],
  tonnage: number,
  faces: ReadonlyMap<ModuleStyle, number>,
): IRequest['seats'] {
  const scale = gunFactors(style, { tonnage }).across;
  return seats
    .filter(
      (seat) =>
        seat.location === mount.location &&
        !!seat.rear === !!mount.isRearMounted,
    )
    .flatMap((seat) => {
      const options = seat.fits.flatMap((i) => {
        const shape = shapes[i];
        if (shape?.style !== style) return [];
        const frame = seatedFrame(seat, shape.contacts, scale);
        return frame ? [{ shape, frame, box: boxOf(shape, frame) }] : [];
      });
      if (!options.length) return [];
      return [
        {
          seat,
          cost: mismatch(seat, style, faces),
          options,
          defaults: options,
        },
      ];
    })
    .sort((a, b) => a.cost - b.cost);
}

export function fitWeapons(
  seats: readonly IWeaponSeat[],
  loadout: readonly IMiniatureMount[],
  tonnage: number,
  choices: ShapeChoices = {},
  shapes: readonly IWeaponShape[] = WEAPON_FITTINGS.shapes,
): IWeaponFit {
  const faces = usualWeaponFaces(shapes);
  const modelled = [...faces.keys()];
  const order: IMiniatureMount[] = [];
  const requests: IRequest[] = [];
  for (const mount of loadout) {
    const asked = weaponModuleStyle(mount);
    if (!asked) continue;
    order.push(mount);
    const style = modelledStyle(asked, modelled);
    if (!style || !mount.location) continue;
    const request = { mount, style };
    requests.push({
      ...request,
      seats: openSeats(request, seats, shapes, tonnage, faces),
    });
  }

  const bulk = ({ style }: IRequest) => faces.get(style) ?? 0;
  const bySize = [...requests].sort((a, b) => bulk(b) - bulk(a));
  const placed = shaped(placeWeapons(bySize), choices);
  return {
    weapons: order.flatMap((mount) => placed.get(mount) ?? []),
    leftOff: order.filter((mount) => !placed.has(mount)),
  };
}

interface IPlaced {
  readonly seat: IWeaponSeat;
  readonly options: readonly ICandidate[];
  readonly usual: ICandidate;
}

/** Try the large guns first, then the ones with the fewest possible points. */
function bestLayout(bySize: readonly IRequest[]) {
  const first = seatAll(bySize);
  if (first.size === bySize.length) return first;
  const byChoice = [...bySize].sort((a, b) => a.seats.length - b.seats.length);
  const second = seatAll(byChoice);
  return second.size > first.size ? second : first;
}

/** A new compact housing can make a narrow point look available to a pulse
 * laser and displace another weapon. Keep a complete full-size layout. Only
 * count compact ports in the search when they put more guns on the body. */
function placeWeapons(bySize: readonly IRequest[]) {
  if (!bySize.some((r) => r.style === 'pulse.s1')) return bestLayout(bySize);
  const regular = bySize.map((request) => {
    if (request.style !== 'pulse.s1') return request;
    const seats = request.seats.flatMap((at) => {
      const defaults = at.options.filter(
        ({ shape }) =>
          shape.id !== 'pulse-deck-wing' && shape.id !== 'pulse-cheek-plate',
      );
      return defaults.length ? [{ ...at, defaults }] : [];
    });
    return { ...request, seats };
  });
  const usual = bestLayout(regular);
  if (usual.size === bySize.length) return usual;
  const compact = bestLayout(bySize);
  return compact.size > usual.size ? compact : usual;
}

/** Every weapon on its point in its usual shape. */
function seatAll(
  requests: readonly IRequest[],
): ReadonlyMap<IMiniatureMount, IPlaced> {
  const placed = new Map<IMiniatureMount, IPlaced>();
  const used = new Set<IWeaponSeat>();
  const boxes: Box[] = [];
  const place = (
    { mount }: IRequest,
    { seat, options }: IRequest['seats'][number],
    usual: ICandidate,
  ) => {
    used.add(seat);
    boxes.push(usual.box);
    placed.set(mount, { seat, options, usual });
  };

  // A stock weapon keeps its own point whatever the order of the list. Those
  // points were checked together, so their boxes need no comparing.
  for (const request of requests) {
    const own = request.seats.find((s) => !s.cost && !used.has(s.seat));
    if (own) place(request, own, own.defaults[0]);
  }
  // A shape which would run into a neighbor is passed over: no weapon hides
  // another.
  for (const request of requests)
    for (const at of placed.has(request.mount) ? [] : request.seats) {
      if (used.has(at.seat)) continue;
      const free = at.defaults.find(({ box }) =>
        boxes.every((other) => depth(box, other) <= TOUCH),
      );
      if (!free) continue;
      place(request, at, free);
      break;
    }
  return placed;
}

/** The player's shapes, where they fit. The points are settled by then, so a
 * choice changes one weapon and no other. */
function shaped(
  placed: ReadonlyMap<IMiniatureMount, IPlaced>,
  choices: ShapeChoices,
): ReadonlyMap<IMiniatureMount, IFittedWeapon> {
  const all = [...placed.values()];
  const worn = new Map(all.map((at) => [at, at.usual]));
  // It must clear what each neighbor wears and its usual shape, so any choice
  // can be taken back. Usual shapes which already touch may touch as much.
  const clear = (at: IPlaced, { box }: ICandidate): boolean =>
    all.every((other) => {
      const limit = Math.max(TOUCH, depth(at.usual.box, other.usual.box));
      return (
        other === at ||
        [other.usual, worn.get(other)!].every(
          (next) => depth(box, next.box) <= limit,
        )
      );
    });
  for (const at of all) {
    const wanted = at.options.find((o) => o.shape.id === choices[at.seat.id]);
    if (wanted && clear(at, wanted)) worn.set(at, wanted);
  }
  return new Map(
    [...placed].map(([mount, at]) => {
      const { shape, frame } = worn.get(at)!;
      const others = at.options.filter((o) => o !== at.usual && clear(at, o));
      const options = [at.usual, ...others].map((o) => o.shape);
      return [mount, { mount, seat: at.seat, shape, frame, options }];
    }),
  );
}
