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

/** An order names its bin in the order's `weaponId`. */
const DUMP_ORDER_PREFIX = 'dump-ammo:';

export function ammoDumpOrderId(binId: string): string {
  return `${DUMP_ORDER_PREFIX}${binId}`;
}

/** The bin an order's `weaponId` names, if it orders a dump. */
export function ammoDumpOrderBin(
  weaponId: string | undefined,
): string | undefined {
  return weaponId?.startsWith(DUMP_ORDER_PREFIX)
    ? weaponId.slice(DUMP_ORDER_PREFIX.length)
    : undefined;
}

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
  return Object.values(unit.ammoState ?? {}).some(
    (bin) => bin.dump === 'dumping',
  );
}

/**
 * No running, sprinting or jumping while dumping (MoveStep.java:3915-3930):
 * the faster moves go no further than a walk.
 */
export function withAmmoDumpLimits(
  unit: Bins,
  capability: IMovementCapability,
): IMovementCapability {
  if (!isDumpingAmmo(unit)) return capability;
  const { walkMP } = capability;
  return {
    ...capability,
    runMP: walkMP,
    jumpMP: 0,
    ...(capability.sprintMP !== undefined ? { sprintMP: walkMP } : {}),
    ...(capability.unboostedRunMP !== undefined
      ? { unboostedRunMP: walkMP }
      : {}),
  };
}

/**
 * The explosive bins a 'Mech is dumping when damage lands on a rear torso:
 * each of them explodes (TWDamageManager.java:950-960).
 */
export function dumpingBinsHit(
  unit: Bins,
  locations: readonly string[],
): readonly IAmmoSlotState[] {
  if (!locations.some((location) => /torso_rear$/.test(location))) return [];
  return Object.values(unit.ammoState ?? {}).filter(
    (bin) =>
      bin.dump === 'dumping' && bin.isExplosive && bin.remainingRounds > 0,
  );
}
