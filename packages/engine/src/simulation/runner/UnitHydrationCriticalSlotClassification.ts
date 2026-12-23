import type { CriticalSlotComponentType } from '@/utils/gameplay/criticalHitResolution';

import { ActuatorType } from '@/types/construction/MechConfigurationSystem';
import { weaponExplosionDamage } from '@/utils/gameplay/weaponExplosion';

import type { IWeapon } from '../ai/types';
import type { IUnitEquipmentEntry } from './UnitHydrationTypes';

import {
  resolveSingularCriticalSlotWeaponBinding,
  type ICriticalSlotWeaponBinding,
} from './criticalSlotWeaponIdentity';
import { isAmmunitionCriticalSlot } from './UnitHydrationAmmo';
import { artemisFcsKindFromNormalizedId } from './UnitHydrationArtemis';
import {
  blueShieldExplosionDamageForCriticalSlot,
  equipmentEntryForCriticalSlotWeapon,
  equipmentExplosionMetadataForCriticalSlot,
  hotLoadedCriticalMetadataFromEquipmentEntry,
  isBlueShieldParticleFieldDamperCriticalSlot,
  isEmergencyCoolantSystemCriticalSlot,
  isExtendedFuelTankCriticalSlot,
  isPrototypeImprovedJumpJetCriticalSlot,
  isRiscLaserPulseModuleCriticalSlot,
  linkedWeaponForRiscLaserPulseModule,
} from './UnitHydrationCriticalSlotSupport';
import {
  normalizeCriticalSlotText,
  stripCriticalSlotRearMarker,
} from './UnitHydrationText';

export interface ICriticalSlotComponentClassification {
  readonly componentType: CriticalSlotComponentType;
  readonly actuatorType?: ActuatorType;
  readonly weaponId?: string;
  readonly linkedCriticalWeaponId?: string;
  readonly linkedCriticalWeaponName?: string;
  readonly hotLoaded?: boolean;
  readonly explosionDamage?: number;
  readonly explosionRequiresSecondaryEffects?: boolean;
}

export interface IClassifyCriticalSlotOptions {
  /**
   * Explicit per-slot weapon binding from `bindCriticalSlotWeaponsForLocation`.
   * - `ICriticalSlotWeaponBinding`: slot matched weapon candidate(s) in location context.
   * - `null`: location binder already ran and confirmed this slot is not a weapon slot.
   * - `undefined` (omitted): direct singular classification fallback.
   */
  readonly weaponBinding?: ICriticalSlotWeaponBinding | null;
}

interface ICriticalSlotClassificationContext {
  readonly slotText: string;
  readonly normalized: string;
  readonly sourceLocation: string;
  readonly aiWeapons: readonly IWeapon[];
  readonly equipmentEntries: readonly IUnitEquipmentEntry[];
  readonly weaponBinding?: ICriticalSlotWeaponBinding | null;
}

type CriticalSlotClassifier = (
  context: ICriticalSlotClassificationContext,
) => ICriticalSlotComponentClassification | undefined;

const ACTUATOR_TYPE_BY_SLOT_TEXT: Readonly<Record<string, ActuatorType>> = {
  [normalizeCriticalSlotText(ActuatorType.SHOULDER)]: ActuatorType.SHOULDER,
  [normalizeCriticalSlotText(ActuatorType.UPPER_ARM)]: ActuatorType.UPPER_ARM,
  [normalizeCriticalSlotText(ActuatorType.LOWER_ARM)]: ActuatorType.LOWER_ARM,
  [normalizeCriticalSlotText(ActuatorType.HAND)]: ActuatorType.HAND,
  [normalizeCriticalSlotText(ActuatorType.HIP)]: ActuatorType.HIP,
  [normalizeCriticalSlotText(ActuatorType.UPPER_LEG)]: ActuatorType.UPPER_LEG,
  [normalizeCriticalSlotText(ActuatorType.LOWER_LEG)]: ActuatorType.LOWER_LEG,
  [normalizeCriticalSlotText(ActuatorType.FOOT)]: ActuatorType.FOOT,
};

const SYSTEM_COMPONENT_CLASSIFIERS: readonly {
  readonly matches: (normalized: string) => boolean;
  readonly componentType: CriticalSlotComponentType;
}[] = [
  {
    matches: (normalized) => normalized.includes('lifesupport'),
    componentType: 'life_support',
  },
  {
    // Not the C3 Remote Sensor Launcher or the Remote Sensor Dispenser.
    matches: (normalized) => normalized.startsWith('sensor'),
    componentType: 'sensor',
  },
  {
    matches: (normalized) => normalized.includes('cockpit'),
    componentType: 'cockpit',
  },
  {
    matches: (normalized) => normalized.includes('gyro'),
    componentType: 'gyro',
  },
  {
    // Not a Re-engineered Laser, which is a weapon.
    matches: (normalized) =>
      normalized.includes('engine') && !normalized.includes('reengineered'),
    componentType: 'engine',
  },
  {
    matches: (normalized) => normalized.includes('heatsink'),
    componentType: 'heat_sink',
  },
];

const FIXED_EXPLOSIVE_EQUIPMENT_CLASSIFIERS: readonly {
  readonly matches: (normalized: string) => boolean;
  readonly explosionDamage: number;
}[] = [
  {
    matches: isPrototypeImprovedJumpJetCriticalSlot,
    explosionDamage: 10,
  },
  {
    matches: isExtendedFuelTankCriticalSlot,
    explosionDamage: 20,
  },
  {
    matches: isEmergencyCoolantSystemCriticalSlot,
    explosionDamage: 5,
  },
];

const CRITICAL_SLOT_CLASSIFIERS: readonly CriticalSlotClassifier[] = [
  // First: `ISC3Sensors` is launcher ammunition, not the 'Mech's sensors.
  classifyAmmo,
  classifyActuator,
  classifySystemComponent,
  classifyFixedExplosiveEquipment,
  classifyBlueShieldParticleFieldDamper,
  classifyRiscLaserPulseModule,
  classifyArtemisFcs,
  classifyWeapon,
  classifyEquipmentExplosion,
  classifyJumpJet,
];

/**
 * Single-owner predicate for critical slots classified as non-weapon systems,
 * actuators, special equipment, jump jets, or ammo so location-level weapon
 * binding never counts them as weapon occurrences or creates orphans.
 */
export function isNonWeaponCriticalSlot(slotText: string): boolean {
  const normalized = normalizeCriticalSlotText(
    stripCriticalSlotRearMarker(slotText),
  );
  return (
    ACTUATOR_TYPE_BY_SLOT_TEXT[normalized] !== undefined ||
    SYSTEM_COMPONENT_CLASSIFIERS.some((entry) => entry.matches(normalized)) ||
    FIXED_EXPLOSIVE_EQUIPMENT_CLASSIFIERS.some((entry) =>
      entry.matches(normalized),
    ) ||
    isBlueShieldParticleFieldDamperCriticalSlot(normalized) ||
    isRiscLaserPulseModuleCriticalSlot(normalized) ||
    artemisFcsKindFromNormalizedId(normalized) !== undefined ||
    normalized.includes('jumpjet') ||
    isAmmunitionCriticalSlot(slotText)
  );
}

export function classifyCriticalSlotComponent(
  slotText: string,
  sourceLocation: string,
  aiWeapons: readonly IWeapon[],
  equipmentEntries: readonly IUnitEquipmentEntry[] = [],
  options?: IClassifyCriticalSlotOptions,
): ICriticalSlotComponentClassification {
  const context: ICriticalSlotClassificationContext = {
    slotText,
    normalized: normalizeCriticalSlotText(
      stripCriticalSlotRearMarker(slotText),
    ),
    sourceLocation,
    aiWeapons,
    equipmentEntries,
    ...(options?.weaponBinding !== undefined
      ? { weaponBinding: options.weaponBinding }
      : {}),
  };

  for (const classifier of CRITICAL_SLOT_CLASSIFIERS) {
    const classification = classifier(context);
    if (classification !== undefined) return classification;
  }

  return { componentType: 'equipment' };
}

function classifyActuator({
  normalized,
}: ICriticalSlotClassificationContext):
  | ICriticalSlotComponentClassification
  | undefined {
  const actuatorType = ACTUATOR_TYPE_BY_SLOT_TEXT[normalized];
  return actuatorType !== undefined
    ? { componentType: 'actuator', actuatorType }
    : undefined;
}

function classifySystemComponent({
  normalized,
}: ICriticalSlotClassificationContext):
  | ICriticalSlotComponentClassification
  | undefined {
  const systemComponent = SYSTEM_COMPONENT_CLASSIFIERS.find((entry) =>
    entry.matches(normalized),
  );
  return systemComponent !== undefined
    ? { componentType: systemComponent.componentType }
    : undefined;
}

function classifyFixedExplosiveEquipment({
  normalized,
}: ICriticalSlotClassificationContext):
  | ICriticalSlotComponentClassification
  | undefined {
  const equipment = FIXED_EXPLOSIVE_EQUIPMENT_CLASSIFIERS.find((entry) =>
    entry.matches(normalized),
  );
  return equipment !== undefined
    ? explosiveEquipmentClassification(equipment.explosionDamage)
    : undefined;
}

function explosiveEquipmentClassification(
  explosionDamage: number,
): ICriticalSlotComponentClassification {
  return {
    componentType: 'equipment',
    explosionDamage,
    explosionRequiresSecondaryEffects: true,
  };
}

function classifyBlueShieldParticleFieldDamper({
  equipmentEntries,
  normalized,
  sourceLocation,
}: ICriticalSlotClassificationContext):
  | ICriticalSlotComponentClassification
  | undefined {
  if (!isBlueShieldParticleFieldDamperCriticalSlot(normalized)) {
    return undefined;
  }

  const explosionDamage = blueShieldExplosionDamageForCriticalSlot(
    sourceLocation,
    equipmentEntries,
  );
  return {
    componentType: 'equipment',
    ...(explosionDamage !== undefined
      ? {
          explosionDamage,
          explosionRequiresSecondaryEffects: true,
        }
      : {}),
  };
}

function classifyRiscLaserPulseModule({
  aiWeapons,
  equipmentEntries,
  normalized,
  sourceLocation,
}: ICriticalSlotClassificationContext):
  | ICriticalSlotComponentClassification
  | undefined {
  if (!isRiscLaserPulseModuleCriticalSlot(normalized)) return undefined;

  const linkedWeapon = linkedWeaponForRiscLaserPulseModule(
    sourceLocation,
    equipmentEntries,
    aiWeapons,
  );
  return equipmentClassificationWithLinkedWeapon(linkedWeapon);
}

function classifyArtemisFcs({
  normalized,
}: ICriticalSlotClassificationContext):
  | ICriticalSlotComponentClassification
  | undefined {
  return artemisFcsKindFromNormalizedId(normalized) === undefined
    ? undefined
    : { componentType: 'equipment' };
}

function equipmentClassificationWithLinkedWeapon(
  linkedWeapon: IWeapon | undefined,
): ICriticalSlotComponentClassification {
  return {
    componentType: 'equipment',
    ...(linkedWeapon !== undefined
      ? {
          linkedCriticalWeaponId: linkedWeapon.id,
          linkedCriticalWeaponName: linkedWeapon.name,
        }
      : {}),
  };
}

function weaponClassification(
  slotText: string,
  sourceLocation: string,
  weapon: IWeapon,
  equipmentEntries: readonly IUnitEquipmentEntry[],
): ICriticalSlotComponentClassification {
  const sourceEquipment = equipmentEntryForCriticalSlotWeapon(
    slotText,
    sourceLocation,
    weapon,
    equipmentEntries,
  );
  const hotLoadedMetadata = hotLoadedCriticalMetadataFromEquipmentEntry(
    sourceEquipment,
    equipmentEntries,
  );
  const explosionDamage = weaponExplosionDamage(weapon.name);
  return {
    componentType: 'weapon',
    weaponId: weapon.id,
    ...(explosionDamage > 0 ? { explosionDamage } : {}),
    ...(hotLoadedMetadata ?? {}),
  };
}

function classifyWeapon({
  aiWeapons,
  equipmentEntries,
  slotText,
  sourceLocation,
  weaponBinding,
}: ICriticalSlotClassificationContext):
  | ICriticalSlotComponentClassification
  | undefined {
  if (weaponBinding !== undefined) {
    if (weaponBinding === null) return undefined;
    if (weaponBinding.weapon === undefined) {
      return weaponBinding.ambiguous ? { componentType: 'weapon' } : undefined;
    }
    return weaponClassification(
      slotText,
      sourceLocation,
      weaponBinding.weapon,
      equipmentEntries,
    );
  }

  const resolution = resolveSingularCriticalSlotWeaponBinding(
    slotText,
    sourceLocation,
    aiWeapons,
  );
  if (resolution === undefined) return undefined;
  if (resolution.weapon === undefined) {
    return resolution.ambiguous ? { componentType: 'weapon' } : undefined;
  }
  return weaponClassification(
    slotText,
    sourceLocation,
    resolution.weapon,
    equipmentEntries,
  );
}

function classifyEquipmentExplosion({
  equipmentEntries,
  normalized,
  sourceLocation,
}: ICriticalSlotClassificationContext):
  | ICriticalSlotComponentClassification
  | undefined {
  const sourceEquipmentExplosionMetadata =
    equipmentExplosionMetadataForCriticalSlot(
      normalized,
      sourceLocation,
      equipmentEntries,
    );
  return sourceEquipmentExplosionMetadata !== undefined
    ? {
        componentType: 'equipment',
        ...sourceEquipmentExplosionMetadata,
      }
    : undefined;
}

function classifyJumpJet({
  normalized,
}: ICriticalSlotClassificationContext):
  | ICriticalSlotComponentClassification
  | undefined {
  return normalized.includes('jumpjet')
    ? { componentType: 'jump_jet' }
    : undefined;
}

function classifyAmmo({
  slotText,
}: ICriticalSlotClassificationContext):
  | ICriticalSlotComponentClassification
  | undefined {
  return isAmmunitionCriticalSlot(slotText)
    ? { componentType: 'ammo' }
    : undefined;
}
