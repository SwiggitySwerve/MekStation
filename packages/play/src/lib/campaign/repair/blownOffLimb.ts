/**
 * An arm, leg or head that was blown off whole. The record lists it as lost but
 * keeps the structure it had, where a destroyed one has none. The workshop puts
 * it back on; what was mounted in it is replaced. Rules: repair/RULES.md.
 */
import type { IRepairTicket } from '@/types/campaign/RepairTicket';
import type { IUnitCombatState } from '@/types/campaign/UnitCombatState';

const HEAD = 'head';

/** What the ticket that puts it back on is called. */
export const blownOffName = (location: string): string =>
  location === HEAD ? 'Blown-Off Head' : 'Blown-Off Limb';

/** MekHQ e7adc2c6f MekLocation.java:494-500: 200 minutes a head, 180 a limb. */
export const reattachHours = (location: string): number =>
  (location === HEAD ? 200 : 180) / 60;

/** The limbs that wait to be put back on. */
export function blownOffLimbs({
  destroyedLocations,
  currentStructurePerLocation: structure,
}: Pick<
  IUnitCombatState,
  'currentStructurePerLocation' | 'destroyedLocations'
>): readonly string[] {
  return destroyedLocations.filter(
    (place) =>
      (place === HEAD || /_(arm|leg)$/.test(place)) &&
      (structure[place] ?? 0) > 0,
  );
}

/** The record with this ticket's limb back on; the same one for other work. */
export function withLimbReattached(
  state: IUnitCombatState,
  { componentName, location }: IRepairTicket,
): IUnitCombatState {
  return location &&
    componentName === blownOffName(location) &&
    blownOffLimbs(state).includes(location)
    ? {
        ...state,
        destroyedLocations: state.destroyedLocations.filter(
          (place) => place !== location,
        ),
      }
    : state;
}
