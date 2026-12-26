/**
 * Dumping ammunition. A bin ordered out this turn may still be fired from; it
 * dumps through the next turn and is empty at that turn's end
 * (TWGameManager.java:25320-25345). The turn boundary stands in for MegaMek's
 * end phase.
 */
import type {
  IAmmoSlotState,
  IMovementCapability,
  IUnitGameState,
} from '@/types/gameplay';

import { VehicleLocation } from '@/types/construction/UnitLocation';
import { usableAmmo } from '@/utils/gameplay/ammoTracking/usableBins';

type Bins = Pick<IUnitGameState, 'ammoState'>;

/** The unit with a dump of the bin ordered, or with that order taken back. */
export function withAmmoDumpOrdered<T extends Bins>(
  unit: T,
  binId: string,
  on: boolean,
): T {
  const bin = unit.ammoState?.[binId];
  if (!bin || bin.dump === 'dumping') return unit;
  const { dump: _, ...rest } = bin;
  return {
    ...unit,
    ammoState: {
      ...unit.ammoState,
      [binId]: on ? { ...rest, dump: 'ordered' } : rest,
    },
  };
}

/** The bins as the next turn starts: ordered ones dump, dumped ones are empty. */
export function nextTurnAmmoDump(unit: Bins): Partial<Bins> {
  const bins = Object.values(unit.ammoState ?? {});
  if (!bins.some((bin) => bin.dump)) return {};
  return {
    ammoState: Object.fromEntries(
      bins.map((bin) => {
        const { dump, ...rest } = bin;
        if (dump === 'ordered')
          return [bin.binId, { ...rest, dump: 'dumping' }];
        return [
          bin.binId,
          dump === 'dumping' ? { ...rest, remainingRounds: 0 } : rest,
        ];
      }),
    ),
  };
}

export function isDumpingAmmo(unit: Bins): boolean {
  return Object.values(usableAmmo(unit) ?? {}).some(
    (bin) => bin.dump === 'dumping',
  );
}

/**
 * No running, sprinting or jumping while dumping (MoveStep.java:3915-3930), not
 * even over a distance a walk would cover.
 */
export function withAmmoDumpLimits(
  unit: Bins,
  capability: IMovementCapability,
): IMovementCapability {
  if (!isDumpingAmmo(unit)) return capability;
  return {
    ...capability,
    walkOnly: true as const,
    runMP: 0,
    jumpMP: 0,
    ...(capability.sprintMP !== undefined ? { sprintMP: 0 } : {}),
    ...(capability.unboostedRunMP !== undefined ? { unboostedRunMP: 0 } : {}),
  };
}

/**
 * The explosive bins a unit is dumping when damage lands on a 'Mech's rear
 * torso (TWDamageManager.java:950-960) or a vehicle's rear (:1725-1740): each
 * of them explodes.
 */
export function dumpingBinsHit(
  unit: Bins,
  locations: readonly string[],
): readonly IAmmoSlotState[] {
  const rear = (location: string) =>
    /torso_rear$/.test(location) || location === VehicleLocation.REAR;
  if (!locations.some(rear)) return [];
  return Object.values(usableAmmo(unit) ?? {}).filter(
    (bin) =>
      bin.dump === 'dumping' && bin.isExplosive && bin.remainingRounds > 0,
  );
}
