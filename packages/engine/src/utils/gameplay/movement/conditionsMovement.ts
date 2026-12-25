import type { IMovementCapability, IUnitGameState } from '@/types/gameplay';

import { hasSPA } from '@/utils/gameplay/spaModifiers/canonicalize';

/**
 * MP the wind takes from troops on land (MegaMek 48fcb2f64): 1 from a platoon
 * in a moderate gale, 2 in a strong one, which costs battle armor 1
 * (PlanetaryConditions.java:558-586). A platoon jumps 1 hex less in the one
 * and not at all in the other (ConvInfantry.java:1767-1776). An Environmental
 * Specialist (Wind) has 1 of it back in clear weather, but a platoon left with
 * nothing in a strong gale stays there (ConvInfantry.java:1188-1199,
 * BattleArmor.java:475-481).
 */
function windLoss(
  unit: IUnitGameState,
  { walkMP, jumpMP, movementMode }: IMovementCapability,
): { readonly walk: number; readonly jump: number } {
  const { wind = 'none', precipitation } = unit.airConditions ?? {};
  const platoon = unit.combatState?.kind === 'platoon';
  if (
    wind === 'none' ||
    !(platoon || unit.combatState?.kind === 'squad') ||
    movementMode === 'umu' ||
    movementMode === 'submarine'
  ) {
    return { walk: 0, jump: 0 };
  }
  const strong = wind === 'strong';
  const specialist =
    hasSPA(unit.abilities ?? [], 'env_specialist') &&
    unit.designatedEnvironment?.toLowerCase() === 'wind';
  const less = specialist ? 0 : 1;
  // A flying platoon moves on its jumping MP.
  if (platoon && movementMode === 'vtol')
    return { walk: strong ? walkMP : less, jump: 0 };
  const jump = !platoon ? 0 : strong ? jumpMP : less;
  const walk = platoon ? (strong ? 2 : 1) : strong ? 1 : 0;
  const regained =
    specialist &&
    precipitation === 'none' &&
    walk > 0 &&
    (!platoon || !strong || walkMP > walk);
  return { walk: regained ? walk - 1 : walk, jump };
}

/**
 * The capability with the battle's gravity, the MP its air and temperature
 * take, the air a partial wing lifts in and whether the unit's searchlight is
 * on; the same object when it already has them. MegaMek 48fcb2f64
 * PlanetaryConditions.java:592-612: thin air costs hovercraft, VTOLs and WiGEs
 * 2 and high pressure gives them 1; 70 or -50 degrees cost vehicles, ProtoMechs
 * and platoons 2, but not a platoon trained for hostile planets.
 */
export function withBattleMovement(
  unit: IUnitGameState,
  capability: IMovementCapability,
): IMovementCapability {
  const recorded = unit.gravity ?? capability.gravity;
  // Low gravity never makes a ProtoMech faster (ProtoMek.java:273-275,496).
  const gravity =
    recorded !== undefined && unit.combatState?.kind === 'proto'
      ? Math.max(1, recorded)
      : recorded;
  const air =
    capability.conditionsMPLost === undefined ? unit.airConditions : undefined;
  const lightOn = unit.searchlight === 'on';
  const relit = lightOn !== (capability.searchlightOn === true);
  if (!air && !relit && gravity === capability.gravity) return capability;
  const onAir = ['hover', 'vtol', 'wige'].includes(
    capability.movementMode ?? '',
  );
  const { combatState } = unit;
  const exposed =
    combatState?.kind === 'vehicle' ||
    combatState?.kind === 'proto' ||
    (combatState?.kind === 'platoon' && !combatState.state.xct);
  const wind = windLoss(unit, capability);
  return {
    ...capability,
    ...(gravity !== undefined ? { gravity } : {}),
    ...(relit ? { searchlightOn: lightOn ? true : undefined } : {}),
    ...(air
      ? {
          conditionsMPLost:
            (!onAir
              ? 0
              : air.atmosphere === 'thin'
                ? 2
                : air.atmosphere === 'high'
                  ? -1
                  : 0) +
            (air.temperature !== 'normal' && exposed ? 2 : 0) +
            wind.walk,
          ...(wind.jump === 0
            ? {}
            : wind.jump === capability.jumpMP
              ? { jumpMP: 0 }
              : { windJumpMPLost: wind.jump }),
        }
      : {}),
    ...(air && air.atmosphere !== 'standard'
      ? { atmosphere: air.atmosphere }
      : {}),
  };
}
