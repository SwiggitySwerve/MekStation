/**
 * An arm, leg or head that was blown off whole. The record lists it as lost but
 * keeps the structure it had, where a destroyed one has none. The workshop puts
 * it back on, with what was mounted in it. Rules: repair/RULES.md.
 */
import type { IRepairTicket } from '@/types/campaign/RepairTicket';
import type { IUnitCombatState } from '@/types/campaign/UnitCombatState';
import type { IUnitCombatDelta } from '@/types/combat/CombatOutcome';

import { getArmForSideTorso } from '@/utils/gameplay/torsoLoss';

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

/**
 * The result for a side that does not hold the field: its limbs were not found,
 * so they are destroyed (MekHQ e7adc2c6f ResolveScenarioTracker.java:792-818).
 */
export function withLimbsLeftBehind(delta: IUnitCombatDelta): IUnitCombatDelta {
  const none = Object.fromEntries(
    blownOffLimbs({
      destroyedLocations: delta.destroyedLocations,
      currentStructurePerLocation: delta.internalsRemaining,
    }).map((place) => [place, 0]),
  );
  return {
    ...delta,
    armorRemaining: { ...delta.armorRemaining, ...none },
    internalsRemaining: { ...delta.internalsRemaining, ...none },
  };
}

/** Whether the ticket puts a limb back on that was blown off. */
export const reattachesLimb = ({
  componentName,
  location,
}: IRepairTicket): boolean =>
  location !== undefined && componentName === blownOffName(location);

/**
 * The destroyed side torso that has to be rebuilt before this ticket can put
 * the arm back on or rebuild it, as in MekHQ e7adc2c6f (MekLocation.java:708-711,
 * MissingMekLocation.java:227-235).
 */
export function torsoToRebuildFirst(
  { destroyedLocations }: Pick<IUnitCombatState, 'destroyedLocations'>,
  ticket: IRepairTicket,
): string | undefined {
  const { kind, location } = ticket;
  return location &&
    destroyedLocations.includes(location) &&
    (kind === 'structure' || reattachesLimb(ticket))
    ? destroyedLocations.find((place) => getArmForSideTorso(place) === location)
    : undefined;
}

/**
 * The locations still lost once this structure ticket is done. Work on the
 * structure of a limb that lies beside the unit does not put it back on.
 */
export const lostAfterStructure = (
  state: IUnitCombatState,
  { location }: IRepairTicket,
): readonly string[] =>
  location && !blownOffLimbs(state).includes(location)
    ? state.destroyedLocations.filter((place) => place !== location)
    : state.destroyedLocations;

/** The record with this ticket's limb back on; the same one for other work. */
export function withLimbReattached(
  state: IUnitCombatState,
  ticket: IRepairTicket,
): IUnitCombatState {
  const { location } = ticket;
  return location &&
    reattachesLimb(ticket) &&
    blownOffLimbs(state).includes(location)
    ? {
        ...state,
        destroyedLocations: state.destroyedLocations.filter(
          (place) => place !== location,
        ),
      }
    : state;
}
