import type { IMovementCapability, IUnitGameState } from '@/types/gameplay';

import { hasSPA } from '@/utils/gameplay/spaModifiers/canonicalize';

/** The abilities and the capability a platoon's movement reads. */
type Platoon = Pick<IUnitGameState, 'abilities'>;

/**
 * Powered flight: VTOL movement on 2 MP in place of the platoon's own, jump
 * jets included, 1 MP less with support weapons unless its implants carry them
 * (MegaMek 48fcb2f64, ConvInfantry.java:1117-1119 and 1744-1758). Thin air and
 * heat do not touch the figure; gravity does, as on any walking MP. Unlike a
 * VTOL platoon, it cannot land here: nothing records its altitude.
 */
function poweredFlight(
  unit: Platoon,
  capability: IMovementCapability,
  support: boolean,
): IMovementCapability {
  const abilities = unit.abilities ?? [];
  const burdened =
    support &&
    !hasSPA(abilities, 'tsm_implant') &&
    !hasSPA(abilities, 'dermal_armor');
  const walkMP = burdened ? 1 : 2;
  const { infantryTraits: _onFoot, ...rest } = capability;
  return {
    ...rest,
    walkMP,
    runMP: walkMP + capability.runMP - capability.walkMP,
    jumpMP: 0,
    movementMode: 'vtol',
    conditionsMPLost: 0,
  };
}

/**
 * The platoon's movement with its troopers' abilities. Prosthetic wings work
 * only in an atmosphere thicker than trace (ConvInfantry.java:2921-2937):
 * powered flight replaces the movement, and glider wings allow any drop
 * (:2943-2948). Otherwise 1 MP for each ability the platoon's motion qualifies
 * for, held down by field artillery (:1143-1160), running keeping its margin.
 */
export function withInfantryAbilities(
  unit: Platoon,
  capability: IMovementCapability,
): IMovementCapability {
  const traits = capability.infantryTraits;
  const abilities = unit.abilities ?? [];
  const air =
    capability.atmosphere !== 'trace' && capability.atmosphere !== 'vacuum';
  const wings = air ? traits?.wings : undefined;
  if (wings && hasSPA(abilities, 'pl_flight')) {
    return poweredFlight(unit, capability, wings.support === true);
  }
  const glides = wings !== undefined && hasSPA(abilities, 'pl_glider');
  const gain = (traits?.abilityMP ?? []).filter((id) =>
    hasSPA(abilities, id),
  ).length;
  if (gain === 0 && !glides) return capability;
  const walkMP = Math.min(
    capability.walkMP + gain,
    traits?.maxWalkMP ?? Infinity,
  );
  return {
    ...capability,
    ...(glides && { infantryTraits: { ...traits, glides: true } }),
    walkMP,
    runMP: capability.runMP + walkMP - capability.walkMP,
  };
}
