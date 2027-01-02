/**
 * Shared nested schemas for the combat lifecycle baseline pack.
 *
 * Strict concrete v1 mirrors of the nested shapes `IGameCreatedPayload`
 * embeds: `IGameConfig`, `IGameUnit` (with its five per-type construction
 * init blocks), `IHexTerrain`, `IC3NetworkState`, `IEncounterMeta`,
 * `IObjectiveMarker`, `IRepresentedGroundObjectState`, and
 * `IRepresentedMinefieldState`. Every object rejects unknown keys — no
 * passthrough, no unconstrained records (concrete key/value maps use
 * typed values per the change law).
 *
 * Runtime imports are confined to `zod` and pure `@/types` enum modules;
 * string-literal unions from `@/utils` sources are re-declared as exact
 * `z.enum` literals (alignment held by the pack contract test), so
 * validating a payload needs no catalog, clock, or RNG access.
 */

import { z } from 'zod';

import { EngineType } from '@/types/construction/EngineType';
import { ActuatorType } from '@/types/construction/MechConfigTypes';
import {
  SuperHeavyVehicleLocation,
  VehicleLocation,
  VTOLLocation,
} from '@/types/construction/UnitLocation';
import {
  recordedCustomCombatSnapshotSchema,
  snapshotRefError,
} from '@/types/contracts/CustomCombatSnapshot';
import { RulesLevel } from '@/types/enums/RulesLevel';
import { TechBase } from '@/types/enums/TechBase';
import { WeightClass } from '@/types/enums/WeightClass';
import {
  battleHalfWidthSchema,
  battleRadiusSchema,
  battleSeedSchema,
  battleTurnLimitSchema,
} from '@/types/gameplay/BattleLimits';
import { FOG_DETAILS } from '@/types/gameplay/FogView';
import { GamePhase, GameSide } from '@/types/gameplay/GameSessionCoreTypes';
import { RangeBracket } from '@/types/gameplay/HexGridInterfaces';
import { recordedHouseRulesSchema } from '@/types/gameplay/HouseRules';
import {
  hasFieldWorks,
  TerrainType,
} from '@/types/gameplay/TerrainTypeDefinitions';
import { MECH_CREW_TYPES } from '@/types/pilot/MechCrewType';
import { SPA_UNIT_TYPES } from '@/types/pilot/SPADesignation';
import { BATTLE_MISSION_KINDS } from '@/types/scenario/BattleMission';
import { Era } from '@/types/temporal/Era';
import { AerospaceArc } from '@/types/unit/AerospaceArcTypes';
import {
  GroundMotionType,
  SquadMotionType,
} from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import {
  INFANTRY_BV_TRACE_FIELDS,
  isInfantryBVWeaponTerm,
  isInfantryBVAmmoTerm,
} from '@/types/unit/BVBreakdownTypes';
import {
  InfantryArmorKit,
  InfantrySpecialization,
} from '@/types/unit/PersonnelInterfaces';
import { ProtoChassis, ProtoLocation } from '@/types/unit/ProtoMechInterfaces';
import { TurretType } from '@/types/unit/VehicleInterfaces';

// Scalars and small shared shapes

const finiteNumber = z.number().finite();
const finiteInt = z.number().int().finite();

export const hexCoordinateSchema = z
  .object({ q: finiteNumber, r: finiteNumber })
  .strict();

// Terrain (IHexTerrain / ITerrainFeature)

const terrainFeatureSchema = z
  .object({
    type: z.nativeEnum(TerrainType),
    level: finiteNumber,
    constructionFactor: finiteNumber.optional(),
    buildingId: z.string().optional(),
    fuelTankElevation: finiteNumber.optional(),
    fuelTankId: z.string().optional(),
    fuelTankMagnitude: finiteNumber.optional(),
    isOnFire: z.boolean().optional(),
    isFrozen: z.boolean().optional(),
    cliffTopExits: z.array(finiteInt).optional(),
  })
  .strict();

/** Every kind of ground, as producer 5 records it. */
export const hexTerrainSchema = z
  .object({
    coordinate: hexCoordinateSchema,
    elevation: finiteNumber,
    features: z.array(terrainFeatureSchema),
  })
  .strict();

/** A tunnel for infantry (ITunnel); where it may lie is checked apart. */
export const tunnelSchema = z
  .object({
    id: z.string().min(1),
    name: z.string().min(1),
    size: z.literal('hatch'),
    entrances: z.array(hexCoordinateSchema).min(2),
  })
  .strict();

/** Ground as producers 1 to 4 record it: they know no field works. */
export const groundWithoutFieldWorksSchema = hexTerrainSchema.refine(
  (hex) => !hasFieldWorks([hex]),
  'field works require producer 5',
);

// Environmental conditions (IEnvironmentalConditions)

export const environmentalConditionsSchema = z
  .object({
    light: z.enum([
      'daylight',
      'dawn',
      'dusk',
      'night',
      'full_moon',
      'glare',
      'moonless',
      'solar_flare',
      'pitch_black',
    ]),
    precipitation: z.enum(['none', 'light_rain', 'heavy_rain', 'snow']),
    fog: z.enum(['none', 'light_fog', 'heavy_fog']),
    blowingSand: z.boolean(),
    wind: z.enum(['none', 'moderate', 'strong']),
    gravity: finiteNumber,
    atmosphere: z.enum(['standard', 'high', 'thin', 'trace', 'vacuum']),
    taint: z.enum(['tainted', 'toxic']).optional(),
    taintKind: z.enum(['caustic', 'poison']).optional(),
    temperature: z.enum(['extreme_cold', 'normal', 'extreme_heat']),
  })
  .strict();

// Encounter snapshot (IEncounterMeta)

export const encounterMetaSchema = z
  .object({
    encounterId: z.string(),
    encounterName: z.string(),
    templateType: z.string().nullable(),
    playerForceSummary: z.string(),
    opponentSummary: z.string(),
  })
  .strict();

// C3 (IC3NetworkState / IC3EquipmentMountState)

const c3UnitRoleSchema = z.enum(['master', 'slave', 'c3i', 'nova']);

const c3EquipmentMountStateSchema = z
  .object({
    role: c3UnitRoleSchema,
    sourceEquipmentId: z.string(),
    sourceLocation: z.string().optional(),
    boosted: z.boolean().optional(),
  })
  .strict();

const ecmSuiteMountSchema = z
  .object({
    type: z.enum(['guardian', 'angel', 'clan']),
    sourceEquipmentId: z.string(),
    sourceLocation: z.string().optional(),
    mode: z.enum(['ecm', 'eccm', 'off']).optional(),
  })
  .strict();

const activeProbeMountSchema = z
  .object({
    type: z.enum([
      'beagle',
      'bloodhound',
      'clan-active-probe',
      'light-active-probe',
      'watchdog-cews',
      'nova-cews',
    ]),
    sourceEquipmentId: z.string(),
    sourceLocation: z.string().optional(),
  })
  .strict();

const c3NetworkUnitSchema = z
  .object({
    entityId: z.string(),
    teamId: z.string(),
    role: c3UnitRoleSchema,
    position: hexCoordinateSchema,
    operational: z.boolean(),
    ecmDisrupted: z.boolean(),
    masterId: z.string().optional(),
  })
  .strict();

const c3NetworkSchema = z
  .object({
    networkId: z.string(),
    type: z.enum(['master-slave', 'improved', 'nova']),
    teamId: z.string(),
    members: z.array(c3NetworkUnitSchema),
  })
  .strict();

export const c3NetworkStateSchema = z
  .object({ networks: z.array(c3NetworkSchema) })
  .strict();

// Objectives (IObjectiveMarker)

export const objectiveMarkerSchema = z
  .object({
    id: z.string(),
    hexKey: z.string(),
    objectiveType: z.enum(['capture', 'defend', 'breakthrough']),
    owningSide: z.enum(['player', 'opponent', 'neutral']),
    controlSide: z.enum(['player', 'opponent', 'neutral']),
    controlRule: z.enum(['sole-occupancy', 'majority']),
    holdTurnsRequired: finiteInt,
    holdProgress: finiteInt,
  })
  .strict();

/** `IBattleMission`, what the battle is fought over. */
export const battleMissionSchema = z.strictObject({
  kind: z.enum(BATTLE_MISSION_KINDS),
  attacker: z.enum(['player', 'opponent']),
  exit: z
    .strictObject({
      edge: z.enum(['north', 'south']),
      percent: finiteNumber.min(1).max(100),
      unitIds: z.array(z.string()).min(1),
    })
    .optional(),
});

// Ground objects and minefields

export const representedGroundObjectStateSchema = z
  .object({
    id: z.string(),
    name: z.string(),
    tonnage: finiteNumber,
    position: hexCoordinateSchema.optional(),
    carryLocation: z.enum(['leftArm', 'rightArm', 'both']).optional(),
    carriedByUnitId: z.string().optional(),
    destroyed: z.boolean().optional(),
    invulnerable: z.boolean().optional(),
  })
  .strict();

export const representedMinefieldStateSchema = z
  .object({
    type: z
      .enum([
        'conventional',
        'command-detonated',
        'vibrabomb',
        'active',
        'emp',
        'inferno',
      ])
      .optional(),
    damagePerLeg: finiteNumber,
    density: finiteNumber.optional(),
    setting: finiteNumber.optional(),
    detonated: z.boolean().optional(),
    hidden: z.boolean().optional(),
    revealed: z.boolean().optional(),
    detectedBySides: z.array(z.nativeEnum(GameSide)).optional(),
    source: z.enum(['scenario', 'event', 'test']).optional(),
  })
  .strict();

// Game config (IGameConfig)

export const gameConfigSchema = z
  .object({
    mapRadius: finiteNumber,
    mapHalfWidth: battleHalfWidthSchema.optional(),
    turnLimit: finiteNumber,
    victoryConditions: z.array(z.string()),
    optionalRules: z.array(z.string()),
    neuralInterfaceMode: z.string().nullable().optional(),
    fogOfWar: z.boolean().optional(),
    fogDetail: z.enum(FOG_DETAILS).optional(),
    deployRow: z.number().int().positive().optional(),
    environmentalConditions: environmentalConditionsSchema.optional(),
    encounterId: z.string().nullable().optional(),
    campaignId: z.string().nullable().optional(),
    contractId: z.string().nullable().optional(),
    scenarioId: z.string().nullable().optional(),
    forcedWithdrawal: z.boolean().optional(),
    seed: finiteNumber.nullable().optional(),
  })
  .strict();

// =============================================================================
// Producer 3 extends the published strict config without widening its parser.
export const recordedGameConfigSchema = gameConfigSchema.extend({
  mapRadius: battleRadiusSchema,
  turnLimit: battleTurnLimitSchema(0),
  seed: battleSeedSchema,
  houseRules: recordedHouseRulesSchema,
});

// Unit nested blocks
// =============================================================================

const initiativeEquipmentProfileSchema = z
  .object({
    workingCommunicationsTonnage: finiteNumber.optional(),
    communicationsMode: z.string().optional(),
    cockpitType: z.string().optional(),
    commandConsoleProducerEquipmentIds: z.array(z.string()).optional(),
    commandConsoleCrewActive: z.boolean().optional(),
    tonnage: finiteNumber.optional(),
    weightClass: z.string().optional(),
    unitType: z.string().optional(),
    hasAdvancedFireControl: z.boolean().optional(),
  })
  .strict();

const ammoConstructionInitSchema = z
  .object({
    binId: z.string(),
    weaponType: z.string(),
    location: z.string(),
    maxRounds: finiteNumber,
    damagePerRound: finiteNumber,
    isExplosive: z.boolean(),
    weaponId: z.string().optional(),
    munition: z
      .enum([
        'anti-armor',
        'armor-piercing',
        'artemis-capable',
        'artemis-v-capable',
        'fragmentation',
        'inferno',
        'narc-capable',
        'precision',
        'semi-guided',
        'swarm',
        'tandem-charge',
        'thunder',
      ])
      .optional(),
  })
  .strict();

const criticalSlotEntrySchema = z
  .object({
    slotIndex: finiteInt,
    componentType: z.enum([
      'engine',
      'gyro',
      'cockpit',
      'sensor',
      'life_support',
      'actuator',
      'weapon',
      'ammo',
      'heat_sink',
      'jump_jet',
      'equipment',
    ]),
    componentName: z.string(),
    destroyed: z.boolean(),
    missing: z.boolean().optional(),
    breached: z.boolean().optional(),
    actuatorType: z.nativeEnum(ActuatorType).optional(),
    weaponId: z.string().optional(),
    ammoBinId: z.string().optional(),
    pairedAmmoBinId: z.string().optional(),
    hotLoaded: z.boolean().optional(),
    linkedCriticalWeaponId: z.string().optional(),
    linkedCriticalWeaponName: z.string().optional(),
    chargedCapacitor: z.string().optional(),
    explosionDamage: finiteNumber.optional(),
    explosionRequiresSecondaryEffects: z.boolean().optional(),
  })
  .strict();

const criticalSlotManifestSchema = z.record(
  z.string(),
  z.array(criticalSlotEntrySchema),
);

const aerospaceInitSchema = z
  .object({
    maxSI: finiteNumber,
    armorByArc: z
      .object({
        nose: finiteNumber,
        leftWing: finiteNumber.optional(),
        rightWing: finiteNumber.optional(),
        leftSide: finiteNumber.optional(),
        rightSide: finiteNumber.optional(),
        aft: finiteNumber,
      })
      .strict(),
    heatSinks: finiteNumber,
    fuelPoints: finiteNumber,
    fuelRate: z.union([z.literal(0), z.literal(0.5)]).optional(),
    bombCapacity: finiteNumber.optional(),
    bayCapacity: finiteNumber.optional(),
    safeThrust: finiteNumber,
    maxThrust: finiteNumber,
    altitude: finiteNumber.optional(),
    currentVelocity: finiteNumber.optional(),
    nextVelocity: finiteNumber.optional(),
    airborneState: z
      .enum(['grounded', 'taking-off', 'airborne', 'landing'])
      .optional(),
    dogfightWith: z.string().optional(),
    spheroid: z.literal(true).optional(),
    vstol: z.literal(true).optional(),
    stol: z.literal(true).optional(),
  })
  .strict();

const systemManufacturerSchema = z
  .object({
    chassis: z.string().optional(),
    engine: z.string().optional(),
    armor: z.string().optional(),
    jumpJets: z.string().optional(),
    communications: z.string().optional(),
    targetingAndTracking: z.string().optional(),
  })
  .strict();

const unitFluffSchema = z
  .object({
    overview: z.string().optional(),
    capabilities: z.string().optional(),
    deployment: z.string().optional(),
    history: z.string().optional(),
    manufacturer: z.string().optional(),
    primaryFactory: z.string().optional(),
    systemManufacturer: systemManufacturerSchema.optional(),
  })
  .strict();

const unitMetadataSchema = z
  .object({
    chassis: z.string(),
    model: z.string(),
    variant: z.string().optional(),
    source: z.string().optional(),
    era: z.nativeEnum(Era),
    year: finiteNumber,
    rulesLevel: z.nativeEnum(RulesLevel),
    role: z.string().optional(),
    manufacturer: z.string().optional(),
    primaryFactory: z.string().optional(),
    notes: z.string().optional(),
  })
  .strict();

const infantryFieldGunSchema = z
  .object({ equipmentId: z.string(), name: z.string(), crew: finiteNumber })
  .strict();

const infantryBVTraceShape = Object.fromEntries(
  INFANTRY_BV_TRACE_FIELDS.map((key) => [key, finiteNumber.optional()]),
) as Record<
  (typeof INFANTRY_BV_TRACE_FIELDS)[number],
  z.ZodOptional<typeof finiteNumber>
>;

const infantryBVBreakdownShape = {
  ...infantryBVTraceShape,
  defensiveBV: finiteNumber.optional(),
  perTrooper: finiteNumber,
  motiveMultiplier: finiteNumber,
  antiMechMultiplier: finiteNumber,
  fieldGunBV: finiteNumber,
  platoonBV: finiteNumber,
  pilotMultiplier: finiteNumber,
  final: finiteNumber,
  primaryBV: finiteNumber,
  secondaryBV: finiteNumber,
  armorKitBV: finiteNumber,
  fieldGunWeaponBV: finiteNumber,
  fieldGunAmmoBV: finiteNumber,
  troopers: finiteNumber,
};

const infantryBVBreakdownSchema = z.preprocess((value, context) => {
  // Inspect raw keys before Zod drops "__proto__" while cloning objects.
  if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
    const keys: string[] = [];
    // Legacy strict parsing also rejects enumerable inherited unknown keys.
    for (const key in value) {
      if (
        !Object.hasOwn(infantryBVBreakdownShape, key) &&
        !isInfantryBVWeaponTerm(key) &&
        !isInfantryBVAmmoTerm(key)
      ) {
        keys.push(key);
      }
    }
    if (keys.length)
      context.addIssue({ code: z.ZodIssueCode.unrecognized_keys, keys });
  }
  return value;
}, z.object(infantryBVBreakdownShape).catchall(finiteNumber.optional()));

/**
 * Full `IInfantry` mirror (extends ISquadUnit -> IBaseUnit -> IEntity /
 * ITechBaseEntity / ITemporalEntity / IValuedComponent) — the runtime
 * `infantryInit` block carries the complete construction record.
 */
const infantryInitSchema = z
  .object({
    // IEntity / IIdentifiable
    id: z.string(),
    name: z.string(),
    // ITechBaseEntity
    techBase: z.nativeEnum(TechBase),
    rulesLevel: z.nativeEnum(RulesLevel),
    // ITemporalEntity
    introductionYear: finiteNumber,
    era: z.nativeEnum(Era),
    extinctionYear: finiteNumber.optional(),
    reintroductionYear: finiteNumber.optional(),
    // IValuedComponent
    cost: finiteNumber,
    battleValue: finiteNumber,
    // IBaseUnit
    unitType: z.literal(UnitType.INFANTRY),
    tonnage: finiteNumber,
    weightClass: z.nativeEnum(WeightClass),
    metadata: unitMetadataSchema,
    source: z.string().optional(),
    role: z.string().optional(),
    quirks: z.array(z.string()).optional(),
    fluff: unitFluffSchema.optional(),
    totalWeight: finiteNumber,
    remainingTonnage: finiteNumber,
    isValid: z.boolean(),
    validationErrors: z.array(z.string()),
    // ISquadUnit
    motionType: z.nativeEnum(SquadMotionType),
    movement: z
      .object({
        groundMP: finiteNumber,
        jumpMP: finiteNumber,
        umuMP: finiteNumber,
      })
      .strict(),
    squadSize: finiteNumber,
    armorPerTrooper: finiteNumber,
    // IInfantry
    beastMount: z.string().optional(),
    damageDivisor: finiteNumber.positive().optional(),
    sealedSuits: z.boolean().optional(),
    // Only in older recordings; nothing reads it.
    temperatureProtection: z.enum(['heat', 'cold', 'both']).optional(),
    demolitionCharges: z.literal(true).optional(),
    hasPheromoneEffuser: z.boolean().optional(),
    isArmorEncumbering: z.boolean().optional(),
    isMountainTroops: z.boolean().optional(),
    isXct: z.boolean().optional(),
    hasArmorKit: z.boolean().optional(),
    bvArmorFlags: z
      .array(z.enum(['dest', 'sneakcamo', 'sneakir', 'sneakecm']))
      .optional(),
    bvOffense: z
      .strictObject({
        secondaryShooters: finiteNumber,
        mp: finiteNumber,
        antiMek: z.boolean(),
        augmentations: z.array(z.string()),
        prostheticAntiMek: z.boolean(),
        fieldGunEquipment: z.array(z.string()).optional(),
        runMP: finiteNumber.optional(),
        jumpMP: finiteNumber.optional(),
        umuMP: finiteNumber.optional(),
        specializations: finiteNumber.optional(),
        dermalCamoEligible: z.boolean().optional(),
        prostheticDamage: finiteNumber.optional(),
      })
      .optional(),
    numberOfSquads: finiteNumber,
    platoonStrength: finiteNumber,
    primaryWeapon: z.string(),
    primaryWeaponId: z.string().optional(),
    secondaryWeapon: z.string().optional(),
    secondaryWeaponId: z.string().optional(),
    secondaryWeaponCount: finiteNumber,
    armorKit: z.nativeEnum(InfantryArmorKit),
    specialization: z.nativeEnum(InfantrySpecialization),
    fieldGuns: z.array(infantryFieldGunSchema),
    hasAntiMechTraining: z.boolean(),
    isAugmented: z.boolean(),
    augmentationType: z.string().optional(),
    canSwarm: z.boolean(),
    canLegAttack: z.boolean(),
    cannotSwarm: z.literal(true).optional(),
    damagePerTrooper: finiteNumber.optional(),
    bvBreakdown: infantryBVBreakdownSchema.optional(),
  })
  .strict();

const protoMechInitSchema = z
  .object({
    chassisType: z.nativeEnum(ProtoChassis),
    hasMainGun: z.boolean(),
    // zod 4 enum-keyed z.record demands EXHAUSTIVE keys; these maps are
    // Partial<Record<ProtoLocation, number>> (main-gun and quad keys are
    // conditional), so partialRecord is the faithful mirror.
    armorByLocation: z.partialRecord(z.nativeEnum(ProtoLocation), finiteNumber),
    structureByLocation: z.partialRecord(
      z.nativeEnum(ProtoLocation),
      finiteNumber,
    ),
    altitude: finiteNumber.optional(),
    torsoMounts: z.array(z.string()).optional(),
    hasMyomerBooster: z.literal(true).optional(),
    hasPartialWing: z.literal(true).optional(),
    meleeSystem: z.enum(['standard', 'quad']).optional(),
    dischargeArmor: z.literal(true).optional(),
  })
  .strict();

const battleArmorInitSchema = z
  .object({
    squadSize: finiteNumber,
    armorPointsPerTrooper: finiteNumber,
    stealthKind: z
      .enum([
        'none',
        'mimetic',
        'stealth_basic',
        'stealth_standard',
        'stealth_improved',
        'stealth_prototype',
      ])
      .optional(),
    hasCamoSystem: z.boolean().optional(),
    hasMagneticClamp: z.boolean().optional(),
    hasVibroClaws: z.boolean().optional(),
    vibroClawCount: finiteNumber.optional(),
    hasMyomerBooster: z.literal(true).optional(),
    hasBodyLauncher: z.literal(true).optional(),
    cannotClimbLegs: z.literal(true).optional(),
    hasMagneticClaws: z.literal(true).optional(),
    swarmDamage: z
      .object({ perTrooper: finiteNumber, flat: finiteNumber })
      .strict()
      .optional(),
    jumpsOnBooster: z.literal(true).optional(),
    flies: z.literal(true).optional(),
    fireResistant: z.literal(true).optional(),
    motion: z.enum(['vtol', 'umu']).optional(),
  })
  .strict();

const vehicleArmorLocationSchema = z.union([
  z.nativeEnum(SuperHeavyVehicleLocation),
  z.nativeEnum(VehicleLocation),
  z.nativeEnum(VTOLLocation),
]);

// Deduplicated literal vocabulary of the vehicle location values,
// usable as a partialRecord key schema for the per-location maps.
const vehicleArmorLocationKeySchema = z.enum(
  Array.from(
    new Set<string>([
      ...Object.values(VehicleLocation),
      ...Object.values(VTOLLocation),
      ...Object.values(SuperHeavyVehicleLocation),
    ]),
  ) as [string, ...string[]],
);

const vehicleCriticalAvailabilityProfileSchema = z
  .object({
    weaponLocations: z.array(vehicleArmorLocationSchema).optional(),
    weaponLocationCounts: z.record(z.string(), finiteNumber).optional(),
    jammableWeaponLocations: z.array(vehicleArmorLocationSchema).optional(),
    jammableWeaponLocationCounts: z.record(z.string(), finiteNumber).optional(),
    destroyableWeaponLocations: z.array(vehicleArmorLocationSchema).optional(),
    destroyableWeaponLocationCounts: z
      .record(z.string(), finiteNumber)
      .optional(),
    weaponsByLocation: z
      .record(
        z.string(),
        z.array(z.object({ id: z.string(), name: z.string() }).strict()),
      )
      .optional(),
    cargoLoaded: z.boolean().optional(),
    stabilizerHitLocations: z.array(vehicleArmorLocationSchema).optional(),
  })
  .strict();

const vehicleInitSchema = z
  .object({
    motionType: z.nativeEnum(GroundMotionType),
    turretType: z.nativeEnum(TurretType).optional(),
    engineType: z
      .union([z.nativeEnum(EngineType), z.string(), finiteNumber])
      .optional(),
    originalCruiseMP: finiteNumber,
    armor: z.partialRecord(vehicleArmorLocationKeySchema, finiteNumber),
    structure: z.partialRecord(vehicleArmorLocationKeySchema, finiteNumber),
    altitude: finiteNumber.optional(),
    armoredMotiveSystem: z.literal(true).optional(),
    thinArmor: z.literal(true).optional(),
    hasCase: z.literal(true).optional(),
    criticalAvailability: vehicleCriticalAvailabilityProfileSchema.optional(),
  })
  .strict();

// Game unit (IGameUnit)

export const movementConversionModeSchema = z.enum([
  'mek',
  'mech',
  'airmek',
  'airmech',
  'fighter',
  'vehicle',
  'tracked',
  'wheeled',
]);

export const gameUnitSchema = z
  .object({
    id: z.string(),
    name: z.string(),
    side: z.nativeEnum(GameSide),
    unitRef: z.string(),
    customUnitDefinition: recordedCustomCombatSnapshotSchema.optional(),
    pilotRef: z.string(),
    gunnery: finiteNumber,
    piloting: finiteNumber,
    crewSkills: z
      .array(z.object({ gunnery: finiteNumber, piloting: finiteNumber }))
      .optional(),
    pilotSpas: z.array(z.string()).optional(),
    movementMode: z
      .enum([
        'walk',
        'tracked',
        'wheeled',
        'hover',
        'vtol',
        'naval',
        'hydrofoil',
        'submarine',
        'umu',
        'biped_swim',
        'quad_swim',
        'wige',
        'rail',
        'maglev',
      ])
      .optional(),
    gyroType: z.string().optional(),
    cockpitType: z.string().optional(),
    tonnage: finiteNumber.optional(),
    heatSinks: finiteNumber.optional(),
    heatSinkType: z.enum(['single', 'double']).optional(),
    hasTSM: z.boolean().optional(),
    hasIndustrialTSM: z.boolean().optional(),
    hasIndustrialStructure: z.boolean().optional(),
    standsWithoutHeat: z.boolean().optional(),
    structureTypeByLocation: z
      .record(z.string(), z.enum(['composite', 'reinforced']))
      .optional(),
    unlikeLegsModifier: finiteNumber.optional(),
    nonFusionEngine: z.boolean().optional(),
    hasMASC: z.boolean().optional(),
    hasSupercharger: z.boolean().optional(),
    hasDroneOS: z.boolean().optional(),
    targetingComputerEquipment: z.boolean().optional(),
    activeMASC: z.boolean().optional(),
    activeSupercharger: z.boolean().optional(),
    mascTurnsUsed: finiteNumber.optional(),
    superchargerTurnsUsed: finiteNumber.optional(),
    mascFailureLevelIncreasedLastTurn: z.boolean().optional(),
    superchargerFailureLevelIncreasedLastTurn: z.boolean().optional(),
    abilities: z.array(z.string()).optional(),
    neuralInterfaceActive: z.boolean().optional(),
    hasDNICockpitMod: z.boolean().optional(),
    edgePointsRemaining: finiteNumber.optional(),
    pilotToughness: finiteNumber.optional(),
    designatedWeaponType: z.string().optional(),
    designatedWeaponCategory: z.string().optional(),
    designatedTargetId: z.string().optional(),
    designatedRangeBracket: z.nativeEnum(RangeBracket).optional(),
    designatedEnvironment: z.string().optional(),
    designatedClusterWeaponType: z.string().optional(),
    designatedUnitType: z.enum(SPA_UNIT_TYPES).optional(),
    unitQuirks: z.array(z.string()).optional(),
    clanSensors: z.literal(true).optional(),
    commandsForce: z.literal(true).optional(),
    weaponQuirks: z.record(z.string(), z.array(z.string())).optional(),
    initiativeHQBonus: finiteNumber.optional(),
    initiativeCommandBonus: finiteNumber.optional(),
    initiativeEquipment: initiativeEquipmentProfileSchema.optional(),
    c3Equipment: z.array(c3EquipmentMountStateSchema).optional(),
    weaponLocationById: z.record(z.string(), z.string()).optional(),
    apolloWeaponIds: z.array(z.string()).optional(),
    weaponFirepowerById: z
      .record(
        z.string(),
        z.strictObject({
          damage: finiteNumber,
          longRange: finiteNumber,
          ammoType: z.string().optional(),
          name: z.string().optional(),
          arc: z.nativeEnum(AerospaceArc).optional(),
        }),
      )
      .optional(),
    smallUnitWeaponsById: z
      .record(
        z.string(),
        z.strictObject({
          carriedBy: z.enum([
            'platoon',
            'fieldGun',
            'squad',
            'trooper',
            'support',
          ]),
          trooper: z.string().optional(),
          damagePerTrooper: finiteNumber.optional(),
          burst: z.boolean().optional(),
          prostheticDamage: finiteNumber.optional(),
          prostheticAntiInfantryDamage: finiteNumber.optional(),
          extraLimbDamage: finiteNumber.optional(),
          extraLimbAntiInfantryDamage: finiteNumber.optional(),
          prostheticToHit: finiteNumber.optional(),
          mountDamage: finiteNumber.optional(),
          mountBurstDice: finiteNumber.optional(),
          prostheticAntiMek: finiteNumber.optional(),
          nonPenetrating: z.literal(true).optional(),
          isMissile: z.boolean().optional(),
          rackSize: finiteNumber.optional(),
          damagePerHit: finiteNumber.optional(),
        }),
      )
      .optional(),
    partialWingJumpBonus: finiteNumber.optional(),
    autoEject: z.boolean().optional(),
    leftLegHasTalons: z.boolean().optional(),
    rightLegHasTalons: z.boolean().optional(),
    leftArmHasTalons: z.boolean().optional(),
    rightArmHasTalons: z.boolean().optional(),
    leftArmHasClaw: z.boolean().optional(),
    rightArmHasClaw: z.boolean().optional(),
    hasStealthArmor: z.boolean().optional(),
    hasBlueShield: z.boolean().optional(),
    hasRadicalHeatSinks: z.boolean().optional(),
    hasSearchlight: z.boolean().optional(),
    airSeal: z.enum(['harjel', 'none']).optional(),
    terrainGear: z
      .array(z.enum(['bulldozer', 'cycle', 'amphibious']))
      .optional(),
    troopRooms: z
      .array(
        z
          .object({
            kind: z.enum(['compartment', 'infantryBay', 'battleArmorBay']),
            space: finiteNumber,
          })
          .strict(),
      )
      .optional(),
    transportMass: z
      .object({
        perTrooper: finiteNumber,
        fixed: finiteNumber,
        guns: z.array(finiteNumber).optional(),
        cubicle: finiteNumber,
      })
      .strict()
      .optional(),
    capacitorWeaponIds: z.array(z.string()).optional(),
    ecmSuites: z.array(ecmSuiteMountSchema).optional(),
    activeProbes: z.array(activeProbeMountSchema).optional(),
    mineDispensers: z
      .array(z.object({ location: z.string(), loads: finiteNumber }).strict())
      .optional(),
    conversionMode: z
      .union([movementConversionModeSchema, finiteNumber])
      .optional(),
    ammoConstruction: z.array(ammoConstructionInitSchema).optional(),
    criticalSlotManifest: criticalSlotManifestSchema.optional(),
    armorTypeByLocation: z.record(z.string(), z.string()).optional(),
    armorByLocation: z.record(z.string(), finiteNumber).optional(),
    structureByLocation: z.record(z.string(), finiteNumber).optional(),
    caseProtection: z
      .record(z.string(), z.enum(['case', 'case_ii']))
      .optional(),
    unitType: z.nativeEnum(UnitType).optional(),
    motionType: z.string().optional(),
    isQuad: z.boolean().optional(),
    isTripod: z.boolean().optional(),
    crewType: z.enum(MECH_CREW_TYPES).optional(),
    armsFlipped: z.boolean().optional(),
    // Nothing reads or writes it any more; a stored opening may name it.
    isPassenger: z.boolean().optional(),
    isSwarming: z.boolean().optional(),
    isMakingDFA: z.boolean().optional(),
    isMakingDisplacementAttack: z.boolean().optional(),
    isPushing: z.boolean().optional(),
    displacementAttackTargetId: z.string().optional(),
    targetedByDisplacementAttackerId: z.string().optional(),
    isAirborne: z.boolean().optional(),
    occupiedBuildingId: z.string().optional(),
    isEvading: z.boolean().optional(),
    evasionBonus: finiteNumber.optional(),
    sprintedThisTurn: z.boolean().optional(),
    skiddedThisTurn: z.boolean().optional(),
    isLoadingOrUnloadingCargo: z.boolean().optional(),
    leftArmCarryingCargo: z.boolean().optional(),
    rightArmCarryingCargo: z.boolean().optional(),
    boardId: z.string().optional(),
    aerospaceInit: aerospaceInitSchema.optional(),
    infantryInit: infantryInitSchema.optional(),
    infantryAltitude: finiteNumber.optional(),
    protoMechInit: protoMechInitSchema.optional(),
    battleArmorInit: battleArmorInitSchema.optional(),
    vehicleInit: vehicleInitSchema.optional(),
  })
  .strict()
  .refine(
    (unit) =>
      unit.customUnitDefinition === undefined ||
      snapshotRefError(unit.customUnitDefinition, unit.unitRef) === null,
    {
      message: 'Recorded construction must match the custom source reference',
      path: ['customUnitDefinition'],
    },
  );

// Phase / side re-exports for the pack module

export const gamePhaseSchema = z.nativeEnum(GamePhase);
export const gameSideSchema = z.nativeEnum(GameSide);
