import type {
  IHexCoordinate,
  IHexGrid,
  IMovementCapability,
  IMovementStackingDecision,
  IUnitGameState,
} from '@/types/gameplay';

import { coordToKey, hexNeighbors } from '../hexMath';
import { groundedDropShipFootprint } from '../unitFootprint';
import {
  isGroundedDropShipOccupant,
  isMovementOccupant,
  movementStackingDecision,
  type IMovementStackingUnit,
} from './stacking';

type CapabilityLookup =
  | ReadonlyMap<string, IMovementCapability>
  | ((unitId: string) => IMovementCapability | undefined | null);

/**
 * Project only the supplied units (the visible subset for a fog preview).
 * Rebuild per actor from the current positions. Scalar ids remain display
 * hints. Movement uses the complete set of occupants, even on shared starts.
 * MegaMek 48fcb2f64, Compute.java:567-727, Dropship.java:581-589.
 */
export function gridWithUnitOccupants(
  grid: IHexGrid,
  units: Readonly<Record<string, IUnitGameState>> | readonly IUnitGameState[],
  mover?: IUnitGameState,
  capabilities?: CapabilityLookup,
): IHexGrid {
  const entry = (unit: IUnitGameState): IMovementStackingUnit => ({
    unit,
    capability:
      typeof capabilities === 'function'
        ? (capabilities(unit.id) ?? undefined)
        : capabilities?.get(unit.id),
  });
  const occupants = new Map<string, IMovementStackingUnit[]>();
  const place = (coord: IHexCoordinate, item: IMovementStackingUnit) => {
    const key = coordToKey(coord);
    if (!grid.hexes.has(key)) return;
    const current = occupants.get(key);
    if (current) current.push(item);
    else occupants.set(key, [item]);
  };
  for (const unit of Object.values(units)) {
    if (!isMovementOccupant(unit)) continue;
    const item = entry(unit);
    const footprint = isGroundedDropShipOccupant(unit)
      ? groundedDropShipFootprint(unit.position)
      : [unit.position];
    for (const hex of footprint) place(hex, item);
  }

  const hexes = new Map(grid.hexes);
  for (const [key, hex] of hexes) {
    const occupantId = occupants.get(key)?.[0].unit.id ?? null;
    if (occupantId !== hex.occupantId) hexes.set(key, { ...hex, occupantId });
  }
  if (!mover) return { ...grid, hexes, movementOccupancy: undefined };

  const actor = entry(mover);
  const byHex = new Map<string, IMovementStackingDecision>();
  for (const [key, group] of occupants) {
    byHex.set(key, movementStackingDecision(actor, group));
  }
  if (isGroundedDropShipOccupant(mover)) {
    // The ship must be able to land in every covered hex. Check the
    // stacking limits per hex, never as a single seven-hex population.
    for (const [key, decision] of [...byHex]) {
      if (decision.canEndGround && decision.canEndJump) continue;
      const coord = hexes.get(key)!.coord;
      for (const center of hexNeighbors(coord)) {
        const id = coordToKey(center);
        if (!hexes.has(id)) continue;
        const current = byHex.get(id) ?? movementStackingDecision(actor, []);
        byHex.set(id, {
          ...current,
          canEndGround: current.canEndGround && decision.canEndGround,
          canEndJump: current.canEndJump && decision.canEndJump,
        });
      }
    }
  }
  return {
    ...grid,
    hexes,
    movementOccupancy: { unitId: mover.id, origin: mover.position, byHex },
  };
}
