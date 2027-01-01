import type { IGameUnit, IHexCoordinate } from '@/types/gameplay';

import { Facing } from '@/types/gameplay';
import { itemAt } from '@/utils/indexed';

import type { DeployOccupancy, IDeployPlacement } from './deployPlacement';

import { battleSides } from './battleSides';
import {
  angleToFacing,
  coordToKey,
  hexAngle,
  hexDistance,
  hexesInRange,
  hexRing,
} from './hexMath';
import { groundedDropShipFootprint } from './unitFootprint';

const CENTER: IHexCoordinate = { q: 0, r: 0 };

/** `hexRing` starts at the southwest corner; south is its last corner. */
const SOUTH_CORNER = 5;

/**
 * The hex at one place of a side's block: along the ring outward from the
 * side's own point, alternating right and left, then on the next ring inward.
 * Two rows of neighbouring sides never touch.
 */
function blockHex(
  sideIndex: number,
  sideCount: number,
  ring: number,
  place: number,
): IHexCoordinate | undefined {
  let left = place;
  for (let radius = ring; radius * 6 >= sideCount && radius > 0; radius--) {
    const hexes = hexRing(CENTER, radius);
    const width = Math.max(1, Math.floor(hexes.length / sideCount) - 2);
    if (left >= width) {
      left -= width;
      continue;
    }
    const step = Math.ceil(left / 2) * (left % 2 === 0 ? -1 : 1);
    const own =
      SOUTH_CORNER * radius +
      Math.round((sideIndex * hexes.length) / sideCount);
    return itemAt(hexes, (own + step + hexes.length) % hexes.length);
  }
  return undefined;
}

/**
 * Where each unit of a free-for-all battle on a hexagon starts: the sides stand evenly on a
 * ring, the first one south, and every unit faces the middle. The ring grows
 * with the number of sides, so neighbours start about ten hexes apart where
 * the board has room. A unit whose hex is taken by a grounded DropShip gets
 * the nearest free one. With `deployRow` the ring has that radius
 * (`hiddenDeployRow`).
 */
export function freeForAllPlacements(
  units: readonly Pick<IGameUnit, 'side'>[],
  mapRadius: number,
  occupancy?: readonly DeployOccupancy[],
  deployRow?: number,
): readonly IDeployPlacement[] {
  const sides = battleSides(units);
  const ring = Math.min(
    mapRadius,
    deployRow ?? Math.ceil((5 * sides.length) / 3),
  );
  const board = hexesInRange(CENTER, mapRadius);
  const placedOfSide = new Map(sides.map((side) => [side, 0]));
  const wanted = units.map(({ side }) => {
    const place = placedOfSide.get(side) ?? 0;
    placedOfSide.set(side, place + 1);
    return blockHex(sides.indexOf(side), sides.length, ring, place);
  });

  const taken = new Set<string>();
  const positions = new Map<number, IHexCoordinate>();
  const isShip = (index: number) => occupancy?.[index] === 'footprint';
  const cells = (index: number, hex: IHexCoordinate) =>
    isShip(index) ? groundedDropShipFootprint(hex) : [hex];
  const place = (index: number) => {
    const from = wanted[index];
    const fits = (hex: IHexCoordinate) =>
      cells(index, hex).every(
        (cell) =>
          hexDistance(cell, CENTER) <= mapRadius &&
          !taken.has(coordToKey(cell)),
      );
    const hex = from && (fits(from) ? from : nearestHex(board, from, fits));
    if (!hex) throw new Error('Force does not fit its deployment zone');
    positions.set(index, hex);
    for (const cell of cells(index, hex)) taken.add(coordToKey(cell));
  };
  // Ships first: they need seven free hexes together.
  const order = [...units.keys()];
  for (const index of order.filter(isShip)) place(index);
  for (const index of order.filter((each) => !isShip(each))) place(index);

  return order.map((index) => {
    const position = positions.get(index)!;
    return { position, facing: facingMiddle(position) };
  });
}

/** The direction from a hex to the middle of the board. */
export function facingMiddle(position: IHexCoordinate): Facing {
  return coordToKey(position) === coordToKey(CENTER)
    ? Facing.North
    : angleToFacing(hexAngle(position, CENTER));
}

/** hexesInRange has a stable axial order, including ties for nearest. */
export function nearestHex(
  candidates: readonly IHexCoordinate[],
  from: IHexCoordinate,
  accept: (hex: IHexCoordinate) => boolean,
): IHexCoordinate | undefined {
  let best: IHexCoordinate | undefined;
  let distance = Infinity;
  for (const candidate of candidates) {
    const next = hexDistance(candidate, from);
    if (next < distance && accept(candidate)) {
      best = candidate;
      distance = next;
    }
  }
  return best;
}
