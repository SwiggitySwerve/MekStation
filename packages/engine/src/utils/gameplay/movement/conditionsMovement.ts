import type { IMovementCapability, IUnitGameState } from '@/types/gameplay';

/**
 * The capability with the battle's gravity, the MP its air and temperature
 * take, the air a partial wing lifts in and whether the unit's searchlight is
 * on; the same object when it already has them. MegaMek 48fcb2f64
 * PlanetaryConditions.java:592-612: thin air costs
 * hovercraft, VTOLs and WiGEs 2; 70 or -50 degrees cost vehicles, ProtoMechs
 * and platoons 2.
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
  const kind = unit.combatState?.kind;
  const exposed = kind === 'vehicle' || kind === 'proto' || kind === 'platoon';
  return {
    ...capability,
    ...(gravity !== undefined ? { gravity } : {}),
    ...(relit ? { searchlightOn: lightOn ? true : undefined } : {}),
    ...(air
      ? {
          conditionsMPLost:
            (air.atmosphere === 'thin' && onAir ? 2 : 0) +
            (air.temperature !== 'normal' && exposed ? 2 : 0),
        }
      : {}),
    ...(air && air.atmosphere !== 'standard'
      ? { atmosphere: air.atmosphere }
      : {}),
  };
}
