/**
 * An arm or leg that was blown off whole. The record lists it as lost but keeps
 * the structure it had, where a destroyed one has none. The workshop puts it
 * back on; what was mounted in it is replaced. Rules: repair/RULES.md.
 */
import type { IRepairTicket } from '@/types/campaign/RepairTicket';
import type { IUnitCombatState } from '@/types/campaign/UnitCombatState';

/** What the ticket that puts a limb back on is called. */
export const BLOWN_OFF_LIMB = 'Blown-Off Limb';

/** MekHQ e7adc2c6f MekLocation.java:494-500: 180 minutes. */
export const REATTACH_LIMB_HOURS = 3;

/** The limbs that wait to be put back on. */
export function blownOffLimbs({
  destroyedLocations,
  currentStructurePerLocation: structure,
}: Pick<
  IUnitCombatState,
  'currentStructurePerLocation' | 'destroyedLocations'
>): readonly string[] {
  return destroyedLocations.filter(
    (place) => /_(arm|leg)$/.test(place) && (structure[place] ?? 0) > 0,
  );
}

/** The record with this ticket's limb back on; the same one for other work. */
export function withLimbReattached(
  state: IUnitCombatState,
  { componentName, location }: IRepairTicket,
): IUnitCombatState {
  return componentName === BLOWN_OFF_LIMB &&
    location &&
    blownOffLimbs(state).includes(location)
    ? {
        ...state,
        destroyedLocations: state.destroyedLocations.filter(
          (place) => place !== location,
        ),
      }
    : state;
}
