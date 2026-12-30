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

export interface IFittedWeapon {
  readonly mount: IMiniatureMount;
  readonly seat: IWeaponSeat;
  readonly shape: IWeaponShape;
  readonly frame: IFrame;
  /** Every shape this weapon can have at this point, best first. */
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

/** The usual width times height of each weapon type: the middle one of its
 * shapes, so one odd shape does not move a gun to another port. */
function facesOf(shapes: readonly IWeaponShape[]): Map<ModuleStyle, number> {
  const all = new Map<ModuleStyle, number[]>();
  for (const { style, box } of shapes) {
    const [lo, hi] = box;
    const list = all.get(style) ?? [];
    all.set(style, [...list, (hi[0] - lo[0]) * (hi[2] - lo[2])]);
  }
  return new Map(
    [...all].map(([style, list]) => [
      style,
      list.sort((a, b) => a - b)[Math.floor(list.length / 2)],
    ]),
  );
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
const meet = (a: Box, b: Box): boolean =>
  [0, 1, 2].every(
    (d) => Math.min(a[1][d], b[1][d]) - Math.max(a[0][d], b[0][d]) > TOUCH,
  );

interface IRequest {
  readonly mount: IMiniatureMount;
  readonly style: ModuleStyle;
  readonly seats: readonly {
    readonly seat: IWeaponSeat;
    readonly cost: number;
    readonly options: readonly {
      readonly shape: IWeaponShape;
      readonly frame: IFrame;
      readonly box: Box;
    }[];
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
      return [{ seat, cost: mismatch(seat, style, faces), options }];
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
  const faces = facesOf(shapes);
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

  // Large weapons choose first, so they take the large ports. Where that leaves
  // one without a point, the weapon with the fewest points goes first instead.
  const bulk = ({ style }: IRequest) => faces.get(style) ?? 0;
  const bySize = [...requests].sort((a, b) => bulk(b) - bulk(a));
  const byChoice = [...bySize].sort((a, b) => a.seats.length - b.seats.length);
  const [first, second] = [bySize, byChoice].map((list) =>
    seatAll(list, choices),
  );
  const placed = second.size > first.size ? second : first;
  return {
    weapons: order.flatMap((mount) => placed.get(mount) ?? []),
    leftOff: order.filter((mount) => !placed.has(mount)),
  };
}

function seatAll(
  requests: readonly IRequest[],
  choices: ShapeChoices,
): ReadonlyMap<IMiniatureMount, IFittedWeapon> {
  const placed = new Map<IMiniatureMount, IFittedWeapon>();
  const used = new Set<IWeaponSeat>();
  const boxes: Box[] = [];
  const place = (
    { mount }: IRequest,
    { seat, options }: IRequest['seats'][number],
    free: IRequest['seats'][number]['options'][number],
  ) => {
    const { shape, frame, box } =
      options.find((o) => o.shape.id === choices[seat.id]) ?? free;
    used.add(seat);
    boxes.push(box);
    placed.set(mount, {
      mount,
      seat,
      shape,
      frame,
      options: options.map((o) => o.shape),
    });
  };

  // A stock weapon keeps its own point whatever the order of the list. Those
  // points were checked together, so their boxes need no comparing.
  for (const request of requests) {
    const own = request.seats.find((s) => !s.cost && !used.has(s.seat));
    if (own) place(request, own, own.options[0]);
  }
  // A shape which would run into a neighbor is passed over: no weapon hides
  // another.
  for (const request of requests)
    for (const at of placed.has(request.mount) ? [] : request.seats) {
      if (used.has(at.seat)) continue;
      const free = at.options.find(({ box }) =>
        boxes.every((other) => !meet(box, other)),
      );
      if (!free) continue;
      place(request, at, free);
      break;
    }
  return placed;
}
