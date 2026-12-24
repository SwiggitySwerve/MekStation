import type { IMovementCapability, IUnitGameState } from '@/types/gameplay';

/**
 * The capability with the battle's gravity, the MP its air and temperature
 * take, and the air a partial wing lifts in; the same object when it already
 * has them. MegaMek 48fcb2f64 PlanetaryConditions.java:592-612: thin air costs
 * hovercraft, VTOLs and WiGEs 2 and high pressure gives them 1; 70 or -50
 * degrees cost vehicles, ProtoMechs and platoons 2.
 */
export function withBattleMovement(
  unit: IUnitGameState,
  capability: IMovementCapability,
): IMovementCapability {
  const gravity = unit.gravity ?? capability.gravity;
  const air =
    capability.conditionsMPLost === undefined ? unit.airConditions : undefined;
  if (!air && gravity === capability.gravity) return capability;
  const onAir = ['hover', 'vtol', 'wige'].includes(
    capability.movementMode ?? '',
  );
  const kind = unit.combatState?.kind;
  const exposed = kind === 'vehicle' || kind === 'proto' || kind === 'platoon';
  return {
    ...capability,
    ...(gravity !== undefined ? { gravity } : {}),
    ...(air
      ? {
          conditionsMPLost:
            (!onAir
              ? 0
              : air.atmosphere === 'thin'
                ? 2
                : air.atmosphere === 'high'
                  ? -1
                  : 0) + (air.temperature !== 'normal' && exposed ? 2 : 0),
        }
      : {}),
    ...(air && air.atmosphere !== 'standard'
      ? { atmosphere: air.atmosphere }
      : {}),
  };
}
