import type { ITemporalEntity } from '@/types/core/ITemporalEntity';

import { getEquipmentCalculatorService } from '@/services/equipment/EquipmentCalculatorService';
/**
 * Physical Weapon Type Definitions
 *
 * Defines melee and physical weapons for BattleMechs.
 */

import { RulesLevel } from '../enums/RulesLevel';
import { TechBase } from '../enums/TechBase';

/**
 * Physical weapon type enumeration
 */
export enum PhysicalWeaponType {
  HATCHET = 'Hatchet',
  SWORD = 'Sword',
  CLAWS = 'Claws',
  MACE = 'Mace',
  LANCE = 'Lance',
  FLAIL = 'Flail',
  WRECKING_BALL = 'Wrecking Ball',
  TALONS = 'Talons',
  RETRACTABLE_BLADE = 'Retractable Blade',
}

/** What one piece of arm gear asks of the arm that mounts it. */
export interface IArmActuatorNeeds {
  /** Requires lower arm actuator */
  readonly requiresLowerArm: boolean;
  /** Requires hand actuator */
  readonly requiresHand: boolean;
  /** Takes the hand's place: the arm may not keep a hand actuator. */
  readonly replacesHand: boolean;
  /** Takes the lower arm's place: the arm may not keep that actuator. */
  readonly replacesLowerArm: boolean;
}

const needs = (overrides: Partial<IArmActuatorNeeds>): IArmActuatorNeeds => ({
  requiresLowerArm: false,
  requiresHand: false,
  replacesHand: false,
  replacesLowerArm: false,
  ...overrides,
});

const HELD = needs({ requiresLowerArm: true, requiresHand: true });
const ON_LOWER_ARM = needs({ requiresLowerArm: true });
const FOR_HAND = needs({ requiresLowerArm: true, replacesHand: true });

/**
 * Actuator needs by equipment id, the one owner: MegaMek TestMek.java
 * replacesHandActuator 1599-1613, requiresHandActuator 1618-1628,
 * requiresLowerArm 1635-1639, replacesLowerArm 1646-1648. Gear not listed
 * asks nothing.
 */
export const ARM_ACTUATOR_NEEDS: Readonly<Record<string, IArmActuatorNeeds>> = {
  hatchet: HELD,
  sword: HELD,
  mace: HELD,
  'chain-whip': HELD,
  smallvibroblade: HELD,
  mediumvibroblade: HELD,
  largevibroblade: HELD,
  lance: ON_LOWER_ARM,
  'retractable-blade': ON_LOWER_ARM,
  claw: FOR_HAND,
  claws: FOR_HAND,
  'salvage-arm': FOR_HAND,
  flail: FOR_HAND,
  'wrecking-ball': FOR_HAND,
  chainsaw: FOR_HAND,
  'dual-saw': FOR_HAND,
  backhoe: FOR_HAND,
  'mining-drill': FOR_HAND,
  'rock-cutter': FOR_HAND,
  'spot-welder': FOR_HAND,
  'heavy-duty-pile-driver': needs({ replacesLowerArm: true }),
};

/**
 * Physical weapon interface
 */
export interface IPhysicalWeapon
  extends
    Pick<
      ITemporalEntity,
      'introductionYear' | 'extinctionYear' | 'reintroductionYear'
    >,
    Pick<IArmActuatorNeeds, 'requiresLowerArm' | 'requiresHand'> {
  readonly type: PhysicalWeaponType;
  readonly name: string;
  readonly techBase: TechBase;
  readonly rulesLevel: RulesLevel;
  /** Weight formula type */
  readonly weightFormula: 'tonnage_divisor' | 'fixed';
  /** For tonnage_divisor: weight = ceil(tonnage / divisor) */
  readonly tonnageDivisor?: number;
  /** For fixed: exact weight */
  readonly fixedWeight?: number;
  /** Critical slots per weapon */
  readonly criticalSlots: number;
  /** Valid locations for mounting */
  readonly validLocations: readonly string[];
}

/**
 * Physical weapon definitions
 */
export const PHYSICAL_WEAPON_DEFINITIONS: readonly IPhysicalWeapon[] = [
  {
    type: PhysicalWeaponType.HATCHET,
    name: 'Hatchet',
    techBase: TechBase.INNER_SPHERE,
    rulesLevel: RulesLevel.STANDARD,
    weightFormula: 'tonnage_divisor',
    tonnageDivisor: 15,
    criticalSlots: 0, // Calculated: 1 per 15 tons
    requiresLowerArm: ARM_ACTUATOR_NEEDS['hatchet']!.requiresLowerArm,
    requiresHand: ARM_ACTUATOR_NEEDS['hatchet']!.requiresHand,
    validLocations: ['Left Arm', 'Right Arm'],
    introductionYear: 2515,
  },
  {
    type: PhysicalWeaponType.SWORD,
    name: 'Sword',
    techBase: TechBase.INNER_SPHERE,
    rulesLevel: RulesLevel.STANDARD,
    weightFormula: 'tonnage_divisor',
    tonnageDivisor: 15,
    criticalSlots: 0, // Calculated
    requiresLowerArm: ARM_ACTUATOR_NEEDS['sword']!.requiresLowerArm,
    requiresHand: ARM_ACTUATOR_NEEDS['sword']!.requiresHand,
    validLocations: ['Left Arm', 'Right Arm'],
    introductionYear: 3058,
  },
  {
    type: PhysicalWeaponType.CLAWS,
    name: 'Claws',
    techBase: TechBase.CLAN,
    rulesLevel: RulesLevel.EXPERIMENTAL,
    weightFormula: 'tonnage_divisor',
    tonnageDivisor: 15,
    criticalSlots: 0,
    requiresLowerArm: ARM_ACTUATOR_NEEDS['claws']!.requiresLowerArm,
    requiresHand: ARM_ACTUATOR_NEEDS['claws']!.requiresHand,
    validLocations: ['Left Arm', 'Right Arm'],
    introductionYear: 3060,
  },
  {
    type: PhysicalWeaponType.MACE,
    name: 'Mace',
    techBase: TechBase.INNER_SPHERE,
    rulesLevel: RulesLevel.ADVANCED,
    weightFormula: 'tonnage_divisor',
    tonnageDivisor: 10,
    criticalSlots: 0,
    requiresLowerArm: ARM_ACTUATOR_NEEDS['mace']!.requiresLowerArm,
    requiresHand: ARM_ACTUATOR_NEEDS['mace']!.requiresHand,
    validLocations: ['Left Arm', 'Right Arm'],
    introductionYear: 3061,
  },
  {
    type: PhysicalWeaponType.LANCE,
    name: 'Lance',
    techBase: TechBase.INNER_SPHERE,
    rulesLevel: RulesLevel.ADVANCED,
    weightFormula: 'tonnage_divisor',
    tonnageDivisor: 20,
    criticalSlots: 0,
    requiresLowerArm: ARM_ACTUATOR_NEEDS['lance']!.requiresLowerArm,
    requiresHand: ARM_ACTUATOR_NEEDS['lance']!.requiresHand,
    validLocations: ['Left Arm', 'Right Arm'],
    introductionYear: 3064,
  },
  {
    type: PhysicalWeaponType.TALONS,
    name: 'Talons',
    techBase: TechBase.INNER_SPHERE,
    rulesLevel: RulesLevel.EXPERIMENTAL,
    weightFormula: 'tonnage_divisor',
    tonnageDivisor: 15,
    criticalSlots: 0,
    requiresLowerArm: false, // Leg mount
    requiresHand: false,
    validLocations: ['Left Leg', 'Right Leg'],
    introductionYear: 3072,
  },
  {
    type: PhysicalWeaponType.RETRACTABLE_BLADE,
    name: 'Retractable Blade',
    techBase: TechBase.INNER_SPHERE,
    rulesLevel: RulesLevel.ADVANCED,
    weightFormula: 'tonnage_divisor',
    tonnageDivisor: 20,
    criticalSlots: 0,
    requiresLowerArm: ARM_ACTUATOR_NEEDS['retractable-blade']!.requiresLowerArm,
    requiresHand: ARM_ACTUATOR_NEEDS['retractable-blade']!.requiresHand,
    validLocations: ['Left Arm', 'Right Arm'],
    introductionYear: 3069,
  },
  {
    type: PhysicalWeaponType.FLAIL,
    name: 'Flail',
    techBase: TechBase.INNER_SPHERE,
    rulesLevel: RulesLevel.ADVANCED,
    weightFormula: 'tonnage_divisor',
    tonnageDivisor: 10,
    criticalSlots: 0,
    requiresLowerArm: ARM_ACTUATOR_NEEDS['flail']!.requiresLowerArm,
    requiresHand: ARM_ACTUATOR_NEEDS['flail']!.requiresHand,
    validLocations: ['Left Arm', 'Right Arm'],
    introductionYear: 3064,
  },
  {
    type: PhysicalWeaponType.WRECKING_BALL,
    name: 'Wrecking Ball',
    techBase: TechBase.INNER_SPHERE,
    rulesLevel: RulesLevel.ADVANCED,
    weightFormula: 'tonnage_divisor',
    tonnageDivisor: 10,
    criticalSlots: 0,
    requiresLowerArm: ARM_ACTUATOR_NEEDS['wrecking-ball']!.requiresLowerArm,
    requiresHand: ARM_ACTUATOR_NEEDS['wrecking-ball']!.requiresHand,
    validLocations: ['Left Torso', 'Right Torso'],
    introductionYear: 3054,
  },
] as const;

/**
 * Get physical weapon definition by type
 */
function getPhysicalWeaponDefinition(
  type: PhysicalWeaponType,
): IPhysicalWeapon | undefined {
  return PHYSICAL_WEAPON_DEFINITIONS.find((w) => w.type === type);
}

/** Audited sizing delegates to the shared formula registry; identity stays unchanged. */
function auditedSizing(
  type: PhysicalWeaponType,
  tonnage: number,
  isQuad = false,
) {
  if (
    ![
      PhysicalWeaponType.SWORD,
      PhysicalWeaponType.RETRACTABLE_BLADE,
      PhysicalWeaponType.FLAIL,
      PhysicalWeaponType.WRECKING_BALL,
      PhysicalWeaponType.TALONS,
      PhysicalWeaponType.CLAWS,
    ].includes(type)
  )
    return undefined;
  return getEquipmentCalculatorService().calculateProperties(
    type.toLowerCase().replaceAll(' ', '-'),
    { tonnage, isQuad },
  );
}

/**
 * Calculate physical weapon weight
 */
export function calculatePhysicalWeaponWeight(
  type: PhysicalWeaponType,
  mechTonnage: number,
): number {
  const def = getPhysicalWeaponDefinition(type);
  if (!def) return 0;

  const sizing = auditedSizing(type, mechTonnage);
  if (sizing) return sizing.weight;

  if (def.weightFormula === 'fixed') {
    return def.fixedWeight ?? 0;
  }

  return Math.ceil(mechTonnage / (def.tonnageDivisor ?? 15));
}

/**
 * Calculate physical weapon critical slots
 */
export function calculatePhysicalWeaponSlots(
  type: PhysicalWeaponType,
  mechTonnage: number,
  isQuad = false,
): number {
  const def = getPhysicalWeaponDefinition(type);
  if (!def) return 0;

  const sizing = auditedSizing(type, mechTonnage, isQuad);
  if (sizing) return sizing.criticalSlots;

  // Most physical weapons take 1 slot per 15 tons (rounded up)
  if (
    def.type === PhysicalWeaponType.HATCHET ||
    def.type === PhysicalWeaponType.SWORD
  ) {
    return Math.ceil(mechTonnage / 15);
  }

  return Math.ceil(mechTonnage / 15);
}
