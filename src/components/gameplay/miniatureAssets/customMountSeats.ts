/**
 * Which seats of a table accept custom equipment.
 * @spec openspec/changes/artist-model-hotswap-no-procedural-fallback/specs/unit-sprite-system/spec.md
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type {
  IChassisHardpointTable,
  ISeatHardpoint,
} from '../miniatureHierarchy/hardpoints';

import { applyFrame, invertFrame } from '../miniatureHierarchy/frames';
import { ChassisSource, isPrimarySeat } from '../miniatureHierarchy/hardpoints';
import { clearWaspShin } from './waspShinClearance';

export interface IHardwareSeat extends ISeatHardpoint {
  readonly plugWidth?: number;
}

/** Two parallel, bare plugs on one flange share the space between their
 * axes. Work in seat coordinates, including roll and scale. Keep this
 * allowance stable when equipment or a neighboring section is lost. */
export function customMountSeats(
  table: IChassisHardpointTable,
): IHardwareSeat[] {
  const seats = table.hardpoints.filter(isPrimarySeat);
  if (table.source !== ChassisSource.PREPARED_BODY) return seats;
  const plugs = seats.filter(
    (s) =>
      s.allowed?.length &&
      !s.podFace &&
      !s.barrelFit &&
      !s.saddle &&
      !s.weaponLayouts &&
      !s.emptyCover,
  );
  return seats.map((seat) => {
    if (!plugs.includes(seat)) return clearWaspShin(table.chassisId, seat);
    const rest = seat.anchor.rest;
    let width = Infinity;
    for (const other of plugs) {
      if (
        other === seat ||
        other.section !== seat.section ||
        other.location !== seat.location ||
        other.facing !== seat.facing ||
        other.group !== seat.group
      )
        continue;
      const adjacent = other.anchor.rest;
      if (
        rest.forward.some((n, i) => Math.abs(n - adjacent.forward[i]) > 1e-6) ||
        rest.up.some((n, i) => Math.abs(n - adjacent.up[i]) > 1e-6)
      )
        continue;
      const [x, , z] = applyFrame(invertFrame(rest), adjacent.origin);
      if (Math.abs(z) < 1e-6 && Math.abs(x) > 1e-6)
        width = Math.min(width, Math.abs(x));
    }
    return Number.isFinite(width) ? { ...seat, plugWidth: width * 0.99 } : seat;
  });
}
