/**
 * Which special rounds a target calls for, as MegaMek's computer player picks
 * them (48fcb2f64a1b Princess FireControl.java:3724-3793). Rounds that do the
 * same here as ordinary ones are not told apart.
 */
import { shownHits } from '@/utils/gameplay/crewSeats';
import { heatArmorFor } from '@/utils/gameplay/damage/targetHeat';

import type { IAIStructureState, IAIUnitState } from './types';

/** The heat from which the computer heats a target further (:3767). */
const RUNNING_HOT = 9;

/** Vehicles, ProtoMechs, battle armor and infantry (:3736-3757). */
const SMALL_OR_VEHICLE = new Set(['vehicle', 'proto', 'squad', 'platoon']);

const total = (points: Readonly<Record<string, number>>): number =>
  Object.values(points).reduce((sum, value) => sum + value, 0);

/** The locations that `kind` names and whose structure is damaged. */
function openLocations(
  { internalByLocation, internalMaxByLocation }: IAIStructureState,
  kind: RegExp,
): readonly string[] {
  return Object.entries(internalMaxByLocation)
    .filter(
      ([location, full]) =>
        kind.test(location) && (internalByLocation[location] ?? full) < full,
    )
    .map(([location]) => location);
}

/**
 * Whether a 'Mech is heavily damaged or crippled (Mek.java:6866-6912 and
 * :7014-7068). A battle that did not record its opening armor shows only
 * critical hits and wounds. Lost weapons do not count here.
 */
function isHeavilyDamaged({
  estimatedShotContext,
  structureState,
}: IAIUnitState): boolean {
  const unit = estimatedShotContext?.unit;
  const { componentDamage } = unit ?? {};
  if (
    (unit && shownHits(unit) >= 3) ||
    (componentDamage?.engineHits ?? 0) >= 1 ||
    (componentDamage?.gyroHits ?? 0) >= 1 ||
    (componentDamage?.sensorHits ?? 0) >= 2
  )
    return true;
  if (!structureState) return false;
  const { armorByLocation, armorMaxByLocation } = structureState;
  const head = armorMaxByLocation.head ?? 0;
  return (
    (head > 0 && (armorByLocation.head ?? head) / head <= 0.33) ||
    total(armorByLocation) <= 0.25 * total(armorMaxByLocation) ||
    openLocations(structureState, /_(?:arm|leg)$/).length >= 2 ||
    openLocations(structureState, /_torso$/).some(
      (location) => (armorByLocation[location] ?? 0) < 1,
    )
  );
}

/** Whether an LB-X fires cluster rounds at the target; otherwise slugs. */
export function callsForCluster(target: IAIUnitState): boolean {
  return (
    target.isAirborne === true ||
    SMALL_OR_VEHICLE.has(target.combatStateKind ?? '') ||
    isHeavilyDamaged(target)
  );
}

/** Armor that sheds the heat of infernos (:3672-3676). */
function resistsFire({ estimatedShotContext }: IAIUnitState): boolean {
  const { armorTypeByLocation = {}, combatState } =
    estimatedShotContext?.unit ?? {};
  return (
    (combatState?.kind === 'squad' &&
      combatState.state.fireResistant === true) ||
    Object.values(armorTypeByLocation).some(
      (type) => heatArmorFor(type) === 'heatdissipating',
    )
  );
}

/** Whether more heat hurts the target (:3767-3775). */
export function isRunningHot(target: IAIUnitState): boolean {
  return (
    target.tracksHeat !== false &&
    target.heat >= RUNNING_HOT &&
    !resistsFire(target)
  );
}

/**
 * Whether an SRM launcher fires infernos at the target. MegaMek also fires
 * them at battle armor that resists fire, because it counts as infantry too;
 * they do nothing to it, so here it gets ordinary missiles.
 */
export function callsForInfernos(target: IAIUnitState): boolean {
  return (
    isRunningHot(target) ||
    (SMALL_OR_VEHICLE.has(target.combatStateKind ?? '') && !resistsFire(target))
  );
}
