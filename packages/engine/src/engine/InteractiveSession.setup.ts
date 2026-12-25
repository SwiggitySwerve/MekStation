/**
 * Interactive Session — construction-time setup collaborator.
 *
 * Extracted from `InteractiveSession` so the constructor stays a thin
 * wiring step. This module owns the two pieces of construction-time
 * derivation: building the per-unit lookup maps (weapons / movement /
 * gunnery / piloting / tonnage, with movement and tonnage projected by
 * `utils/gameplay/adaptedUnitProjection`) and assembling the `IGameConfig`
 * from the raw constructor arguments + campaign linkage.
 *
 * Both functions are pure with respect to their inputs. Behaviour is
 * preserved exactly — the Phase 1 tonnage stand-in (65t) and the
 * `victoryConditions: ['elimination']` default are unchanged.
 */

import type { IWeapon } from '@/simulation/ai/types';
import type { VehicleArmorLocation } from '@/types/gameplay';
import type { IBattleLaunchLinkage } from '@/types/gameplay/GameplaySessionPort';
import type {
  IGameConfig,
  IGameUnit,
  IVehicleCriticalAvailabilityProfile,
} from '@/types/gameplay/GameSessionInterfaces';
import type { IMovementCapability } from '@/types/gameplay/HexGridInterfaces';

import { UnitType } from '@/types/unit/BattleMechInterfaces';
import {
  assertPlatoonCanFight,
  assertSurvivesVacuum,
} from '@/types/unit/CombatUnitFamily';
import { isAerospaceUnitType } from '@/utils/construction/aerospace/aerospaceBVUnitAdapter';
import { getWeaponBV } from '@/utils/construction/battleValueWeapons';
import { projectAdaptedUnits } from '@/utils/gameplay/adaptedUnitProjection';
import { apolloWeaponIdsFromWeapons } from '@/utils/gameplay/apolloGuidance';
import { weaponFirepowerFromWeapons } from '@/utils/gameplay/crippledUnit';
import { constructionFacts } from '@/utils/gameplay/gameState/constructionFields';
import { weaponLocationByIdFromWeapons } from '@/utils/gameplay/weaponLocationById';

import type { IAdaptedUnit, IVehiclePod } from './types';

import { recordedCustomCombatSnapshotPatch } from './InteractiveSession.recovery';

type MutableGameUnitPatch = {
  -readonly [K in keyof IGameUnit]?: IGameUnit[K];
};

/**
 * The five per-unit lookup maps the engine caches at session start so
 * the resolvers and AI driver can read unit attributes without
 * re-adapting the catalog on every turn.
 */
export interface IInteractiveSessionUnitMaps {
  readonly weaponsByUnit: Map<string, readonly IWeapon[]>;
  readonly movementByUnit: Map<string, IMovementCapability>;
  readonly gunneryByUnit: Map<string, number>;
  readonly pilotingByUnit: Map<string, number>;
  readonly tonnageByUnit: Map<string, number>;
}

/**
 * Build the per-unit lookup maps from the adapted units (weapons +
 * movement capability + tonnage) and the game units (gunnery +
 * piloting). Movement capability and represented tonnage come from their
 * one owner, `projectAdaptedUnits`, which the solo battle board also reads.
 * Current adapted units carry catalog tonnage when available;
 * missing/legacy fixtures still fall back to the 65t stand-in.
 */
export function buildInteractiveSessionUnitMaps(
  playerUnits: readonly IAdaptedUnit[],
  opponentUnits: readonly IAdaptedUnit[],
  gameUnits: readonly IGameUnit[],
): IInteractiveSessionUnitMaps {
  const adaptedUnits = [...playerUnits, ...opponentUnits];
  const weaponsByUnit = new Map<string, readonly IWeapon[]>();
  const { movementByUnit, tonnageByUnit } = projectAdaptedUnits(adaptedUnits);
  const gunneryByUnit = new Map<string, number>();
  const pilotingByUnit = new Map<string, number>();

  for (const u of adaptedUnits) {
    weaponsByUnit.set(u.id, u.weapons);
  }
  for (const gu of gameUnits) {
    gunneryByUnit.set(gu.id, gu.gunnery);
    pilotingByUnit.set(gu.id, gu.piloting);
  }

  return {
    weaponsByUnit,
    movementByUnit,
    gunneryByUnit,
    pilotingByUnit,
    tonnageByUnit,
  };
}

/**
 * Splice the adapted units' construction-derived combat seeds onto the
 * bare `IGameUnit` metadata before it enters the GameCreated payload:
 * movement mode, gyro type, vehicle critical availability, and — per the
 * 0/0 armor instrument-data fix — per-location armor / structure and
 * heat-sink capacity. Flowing these through the event payload (rather
 * than mutating state post-hoc) keeps replay, recovery, and multiplayer
 * hosts deriving identical initial unit states.
 */
export function gameUnitsWithAdaptedCombatSeeds(
  gameUnits: readonly IGameUnit[],
  playerUnits: readonly IAdaptedUnit[],
  opponentUnits: readonly IAdaptedUnit[],
  temperature?: string,
  atmosphere?: string,
): readonly IGameUnit[] {
  const adaptedByUnit = new Map(
    [...playerUnits, ...opponentUnits].map((unit) => [unit.id, unit]),
  );

  return gameUnits.map((unit) => {
    const adapted = adaptedByUnit.get(unit.id);
    if (!adapted) return unit;

    assertSurvivesVacuum(unit.name, adapted.vacuumDoom, atmosphere);
    if (adapted.infantryInit) {
      const { temperatureProtection } =
        unit.infantryInit ?? adapted.infantryInit;
      assertPlatoonCanFight(unit.name, temperature, temperatureProtection);
    }
    const patch = adaptedCombatSeedPatch(unit, adapted);
    return patch ? { ...unit, ...patch } : unit;
  });
}

function adaptedCombatSeedPatch(
  unit: IGameUnit,
  adapted: IAdaptedUnit,
): MutableGameUnitPatch | null {
  // Every construction fact goes through GameCreated, so replay, recovery and
  // multiplayer hosts derive the same unit. What the producer recorded wins.
  const patch: MutableGameUnitPatch = constructionFacts(
    {
      ...adapted,
      weaponLocationById: weaponLocationByIdFromWeapons(adapted.weapons),
      apolloWeaponIds: apolloWeaponIdsFromWeapons(adapted.weapons),
      // An aircraft's adapter records its own, with each gun's name and arc.
      weaponFirepowerById:
        adapted.weaponFirepowerById ??
        weaponFirepowerFromWeapons(adapted.weapons, adapted.ammo),
      smallUnitWeaponsById: smallUnitWeaponsFromWeapons(adapted.weapons),
    },
    unit,
  );
  if (unit.unitType === undefined && isMekUnitTypeValue(adapted.unitType)) {
    patch.unitType = adapted.unitType;
  }

  if (adapted.vehicleInit !== undefined) {
    patch.unitType =
      unit.unitType ?? (adapted.unitType as IGameUnit['unitType']);
    patch.vehicleInit = unit.vehicleInit ?? adapted.vehicleInit;
    patch.motionType = unit.motionType ?? adapted.vehicleInit.motionType;
  }

  if (
    adapted.movementMode !== undefined &&
    unit.movementMode !== adapted.movementMode
  ) {
    patch.movementMode = adapted.movementMode;
  }
  if (adapted.aerospaceInit && isAerospaceUnitType(adapted)) {
    patch.unitType = unit.unitType ?? (adapted.unitType as UnitType);
    patch.aerospaceInit = unit.aerospaceInit ?? adapted.aerospaceInit;
  }
  if (adapted.protoMechInit) {
    patch.unitType = unit.unitType ?? UnitType.PROTOMECH;
    patch.protoMechInit = unit.protoMechInit ?? adapted.protoMechInit;
  }
  if (adapted.infantryInit || adapted.battleArmorInit) {
    patch.unitType = unit.unitType ?? (adapted.unitType as UnitType);
    if (adapted.infantryInit)
      patch.infantryInit = unit.infantryInit ?? adapted.infantryInit;
    if (adapted.battleArmorInit)
      patch.battleArmorInit = unit.battleArmorInit ?? adapted.battleArmorInit;
    // One that may land starts in the air, and says so from the opening.
    if (adapted.landedMP !== undefined)
      patch.infantryAltitude = unit.infantryAltitude ?? 1;
    // What the troopers are built with joins what their pilot brought.
    const built = adapted.abilities?.filter(
      (id) => !unit.abilities?.includes(id),
    );
    if (built?.length) patch.abilities = [...(unit.abilities ?? []), ...built];
  }
  appendAdaptedArmorSeeds(patch, unit, adapted);
  if (
    unit.ammoConstruction === undefined &&
    adapted.ammoConstruction !== undefined
  ) {
    patch.ammoConstruction = adapted.ammoConstruction.map((bin) => ({
      ...bin,
    }));
  }
  appendVehicleCriticalAvailabilitySeed(patch, unit, adapted);
  appendRecordedCustomCombatSnapshot(patch, unit, adapted);

  return Object.keys(patch).length > 0 ? patch : null;
}

/** The fire facts of a small unit's weapons; undefined for any other unit. */
function smallUnitWeaponsFromWeapons(
  weapons: readonly IWeapon[],
): IGameUnit['smallUnitWeaponsById'] {
  const facts = weapons.flatMap(({ id, smallUnit }) =>
    smallUnit ? [[id, smallUnit] as const] : [],
  );
  return facts.length > 0 ? Object.fromEntries(facts) : undefined;
}

function isMekUnitTypeValue(
  unitType: string | undefined,
): unitType is NonNullable<IGameUnit['unitType']> {
  return (
    unitType === UnitType.BATTLEMECH ||
    unitType === UnitType.OMNIMECH ||
    unitType === UnitType.INDUSTRIALMECH
  );
}

function appendRecordedCustomCombatSnapshot(
  patch: MutableGameUnitPatch,
  unit: IGameUnit,
  adapted: IAdaptedUnit,
): void {
  const recorded = recordedCustomCombatSnapshotPatch(unit, adapted);
  if (recorded === null) {
    return;
  }
  patch.customUnitDefinition = recorded.customUnitDefinition;
}

function appendAdaptedArmorSeeds(
  patch: MutableGameUnitPatch,
  unit: IGameUnit,
  adapted: IAdaptedUnit,
): void {
  // Adapted armor/structure at session start ARE the construction maxima
  // (the adapter extracts catalog allocation, minus explicit scenario
  // initial damage). Explicit producer-supplied values win; empty adapted
  // maps (synthetic fixtures) splice nothing so legacy behavior holds.
  if (
    unit.armorByLocation === undefined &&
    Object.keys(adapted.armor ?? {}).length > 0
  ) {
    patch.armorByLocation = { ...adapted.armor };
  }
  if (
    unit.structureByLocation === undefined &&
    Object.keys(adapted.structure ?? {}).length > 0
  ) {
    patch.structureByLocation = { ...adapted.structure };
  }
}

function appendVehicleCriticalAvailabilitySeed(
  patch: MutableGameUnitPatch,
  unit: IGameUnit,
  adapted: IAdaptedUnit,
): void {
  const vehicleCriticalAvailability = vehicleCriticalAvailabilityFromWeapons([
    ...adapted.weapons,
    ...(adapted.vehiclePods ?? []),
  ]);
  const vehicleInit = patch.vehicleInit ?? unit.vehicleInit;
  if (vehicleInit === undefined || vehicleCriticalAvailability === undefined) {
    return;
  }

  patch.vehicleInit = {
    ...vehicleInit,
    criticalAvailability: mergeVehicleCriticalAvailability(
      vehicleInit.criticalAvailability,
      vehicleCriticalAvailability,
    ),
  };
}

type MountedWeapon = IVehiclePod | IWeapon;

function vehicleCriticalAvailabilityFromWeapons(
  weapons: readonly MountedWeapon[],
): IVehicleCriticalAvailabilityProfile | undefined {
  const mountedWeapons = weapons.filter(
    (weapon) => weapon.vehicleMountLocation !== undefined,
  );
  if (mountedWeapons.length === 0) {
    return undefined;
  }

  const weaponLocations = uniqueVehicleLocations(
    mountedWeapons.map((weapon) => weapon.vehicleMountLocation),
  );
  const weaponLocationCounts = countVehicleLocations(
    mountedWeapons.map((weapon) => weapon.vehicleMountLocation),
  );
  const liveWeaponLocations = uniqueVehicleLocations(
    mountedWeapons
      .filter((weapon) => !weapon.destroyed)
      .map((weapon) => weapon.vehicleMountLocation),
  );
  const liveWeaponLocationCounts = countVehicleLocations(
    mountedWeapons
      .filter((weapon) => !weapon.destroyed)
      .map((weapon) => weapon.vehicleMountLocation),
  );

  return {
    weaponLocations,
    weaponLocationCounts,
    jammableWeaponLocations: liveWeaponLocations,
    jammableWeaponLocationCounts: liveWeaponLocationCounts,
    destroyableWeaponLocations: liveWeaponLocations,
    destroyableWeaponLocationCounts: liveWeaponLocationCounts,
    weaponsByLocation: weaponsByVehicleLocation(mountedWeapons),
  };
}

/**
 * The guns and pods of each location by Battle Value, highest first, and of two alike
 * the cooler one (MegaMek 48fcb2f64a1b WeaponComparatorBV.java:56-82).
 */
function weaponsByVehicleLocation(
  weapons: readonly MountedWeapon[],
): NonNullable<IVehicleCriticalAvailabilityProfile['weaponsByLocation']> {
  const byLocation: Record<string, { id: string; name: string }[]> = {};
  const ranked = weapons
    .map((weapon) => ({
      weapon,
      bv: getWeaponBV(
        ('ammoWeaponType' in weapon && weapon.ammoWeaponType) || weapon.name,
      ),
    }))
    .sort((a, b) => b.bv - a.bv || a.weapon.heat - b.weapon.heat);
  for (const { weapon } of ranked) {
    const { id, name, vehicleMountLocation } = weapon;
    if (vehicleMountLocation === undefined) continue;
    (byLocation[vehicleMountLocation] ??= []).push({ id, name });
  }
  return byLocation;
}

function uniqueVehicleLocations(
  locations: readonly (VehicleArmorLocation | undefined)[],
): readonly VehicleArmorLocation[] {
  return Array.from(
    new Set(
      locations.filter(
        (location): location is VehicleArmorLocation => location !== undefined,
      ),
    ),
  );
}

function countVehicleLocations(
  locations: readonly (VehicleArmorLocation | undefined)[],
): Partial<Record<string, number>> {
  return locations.reduce<Partial<Record<string, number>>>(
    (counts, location) => {
      return location === undefined
        ? counts
        : { ...counts, [location]: (counts[location] ?? 0) + 1 };
    },
    {},
  );
}

function mergeVehicleCriticalAvailability(
  existing: IVehicleCriticalAvailabilityProfile | undefined,
  derived: IVehicleCriticalAvailabilityProfile,
): IVehicleCriticalAvailabilityProfile {
  if (!existing) {
    return derived;
  }

  return {
    weaponLocations: existing.weaponLocations ?? derived.weaponLocations,
    weaponLocationCounts:
      existing.weaponLocationCounts ?? derived.weaponLocationCounts,
    jammableWeaponLocations:
      existing.jammableWeaponLocations ??
      existing.weaponLocations ??
      derived.jammableWeaponLocations,
    jammableWeaponLocationCounts:
      existing.jammableWeaponLocationCounts ??
      existing.weaponLocationCounts ??
      derived.jammableWeaponLocationCounts,
    destroyableWeaponLocations:
      existing.destroyableWeaponLocations ??
      existing.weaponLocations ??
      derived.destroyableWeaponLocations,
    destroyableWeaponLocationCounts:
      existing.destroyableWeaponLocationCounts ??
      existing.weaponLocationCounts ??
      derived.destroyableWeaponLocationCounts,
    weaponsByLocation: existing.weaponsByLocation ?? derived.weaponsByLocation,
    ...(existing.cargoLoaded !== undefined
      ? { cargoLoaded: existing.cargoLoaded }
      : {}),
    ...(existing.stabilizerHitLocations
      ? { stabilizerHitLocations: existing.stabilizerHitLocations }
      : {}),
  };
}

/**
 * Assemble the `IGameConfig` from the raw constructor arguments and the
 * campaign linkage. The Wave 5 round-trip identifiers are stamped onto
 * the config so any later consumer of `IGameSession` (review UI,
 * persistence layer) can read them without keeping a parallel map.
 *
 * Per `add-sp-combat-determinism` design D3: `seed` is stamped verbatim
 * (undefined when the constructor's trailing arg was omitted) so
 * recovery can later read `config.seed` to re-seed deterministically.
 */
export function buildInteractiveSessionGameConfig(
  mapRadius: number,
  turnLimit: number,
  linkage: IBattleLaunchLinkage,
  optionalRules: readonly string[] = [],
  victoryConditions: readonly string[] = ['elimination'],
  seed?: number,
  environmentalConditions?: IGameConfig['environmentalConditions'],
  houseRules?: IGameConfig['houseRules'],
  hidden?: Pick<IGameConfig, 'fogOfWar' | 'fogDetail' | 'deployRow'>,
): IGameConfig {
  return {
    mapRadius,
    turnLimit,
    victoryConditions: [...victoryConditions],
    optionalRules: [...optionalRules],
    ...(houseRules === undefined ? {} : { houseRules }),
    ...hidden,
    ...(environmentalConditions !== undefined
      ? { environmentalConditions: { ...environmentalConditions } }
      : {}),
    encounterId: linkage.encounterId ?? null,
    campaignId: linkage.campaignId ?? null,
    contractId: linkage.contractId ?? null,
    scenarioId: linkage.scenarioId ?? null,
    seed,
  };
}
