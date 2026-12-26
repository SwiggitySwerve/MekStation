/**
 * Equipment that changes a battle unit's movement points. Only
 * `resolveRuntimeMovementCapability` calls these; each records on the
 * capability what it did, so resolving a capability again changes nothing.
 */
import type { IMovementCapability, IUnitGameState } from '@/types/gameplay';

import { isTSMActive } from '@/types/validation/HeatManagement';

import { isLegLost } from '../legDamage';
import { legLocations } from '../legLocations';
import { hasWorkingMASC, hasWorkingSupercharger } from './movementBoosterState';
import {
  applyActiveMPBoosters,
  applyJumpJetCriticalDamage,
  applyPartialWingJumpBonus,
  withTripleStrengthMyomerWalkMP,
} from './movementCapability';

/**
 * The jump MP the unit's working jets give (Mek.java:2079-2085), recorded on
 * the capability so that resolving it again takes nothing more off. Some
 * catalog entries for a winged 'Mech already count the wing in their jump MP,
 * so with a wing the mounted jets cap it; an improved jet fills two slots.
 */
export function withWorkingJumpJets(
  unit: IUnitGameState,
  capability: IMovementCapability,
): IMovementCapability {
  const destroyed = unit.componentDamage?.jumpJetsDestroyed ?? 0;
  const winged = unit.partialWingJumpBonus !== undefined;
  if (
    capability.workingJumpJetMP !== undefined ||
    (!winged && destroyed <= 0)
  ) {
    return capability;
  }
  const mounted = winged ? mountedJumpJets(unit) : 0;
  const fromJets =
    mounted > 0
      ? { ...capability, jumpMP: Math.min(capability.jumpMP, mounted) }
      : capability;
  const working = applyJumpJetCriticalDamage(fromJets, destroyed);
  return { ...working, workingJumpJetMP: working.jumpMP };
}

function mountedJumpJets(unit: IUnitGameState): number {
  const slots = Object.values(unit.criticalSlotManifest ?? {})
    .flat()
    .filter((slot) => slot.componentType === 'jump_jet');
  const improved = slots.filter((slot) => /improved/i.test(slot.componentName));
  return Math.floor(slots.length - improved.length / 2);
}

/**
 * A partial wing lengthens a jump that working jets already give
 * (Mek.java:1854-1862); `partialWingJumpBonus` is what its slots still allow.
 */
export function withPartialWing(
  unit: IUnitGameState,
  capability: IMovementCapability,
): IMovementCapability {
  // High pressure lifts a heavy 'Mech's wing 1 further (Mek.java:1955-1962).
  const whole = unit.partialWingJumpBonus;
  const denser =
    whole &&
    unit.airConditions?.atmosphere === 'high' &&
    (unit.tonnage ?? 0) > 55
      ? 1
      : 0;
  return capability.partialWingJumpBonus === undefined
    ? applyPartialWingJumpBonus(capability, whole && whole + denser)
    : capability;
}

/**
 * Standard Triple Strength Myomer walks 2 MP further at heat 9 or more
 * (industrial TSM never does). A biped or tripod needs every leg
 * (BipedMek.java:192-201, TripodMek.java:229-233) and no tracks; a quad may
 * lose one leg and gets nothing on tracks or wheels (QuadMek.java:201-215).
 * The heat MP penalty is taken off later, by whoever spends the MP. The bonus
 * is recorded on the capability so that resolving it again adds nothing.
 */
export function withActiveTSM(
  unit: IUnitGameState,
  capability: IMovementCapability,
): IMovementCapability {
  if (
    unit.hasTSM !== true ||
    !isTSMActive(unit.heat) ||
    capability.tsmWalkBonus !== undefined ||
    capability.movementMode === 'tracked' ||
    (unit.isQuad === true && capability.movementMode === 'wheeled')
  ) {
    return capability;
  }
  const legs = legLocations({ isQuad: unit.isQuad, isTripod: true });
  const lost = legs.filter((leg) => isLegLost(unit, leg));
  if (lost.length > (unit.isQuad ? 1 : 0)) return capability;
  return withTripleStrengthMyomerWalkMP(capability);
}

/** Count an armed MASC or Supercharger. */
export function withArmedBoosters(
  unit: IUnitGameState,
  capability: IMovementCapability,
): IMovementCapability {
  const boosted = applyActiveMPBoosters(
    capability,
    unit.activeMASC && hasWorkingMASC(unit),
    unit.activeSupercharger && hasWorkingSupercharger(unit),
  );
  // A vehicle sprints no further than it runs (Tank.java:1583-1594).
  return unit.combatState?.kind === 'vehicle' && boosted !== capability
    ? { ...boosted, sprintMP: boosted.runMP }
    : boosted;
}
