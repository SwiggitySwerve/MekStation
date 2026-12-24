/**
 * Why a damaged unit must stay at home until it is repaired. The one owner of
 * that rule: every place that deploys a campaign unit asks here.
 *
 * MekHQ e7adc2c6f Unit.java:1012-1031 (`isFunctional`, asked first by
 * `checkDeployment`, Unit.java:1660-1662): a 'Mech is not functional without
 * its center torso or head, with more than two engine hits, or with any
 * cockpit hit. Its rules for vehicles and other units are not applied here.
 *
 * Such a unit is damaged, not destroyed: repairing the cause clears the answer.
 */
import { ENGINE_DESTRUCTION_THRESHOLD } from '@/utils/gameplay/criticalHitResolution/constants';

import {
  isCenterTorso,
  type IDestroyedComponent,
  type IUnitCombatState,
  type IUnitMaxState,
} from './UnitCombatState';

/** Battles write `head`; hand-made and older records may write `HD`. */
const isHead = (location: string): boolean =>
  location === 'head' || location === 'HD';

/**
 * A recorded system, by the type battles and maintenance write, or by the name
 * alone in older records.
 */
const isSystem = (
  { componentType, name }: IDestroyedComponent,
  type: string,
  typeName: string,
): boolean => componentType === type || name === typeName;

/** The sentence that keeps the unit home, or undefined when nothing does. */
export function whyUnitStaysHome(
  state: IUnitCombatState,
  maxState?: IUnitMaxState,
): string | undefined {
  // An old or partial record without locations says nothing about damage.
  if (!state.currentStructurePerLocation) return undefined;
  // Only a 'Mech has a center torso.
  const mech = [
    ...Object.keys(state.currentStructurePerLocation),
    ...Object.keys(maxState?.maxStructurePerLocation ?? {}),
    ...state.destroyedLocations,
  ].some(isCenterTorso);
  if (!mech) return undefined;
  const lost = new Set([
    ...state.destroyedLocations,
    ...Object.entries(state.currentStructurePerLocation)
      .filter(([, points]) => points <= 0)
      .map(([location]) => location),
  ]);
  if (Array.from(lost).some(isCenterTorso))
    return "The center torso is gone, so this 'Mech cannot go out.";
  if (Array.from(lost).some(isHead))
    return "The head is gone. Rebuild it before this 'Mech goes out.";
  // Engine slots hit, and those gone with their location, each counted once.
  const engineSlots = new Set([
    ...state.destroyedComponents
      .filter((part) => isSystem(part, 'engine', 'Engine'))
      .flatMap((part) =>
        (part.hits ?? [{ location: part.location, slotIndex: part.slot }]).map(
          ({ location, slotIndex }) => `${location}:${slotIndex}`,
        ),
      ),
    ...(maxState?.mountedParts ?? [])
      .filter(
        ({ componentType, location }) =>
          componentType === 'engine' && lost.has(location),
      )
      .map(({ location, slotIndex }) => `${location}:${slotIndex}`),
  ]);
  if (engineSlots.size >= ENGINE_DESTRUCTION_THRESHOLD)
    return "The engine has taken three hits. Repair it before this 'Mech goes out.";
  if (
    state.destroyedComponents.some((part) =>
      isSystem(part, 'cockpit', 'Cockpit'),
    )
  )
    return "The cockpit is broken. Repair it before this 'Mech goes out.";
  return undefined;
}
