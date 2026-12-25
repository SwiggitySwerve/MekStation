/**
 * Which ammunition a unit can still use: the one answer for fire, orders, the
 * computer, the rounds on screen, dumping, heat explosions and the campaign.
 * A bin goes with its location, destroyed or breached, and with its critical
 * slot (MegaMek 48fcb2f64a1b Mounted.java:986-991, Entity.java:13871-13943).
 *
 * The state keeps what the bin held, as recorded battles have it. The answer
 * lists it as empty rather than leaving it out, because a weapon with no bin
 * at all can pass for one that needs none.
 */
import type { IAmmoSlotState, IUnitGameState } from '@/types/gameplay';

import { canonicalWeaponMountLocation } from '../hullDownRestrictions';

type Ammunition = Record<string, IAmmoSlotState>;

/** What says which bins are gone. */
type BinDamage = Partial<
  Pick<
    IUnitGameState,
    | 'componentDamage'
    | 'criticalSlotManifest'
    | 'destroyedEquipment'
    | 'destroyedLocations'
  >
>;

/** The bins of destroyed or missing critical slots. */
function binsOfLostSlots(
  manifest: IUnitGameState['criticalSlotManifest'],
): readonly string[] {
  return Object.values(manifest ?? {}).flatMap((slots) =>
    slots.flatMap(({ ammoBinId, destroyed, missing }) =>
      ammoBinId && (destroyed || missing) ? [ammoBinId] : [],
    ),
  );
}

/** `ammunition` with every bin the damage took listed as empty. */
export function usableBins(
  ammunition: Ammunition | undefined,
  damage: BinDamage | undefined,
): Ammunition | undefined {
  if (!ammunition || !damage) return ammunition;
  const places = new Set(
    [
      ...(damage.destroyedLocations ?? []),
      ...(damage.componentDamage?.breachedLocations ?? []),
    ].map(canonicalWeaponMountLocation),
  );
  const lost = new Set([
    ...(damage.destroyedEquipment ?? []),
    ...binsOfLostSlots(damage.criticalSlotManifest),
  ]);
  if (places.size === 0 && lost.size === 0) return ammunition;
  return Object.fromEntries(
    Object.entries(ammunition).map(([id, bin]) => {
      const place = canonicalWeaponMountLocation(bin.location);
      if (!lost.has(bin.binId) && !(place && places.has(place)))
        return [id, bin];
      const { dump: _, ...rest } = bin;
      return [id, { ...rest, remainingRounds: 0 }];
    }),
  );
}

type AmmoCarrier = Pick<IUnitGameState, 'ammoState'> & BinDamage;

/** One unit state is asked for each weapon at each target and hex. */
const answers = new WeakMap<AmmoCarrier, Ammunition>();

/** The unit's ammunition as it can use it now. */
export function usableAmmo(
  unit: AmmoCarrier | null | undefined,
): Ammunition | undefined {
  if (!unit?.ammoState) return undefined;
  const known = answers.get(unit);
  if (known) return known;
  const usable = usableBins(unit.ammoState, unit);
  if (usable) answers.set(unit, usable);
  return usable;
}
