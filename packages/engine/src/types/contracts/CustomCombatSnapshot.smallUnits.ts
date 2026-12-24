/**
 * Recorded construction of a saved infantry platoon or battle armor squad:
 * the unit contract's own fields, which the battle adapter and the Battle
 * Value read. Values are validated by the unit contract; editor and library
 * fields are not listed, so they are not recorded.
 */

import { z } from 'zod';

import { UNIT_DEFINITION_FAMILIES } from '@/services/units/unitLoaderService/definitionTypes';

import { UnitContract } from './generated/unit.zod';

/** Fields recorded as the design states them, when it states them. */
function carried<K extends string>(...keys: readonly K[]) {
  return Object.fromEntries(
    keys.map((key) => [key, z.unknown().optional()]),
  ) as Record<K, z.ZodOptional<z.ZodUnknown>>;
}

const identity = {
  id: z.string().min(1),
  chassis: z.string(),
  model: z.string().optional(),
  variant: z.string().optional(),
  year: z.number().int(),
  tonnage: z.number().nonnegative().optional(),
  ...carried(
    'techBase',
    'componentTechBases',
    'rulesLevel',
    'era',
    'motionType',
    'equipment',
  ),
};

const validContract = (value: unknown): boolean =>
  UnitContract.safeParse(value).success;

export const infantrySnapshot = z
  .object({
    ...identity,
    family: z.literal('infantry'),
    unitType: z.enum(UNIT_DEFINITION_FAMILIES.infantry.unitTypes),
    platoon: z.looseObject({}),
    primaryWeapon: z.union([z.string(), z.looseObject({})]),
    ...carried(
      'secondaryWeapon',
      'motiveType',
      'beastMount',
      'armorKit',
      'damageDivisor',
      'customArmorDamageDivisor',
      'customArmorName',
      'armorFlags',
      'effectiveArmorFlags',
      'specializations',
      'augmentations',
      'prostheticEnhancements',
      'prostheticEnhancementCounts',
      'disposableWeapon',
      'srmMunition',
      'fieldGuns',
    ),
  })
  .strict()
  .refine(validContract, 'Infantry definition required');

export const battleArmorSnapshot = z
  .object({
    ...identity,
    family: z.literal('battlearmor'),
    unitType: z.enum(UNIT_DEFINITION_FAMILIES.battlearmor.unitTypes),
    squadSize: z.number().int().positive(),
    armorPerTrooper: z.number().int().nonnegative(),
    armor: z.looseObject({ type: z.string() }),
    ...carried(
      'weightClass',
      'chassisType',
      'movement',
      'manipulators',
      'hasAntiPersonnelMount',
      'hasModularWeaponMount',
      'clanChassis',
      'isExoskeleton',
      'clanExoWithoutHarJel',
      'turretSize',
      'hasModularTurret',
      'abilities',
      'quirks',
      'weaponQuirks',
    ),
  })
  .strict()
  .refine(validContract, 'Battle armor definition required');
