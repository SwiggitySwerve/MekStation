import { z } from 'zod';

import { AEROSPACE_ARC_LABELS } from '@/types/construction/aerospaceArcLabels';
import {
  getMechCrewRoles,
  MECH_CREW_ROLES,
  MECH_CREW_TYPES,
} from '@/types/pilot/MechCrewType';
import { AerospaceMotionType } from '@/types/unit/BaseUnitInterfaces';
import { infantryEditorSchema } from '@/types/unit/SmallUnitSerialization';

import {
  RECORD_SHEET_VEHICLE_ARMOR_LOCATIONS,
  RECORD_SHEET_VEHICLE_MOTION_TYPES,
} from './RecordSheetVehicleTypes';

// =============================================================================
// Zod schemas — runtime boundary for extractor -> renderer payloads
// =============================================================================

const numberOrStringSchema = z.union([z.number(), z.string()]);

export const RecordSheetHeaderSchema = z.object({
  unitName: z.string(),
  chassis: z.string(),
  model: z.string(),
  tonnage: z.number(),
  techBase: z.string(),
  rulesLevel: z.string(),
  era: z.string(),
  role: z.string().optional(),
  engineDescription: z.string().optional(),
  /** Absent means unknown (never 0 for unknown). */
  battleValue: z.number().optional(),
  /** Absent means not calculated (never 0 for unknown). */
  cost: z.number().optional(),
});

export const RecordSheetMovementSchema = z.object({
  walkMP: z.number(),
  runMP: z.number(),
  jumpMP: z.number(),
  jumpJetType: z.string().optional(),
  hasMASC: z.boolean(),
  hasTSM: z.boolean(),
  hasSupercharger: z.boolean(),
});

export const LocationArmorSchema = z.object({
  location: z.string(),
  abbreviation: z.string(),
  current: z.number(),
  maximum: z.number(),
  rear: z.number().optional(),
  rearMaximum: z.number().optional(),
});

export const RecordSheetArmorSchema = z.object({
  type: z.string(),
  totalPoints: z.number(),
  locations: z.array(LocationArmorSchema),
});

export const LocationStructureSchema = z.object({
  location: z.string(),
  abbreviation: z.string(),
  points: z.number(),
});

export const RecordSheetStructureSchema = z.object({
  type: z.string(),
  totalPoints: z.number(),
  locations: z.array(LocationStructureSchema),
});

export const RecordSheetEquipmentSchema = z.object({
  id: z.string(),
  name: z.string(),
  location: z.string(),
  locationAbbr: z.string(),
  heat: numberOrStringSchema,
  damage: numberOrStringSchema,
  damageCode: z.string().optional(),
  minimum: numberOrStringSchema,
  short: numberOrStringSchema,
  medium: numberOrStringSchema,
  long: numberOrStringSchema,
  quantity: z.number(),
  isWeapon: z.boolean(),
  isAmmo: z.boolean(),
  isEquipment: z.boolean().optional(),
  ammoCount: z.number().optional(),
});

export const RecordSheetHeatSinksSchema = z.object({
  type: z.string(),
  count: z.number(),
  capacity: z.number(),
  integrated: z.number(),
  external: z.number(),
});

export const RecordSheetCriticalSlotSchema = z.object({
  slotNumber: z.number(),
  content: z.string(),
  isSystem: z.boolean(),
  isHittable: z.boolean(),
  isRollAgain: z.boolean(),
  equipmentId: z.string().optional(),
});

export const LocationCriticalsSchema = z.object({
  location: z.string(),
  abbreviation: z.string(),
  slots: z.array(RecordSheetCriticalSlotSchema),
});

export const RecordSheetPilotSchema = z.object({
  name: z.string(),
  gunnery: z.number(),
  piloting: z.number(),
  wounds: z.number(),
  edge: z.number().optional(),
});

export const RecordSheetSPAEntrySchema = z.object({
  abilityId: z.string(),
  displayName: z.string(),
  category: z.string(),
  headline: z.string(),
  truncatedDescription: z.string(),
  xpSpent: z.number().optional(),
});

export const MechRecordSheetCrewSchema = z
  .object({
    crewType: z.enum(MECH_CREW_TYPES),
    slots: z.array(
      z
        .object({
          slotIndex: z.number().int().nonnegative(),
          role: z.enum(MECH_CREW_ROLES),
          pilot: RecordSheetPilotSchema.omit({ edge: true })
            .strict()
            .optional(),
        })
        .strict(),
    ),
  })
  .strict()
  .superRefine((crew, ctx) => {
    const expected = getMechCrewRoles(crew.crewType);
    if (crew.slots.length !== expected.length) {
      ctx.addIssue({
        code: 'custom',
        path: ['slots'],
        message: 'Crew roster must contain every native slot',
      });
    }
    crew.slots.forEach((slot, index) => {
      if (slot.slotIndex !== index || slot.role !== expected[index]) {
        ctx.addIssue({
          code: 'custom',
          path: ['slots', index],
          message: 'Crew index and role must match native roster order',
        });
      }
    });
  });

export const MechRecordSheetDataSchema = z.object({
  unitType: z.literal('mech'),
  header: RecordSheetHeaderSchema,
  movement: RecordSheetMovementSchema,
  armor: RecordSheetArmorSchema,
  structure: RecordSheetStructureSchema,
  equipment: z.array(RecordSheetEquipmentSchema),
  heatSinks: RecordSheetHeatSinksSchema,
  criticals: z.array(LocationCriticalsSchema),
  pilot: RecordSheetPilotSchema.optional(),
  crew: MechRecordSheetCrewSchema.optional(),
  specialAbilities: z.array(RecordSheetSPAEntrySchema).optional(),
  mechType: z.enum(['biped', 'quad', 'tripod', 'lam', 'quadvee']),
});

export const VehicleCrewMemberSchema = z.object({
  role: z.enum(['driver', 'gunner', 'commander']),
  name: z.string().optional(),
  gunnery: z.number(),
  piloting: z.number(),
  specialAbilities: z.array(RecordSheetSPAEntrySchema).optional(),
});

export const VehicleLocationArmorSchema = z.object({
  location: z.enum(RECORD_SHEET_VEHICLE_ARMOR_LOCATIONS),
  current: z.number(),
  maximum: z.number().optional(),
  bar: z.number().optional(),
});

export const VehicleRecordSheetDataSchema = z.object({
  unitType: z.literal('vehicle'),
  header: RecordSheetHeaderSchema,
  motionType: z.enum(RECORD_SHEET_VEHICLE_MOTION_TYPES),
  isSuperheavy: z.boolean().optional(),
  isSupportVehicle: z.boolean().optional(),
  turretConfig: z.enum(['None', 'Single', 'Dual', 'Front', 'Rear', 'Sponson']),
  cruiseMP: z.number(),
  flankMP: z.number(),
  jumpMP: z.number().optional(),
  armorType: z.string(),
  armorLocations: z.array(VehicleLocationArmorSchema),
  crew: z.array(VehicleCrewMemberSchema),
  equipment: z.array(RecordSheetEquipmentSchema),
  barRating: z.number().optional(),
  pilot: RecordSheetPilotSchema.optional(),
  specialAbilities: z.array(RecordSheetSPAEntrySchema).optional(),
});

export const AerospaceArcArmorSchema = z.object({
  arc: z.enum(AEROSPACE_ARC_LABELS),
  current: z.number(),
  maximum: z.number().optional(),
});

export const AerospaceRecordSheetDataSchema = z.object({
  unitType: z.literal('aerospace'),
  isConventional: z.boolean().optional(),
  isFixedWingSupport: z.boolean().optional(),
  smallCraftMotionType: z.enum(AerospaceMotionType).optional(),
  header: RecordSheetHeaderSchema,
  structuralIntegrity: z.number(),
  fuelPoints: z.number(),
  safeThrust: z.number(),
  maxThrust: z.number(),
  heatSinks: RecordSheetHeatSinksSchema,
  armorType: z.string(),
  barRating: z.number().optional(),
  armorArcs: z.array(AerospaceArcArmorSchema),
  equipment: z.array(RecordSheetEquipmentSchema),
  bombBaySlots: z.number(),
  pilot: RecordSheetPilotSchema.optional(),
  specialAbilities: z.array(RecordSheetSPAEntrySchema).optional(),
});

export const BattleArmorTrooperSchema = z.object({
  index: z.number(),
  armorPips: z.number(),
  maximumArmorPips: z.number(),
  modularWeapon: z.string().optional(),
  apWeapon: z.string().optional(),
  gunnery: z.number(),
  antiMech: z.number(),
  specialAbilities: z.array(RecordSheetSPAEntrySchema).optional(),
});

export const BattleArmorRecordSheetDataSchema = z.object({
  unitType: z.literal('battlearmor'),
  header: RecordSheetHeaderSchema,
  squadSize: z.number(),
  troopers: z.array(BattleArmorTrooperSchema),
  armorType: z.string().optional(),
  capabilities: z
    .object({
      mechanized: z.boolean(),
      swarm: z.boolean(),
      leg: z.boolean(),
      ap: z.boolean(),
    })
    .optional(),
  equipment: z.array(RecordSheetEquipmentSchema).optional(),
  manipulators: z.object({ left: z.string(), right: z.string() }),
  jumpMP: z.number(),
  walkMP: z.number(),
  umuMP: z.number(),
  vtolMP: z.number(),
  movementMode: z.enum(['ground', 'jump', 'vtol', 'umu']).optional(),
  specialAbilities: z.array(RecordSheetSPAEntrySchema).optional(),
});

export const InfantryFieldGunSheetSchema = z.object({
  name: z.string(),
  count: z.number(),
  damage: numberOrStringSchema,
  /** Ranges the source does not carry stay absent (printed as dashes). */
  minimumRange: z.number().optional(),
  shortRange: z.number().optional(),
  mediumRange: z.number().optional(),
  longRange: z.number().optional(),
  ammoRounds: z.number().optional(),
});

export const InfantryPlatoonCompositionSheetSchema = z.object({
  squads: z.number(),
  troopersPerSquad: z.number(),
});

export const InfantryWeaponSheetSchema = z.object({
  name: z.string(),
  damage: numberOrStringSchema,
  infantryDamage: z.number().nonnegative().optional(),
  /** Absent only for an unresolved weapon, which has no facts to print. */
  minimumRange: z.number().optional(),
  shortRange: z.number().optional(),
  mediumRange: z.number().optional(),
  longRange: z.number().optional(),
  unresolved: z.string().optional(),
  ammoType: z.string().optional(),
  heat: z.number().optional(),
  special: z.array(z.string()).optional(),
});

export const InfantrySecondaryWeaponSheetSchema =
  InfantryWeaponSheetSchema.extend({
    perTrooperRatio: z.number(),
    count: z.number().optional(),
  });

export const InfantryRecordSheetDataSchema = z.object({
  unitType: z.literal('infantry'),
  header: RecordSheetHeaderSchema,
  platoonSize: z.number(),
  platoonComposition: InfantryPlatoonCompositionSheetSchema,
  motiveType: z.enum(['Foot', 'Motorized', 'Jump', 'Mechanized', 'Beast']),
  movement: infantryEditorSchema
    .pick({ groundMP: true, jumpMP: true, umuMP: true })
    .extend({ declaration: z.string().min(1) })
    .optional(),
  armorKit: z.string(),
  primaryWeapon: InfantryWeaponSheetSchema,
  secondaryWeapons: z.array(InfantrySecondaryWeaponSheetSchema),
  fieldGun: InfantryFieldGunSheetSchema.optional(),
  specialization: z.string().optional(),
  antiMechTraining: z.boolean(),
  gunnery: z.number(),
  antiMech: z.number(),
  specialAbilities: z.array(RecordSheetSPAEntrySchema).optional(),
});

const protoArmorValueSchema = z.object({
  current: z.number(),
  maximum: z.number(),
});

export const ProtoMechUnitSchema = z.object({
  index: z.number(),
  armorByLocation: z.object({
    Head: protoArmorValueSchema,
    Torso: protoArmorValueSchema,
    'Left Arm': protoArmorValueSchema,
    'Right Arm': protoArmorValueSchema,
    Legs: protoArmorValueSchema,
    'Main Gun': protoArmorValueSchema,
  }),
});

export const ProtoMechRecordSheetDataSchema = z.object({
  unitType: z.literal('protomech'),
  header: RecordSheetHeaderSchema,
  pointSize: z.number(),
  protos: z.array(ProtoMechUnitSchema),
  mainGun: z.string().optional(),
  hasMainGun: z.boolean().optional(),
  isQuad: z.boolean().optional(),
  mainGunAmmo: z.number().optional(),
  hasUMU: z.boolean(),
  isGlider: z.boolean(),
  walkMP: z.number(),
  runMP: z.number().int().nonnegative().optional(),
  boostedRunMP: z.number().int().nonnegative().optional(),
  umuMP: z.number().int().nonnegative().optional(),
  jumpMP: z.number(),
  equipment: z.array(RecordSheetEquipmentSchema),
  pilot: RecordSheetPilotSchema.optional(),
  specialAbilities: z.array(RecordSheetSPAEntrySchema).optional(),
});

export const RecordSheetDataSchema = z.discriminatedUnion('unitType', [
  MechRecordSheetDataSchema,
  VehicleRecordSheetDataSchema,
  AerospaceRecordSheetDataSchema,
  BattleArmorRecordSheetDataSchema,
  InfantryRecordSheetDataSchema,
  ProtoMechRecordSheetDataSchema,
]);
