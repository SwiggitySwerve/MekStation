/**
 * What a GameCreated unit tells a player who does not own it. Every field of
 * the unit is listed, so a new one does not compile until it is decided.
 *
 * `owner` covers construction, equipment, pilot abilities and their
 * designations, and boosters:
 * the server settles shots, criticals, heat and ammo, so a fogged client
 * plays on without them. `unitRef` stays public, so a catalog unit's design
 * can still be looked up; only a custom design is unreadable.
 */
import type { CampaignCondition } from '@/types/gameplay/CampaignCondition';
import type { IGameUnit } from '@/types/gameplay/GameSessionUnitTypes';

type Audience = 'public' | 'owner';
type VehicleInit = NonNullable<IGameUnit['vehicleInit']>;

const UNIT_FIELDS = {
  id: 'public',
  name: 'public',
  // Display only: no recording holds it, and `name` tells it anyway.
  designName: 'public',
  side: 'public',
  unitRef: 'public',
  pilotRef: 'public',
  gunnery: 'public',
  piloting: 'public',
  crewSkills: 'public',
  arrivesOnTurn: 'public',
  playedBy: 'public',
  // The usual start hexes are known to all, and so is the ground.
  startHex: 'public',
  // Tells who rides where, also for a vehicle still on its way. Without it the
  // passengers would stand on the map and move the others along the row.
  aboard: 'public',
  pilotSpas: 'public',
  abilities: 'owner',
  unitType: 'public',
  tonnage: 'public',
  movementMode: 'public',
  motionType: 'public',
  conversionMode: 'public',
  isQuad: 'public',
  isTripod: 'public',
  crewType: 'public',
  // A lit light shows on the field, and it changes the number to hit.
  hasSearchlight: 'public',
  // It decides which hexes the vehicle may enter.
  terrainGear: 'public',
  troopRooms: 'public',
  armorByLocation: 'public',
  structureByLocation: 'public',
  armsFlipped: 'public',
  isSwarming: 'public',
  isMakingDFA: 'public',
  isMakingDisplacementAttack: 'public',
  isPushing: 'public',
  displacementAttackTargetId: 'public',
  targetedByDisplacementAttackerId: 'public',
  isAirborne: 'public',
  occupiedBuildingId: 'public',
  isEvading: 'public',
  evasionBonus: 'public',
  sprintedThisTurn: 'public',
  isLoadingOrUnloadingCargo: 'public',
  leftArmCarryingCargo: 'public',
  rightArmCarryingCargo: 'public',
  boardId: 'public',
  // A client cannot build these families' combat state without their block.
  aerospaceInit: 'public',
  infantryInit: 'public',
  protoMechInit: 'public',
  battleArmorInit: 'public',
  infantryAltitude: 'public',
  // Public blocks with owner-only parts, cut below.
  vehicleInit: 'public',
  campaignCondition: 'public',

  startAboard: 'owner',
  activeMASC: 'owner',
  activeProbes: 'owner',
  mineDispensers: 'owner',
  activeSupercharger: 'owner',
  ammoConstruction: 'owner',
  apolloWeaponIds: 'owner',
  armorTypeByLocation: 'owner',
  c3Equipment: 'owner',
  caseProtection: 'owner',
  autoEject: 'owner',
  cockpitType: 'owner',
  criticalSlotManifest: 'owner',
  crewFatigue: 'owner',
  customUnitDefinition: 'owner',
  designatedClusterWeaponType: 'owner',
  designatedEnvironment: 'owner',
  designatedRangeBracket: 'owner',
  designatedTargetId: 'owner',
  designatedUnitType: 'owner',
  designatedWeaponCategory: 'owner',
  designatedWeaponType: 'owner',
  ecmSuites: 'owner',
  edgePointsRemaining: 'owner',
  gyroType: 'owner',
  hasDNICockpitMod: 'owner',
  hasDroneOS: 'owner',
  hasIndustrialStructure: 'owner',
  nonFusionEngine: 'owner',
  hasIndustrialTSM: 'owner',
  standsWithoutHeat: 'owner',
  structureTypeByLocation: 'owner',
  unlikeLegsModifier: 'owner',
  airSeal: 'owner',
  hasMASC: 'owner',
  hasStealthArmor: 'owner',
  hasBlueShield: 'owner',
  hasRadicalHeatSinks: 'owner',
  capacitorWeaponIds: 'owner',
  hasSupercharger: 'owner',
  hasTSM: 'owner',
  heatSinkType: 'owner',
  heatSinks: 'owner',
  initiativeCommandBonus: 'owner',
  initiativeEquipment: 'owner',
  initiativeHQBonus: 'owner',
  leftArmHasClaw: 'owner',
  leftArmHasTalons: 'owner',
  leftLegHasTalons: 'owner',
  mascFailureLevelIncreasedLastTurn: 'owner',
  mascTurnsUsed: 'owner',
  neuralInterfaceActive: 'owner',
  partialWingJumpBonus: 'owner',
  pilotToughness: 'owner',
  rightArmHasClaw: 'owner',
  rightArmHasTalons: 'owner',
  rightLegHasTalons: 'owner',
  smallUnitWeaponsById: 'owner',
  superchargerFailureLevelIncreasedLastTurn: 'owner',
  superchargerTurnsUsed: 'owner',
  targetingComputerEquipment: 'owner',
  transportMass: 'owner',
  unitQuirks: 'owner',
  clanSensors: 'owner',
  commandsForce: 'owner',
  weaponFirepowerById: 'owner',
  weaponLocationById: 'owner',
  weaponQuirks: 'owner',
} as const satisfies Record<keyof IGameUnit, Audience>;

const VEHICLE_FIELDS = {
  motionType: 'public',
  turretType: 'public',
  originalCruiseMP: 'public',
  armor: 'public',
  structure: 'public',
  altitude: 'public',
  engineType: 'owner',
  armoredMotiveSystem: 'owner',
  thinArmor: 'owner',
  criticalAvailability: 'owner',
  hasCase: 'owner',
} as const satisfies Record<keyof VehicleInit, Audience>;

/** Damage taken before this battle. Armour and lost locations show on the map. */
const CONDITION_FIELDS = {
  pilotWounds: 'public',
  heat: 'public',
  armor: 'public',
  structure: 'public',
  destroyedLocations: 'public',
  ammo: 'owner',
  criticalHits: 'owner',
  bombs: 'owner',
} as const satisfies Record<keyof CampaignCondition, Audience>;

/** `value` without its owner fields; the same object when it has none. */
function withoutOwnerFields<T extends object>(
  value: T,
  fields: Readonly<Record<keyof T, Audience>>,
): T {
  const hidden = (Object.keys(value) as (keyof T)[]).filter(
    (key) => fields[key] === 'owner',
  );
  if (hidden.length === 0) return value;
  const copy = { ...value };
  for (const key of hidden) delete copy[key];
  return copy;
}

/** The unit as a non-owner receives it; the same object when nothing is cut. */
export function redactNonOwnerGameCreatedUnit(unit: IGameUnit): IGameUnit {
  const publicUnit = withoutOwnerFields<IGameUnit>(unit, UNIT_FIELDS);
  const { vehicleInit, campaignCondition } = publicUnit;
  const vehicle =
    vehicleInit && withoutOwnerFields(vehicleInit, VEHICLE_FIELDS);
  // The schema requires `ammo`, so it is emptied rather than dropped.
  const condition = campaignCondition && {
    ...withoutOwnerFields(campaignCondition, CONDITION_FIELDS),
    ammo: {},
  };
  if (vehicle === vehicleInit && condition === undefined) return publicUnit;
  return {
    ...publicUnit,
    ...(vehicle && { vehicleInit: vehicle }),
    ...(condition && { campaignCondition: condition }),
  };
}
