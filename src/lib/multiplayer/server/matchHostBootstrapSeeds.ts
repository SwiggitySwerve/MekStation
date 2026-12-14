import type { IAdaptedUnit } from '@/engine/types';
import type {
  GameSide,
  IGameConfig,
  IGameUnit,
} from '@/types/gameplay/GameSessionInterfaces';

import { detachCustomCombatSnapshot } from '@/engine/InteractiveSession.recovery';
import { gameUnitsWithAdaptedCombatSeeds } from '@/engine/InteractiveSession.setup';
import { environmentalConditionsSchema } from '@/lib/events/replay/CombatLifecycleSharedSchemas';
import { weaponLocationByIdFromWeapons } from '@/simulation/runner/UnitHydrationState';
import { UnitType } from '@/types/unit/BattleMechInterfaces';

import type { IMatchUnitBootstrapEntry } from './IMatchStore';

/**
 * Validate and defensively clone server-host environmental conditions through
 * the strict `GameCreated` replay schema owner (`environmentalConditionsSchema`).
 * Fails closed on unknown keys, invalid enum values, or non-finite gravity.
 */
export function parseBootstrapEnvironmentalConditions(
  conditions: IGameConfig['environmentalConditions'] | undefined,
): IGameConfig['environmentalConditions'] | undefined {
  if (conditions === undefined) {
    return undefined;
  }
  const parsed = environmentalConditionsSchema.safeParse(conditions);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `${issue.path.join('.') || '<root>'}: ${issue.message}`)
      .join('; ');
    throw new TypeError(
      `Invalid bootstrap environmentalConditions: ${details}`,
    );
  }
  return { ...parsed.data };
}

/**
 * Resolve a represented `UnitType` enum value from an adapted unit without
 * assuming unsupported unit families or stamping non-Mech types whose required
 * family initialization payload is absent.
 */
function resolvedRepresentedUnitType(
  unit: IGameUnit,
  adapted: IAdaptedUnit,
): UnitType | undefined {
  if (unit.unitType !== undefined) {
    return undefined;
  }
  switch (adapted.unitType) {
    case UnitType.BATTLEMECH:
    case UnitType.OMNIMECH:
    case UnitType.INDUSTRIALMECH:
      return adapted.unitType;
    case UnitType.VEHICLE:
    case UnitType.SUPPORT_VEHICLE:
    case UnitType.VTOL:
      return unit.vehicleInit !== undefined ? adapted.unitType : undefined;
    case UnitType.AEROSPACE:
    case UnitType.CONVENTIONAL_FIGHTER:
    case UnitType.SMALL_CRAFT:
      return unit.aerospaceInit !== undefined ? adapted.unitType : undefined;
    default:
      return undefined;
  }
}

/**
 * Splice adapted combat seeds, represented `unitType`, and mounted
 * `weaponLocationById` onto host `IGameUnit` records without mutating inputs.
 *
 * Delegates armor/structure/ammo/manifest/family-init seeding to the existing
 * `gameUnitsWithAdaptedCombatSeeds` owner and weapon-location projection to
 * `weaponLocationByIdFromWeapons`. Under fog of war, `fogOfWar.ts` redacts
 * `weaponLocationById` alongside `customUnitDefinition`, `criticalSlotManifest`,
 * and `ammoConstruction` for all non-owners including spectators.
 */
export function seedHostGameUnitsFromAdapted(
  gameUnits: readonly IGameUnit[],
  playerUnits: readonly IAdaptedUnit[],
  opponentUnits: readonly IAdaptedUnit[],
): readonly IGameUnit[] {
  const baseSeeded = gameUnitsWithAdaptedCombatSeeds(
    gameUnits,
    playerUnits,
    opponentUnits,
  );
  const adaptedById = new Map<string, IAdaptedUnit>(
    [...playerUnits, ...opponentUnits].map((unit) => [unit.id, unit]),
  );

  return baseSeeded.map((unit) => {
    const adapted = adaptedById.get(unit.id);
    if (!adapted) {
      return unit;
    }

    const unitType = resolvedRepresentedUnitType(unit, adapted);
    const weaponLocationById =
      unit.weaponLocationById === undefined
        ? weaponLocationByIdFromWeapons(adapted.weapons)
        : undefined;

    if (unitType === undefined && weaponLocationById === undefined) {
      return unit;
    }

    return {
      ...unit,
      ...(unitType !== undefined ? { unitType } : {}),
      ...(weaponLocationById !== undefined ? { weaponLocationById } : {}),
    };
  });
}

/**
 * Build the base `IGameUnit` record from a durable bootstrap entry and its
 * runtime-adapted unit before combat-seed projection.
 */
export function buildBaseHostGameUnit(
  entry: IMatchUnitBootstrapEntry,
  side: GameSide,
  adapted: IAdaptedUnit,
): IGameUnit {
  return {
    id: entry.unitId,
    name: entry.name ?? adapted.id,
    side,
    unitRef: entry.unitRef,
    pilotRef: entry.pilotRef ?? `${entry.unitId}-pilot`,
    gunnery: entry.gunnery ?? 4,
    piloting: entry.piloting ?? 5,
    heatSinks: adapted.heatSinks,
    heatSinkType: adapted.heatSinkType,
    movementMode: adapted.movementMode,
    gyroType: adapted.gyroType,
    tonnage: adapted.tonnage,
    initiativeEquipment: adapted.initiativeEquipment,
    c3Equipment: adapted.c3Equipment,
    ...(adapted.customUnitDefinition
      ? {
          customUnitDefinition: detachCustomCombatSnapshot(
            adapted.customUnitDefinition,
          ),
        }
      : {}),
  };
}

/**
 * Build a fully seeded host `IGameUnit` from a durable bootstrap entry and its
 * adapted unit so `IMatchHostBootstrap.gameUnits` preserves represented unit
 * type, family initialization, and canonical mounted weapon locations before
 * session construction.
 */
export function buildHostGameUnitFromAdapted(
  entry: IMatchUnitBootstrapEntry,
  side: GameSide,
  adapted: IAdaptedUnit,
): IGameUnit {
  const base = buildBaseHostGameUnit(entry, side, adapted);
  return seedHostGameUnitsFromAdapted([base], [adapted], [])[0];
}
