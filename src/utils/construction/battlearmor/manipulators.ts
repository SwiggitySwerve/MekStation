/**
 * Battle Armor Manipulator Utilities
 *
 * Validates manipulator selection and weapon/manipulator compatibility.
 *
 * @spec openspec/changes/add-battlearmor-construction/specs/battle-armor-unit-system/spec.md
 * Requirement: Weapon / Manipulator Compatibility
 */

import {
  BAChassisType,
  BAManipulator,
  BA_MANIPULATOR_DATA,
  BA_VALIDATION_RULES,
  IBAWeaponMount,
} from '@/types/unit/BattleArmorInterfaces';
import { ManipulatorType } from '@/types/unit/PersonnelInterfaces';

export interface ManipulatorValidationResult {
  readonly isValid: boolean;
  readonly errors: readonly string[];
}

/**
 * Compute the total mass (kg) contributed by a pair of manipulators.
 * Quad chassis has no manipulators — always returns 0.
 */
export function manipulatorMassKg(
  chassisType: BAChassisType,
  left: BAManipulator,
  right: BAManipulator,
): number {
  if (chassisType === BAChassisType.QUAD) return 0;
  return BA_MANIPULATOR_DATA[left].massKg + BA_MANIPULATOR_DATA[right].massKg;
}

/**
 * Validate that a weapon mounted on an arm has the required manipulator
 * type to support it.
 *
 * Heavy weapons (weaponWeight === 'heavy') require a manipulator that
 * has allowsHeavyWeapon === true (Battle Claw or Heavy Claw).
 */
export function validateWeaponManipulatorCompatibility(
  weapon: IBAWeaponMount,
  leftManipulator: BAManipulator,
  rightManipulator: BAManipulator,
): ManipulatorValidationResult {
  const errors: string[] = [];

  if (weapon.weaponWeight !== 'heavy') {
    return { isValid: true, errors };
  }

  // Determine which arm this weapon is mounted on and check that arm's manipulator
  const { location } = weapon;

  let manipulator: BAManipulator | null = null;
  if (location === 'Left Arm') {
    manipulator = leftManipulator;
  } else if (location === 'Right Arm') {
    manipulator = rightManipulator;
  }

  // Body/leg mounts do not need a manipulator gate
  if (manipulator === null) {
    return { isValid: true, errors };
  }

  const data = BA_MANIPULATOR_DATA[manipulator];
  if (!data.allowsHeavyWeapon) {
    errors.push(
      `${BA_VALIDATION_RULES.VAL_BA_MANIPULATOR}: ${weapon.name} requires Heavy Claw or Battle Claw`,
    );
  }

  return { isValid: errors.length === 0, errors };
}

/**
 * Validate all arm-mounted weapons against the squad's manipulators.
 * Returns combined errors for all incompatible weapons.
 */
export function validateAllManipulatorCompatibility(
  chassisType: BAChassisType,
  weapons: readonly IBAWeaponMount[],
  leftManipulator: BAManipulator,
  rightManipulator: BAManipulator,
): ManipulatorValidationResult {
  const errors: string[] = [];

  // Quad has no arms — arm mounts are already blocked elsewhere
  if (chassisType === BAChassisType.QUAD) {
    return { isValid: true, errors };
  }

  for (const weapon of weapons) {
    const result = validateWeaponManipulatorCompatibility(
      weapon,
      leftManipulator,
      rightManipulator,
    );
    errors.push(...result.errors);
  }

  return { isValid: errors.length === 0, errors };
}

/**
 * Every F_BA_MANIPULATOR MiscType (MiscType.java:11500-11821, pin 48fcb2f64),
 * keyed by each name EquipmentType.get resolves (EquipmentType.java:873-895,
 * case-insensitive): internal name (BattleArmor.java:112-119), lookup aliases
 * and display name (BattleArmor.java:127-139). The value is the internal name.
 */
const BA_MANIPULATOR_INTERNAL_NAMES: ReadonlyMap<string, string> = new Map(
  [
    ['BAArmoredGlove', 'BA Manipulators [Armored Gloves]'],
    ['BABasicManipulator', 'BA Manipulators [Manipulator (Basic)]'],
    [
      'BABasicManipulatorMineClearance',
      'BA Manipulator Adaptation [Mine Clearance Equipment]',
    ],
    ['BABattleClaw', 'BA Manipulators [Battle Claw]'],
    ['BABattleClawMagnets', 'BA Manipulator Adaptation [Magnetic Battle Claw]'],
    ['BABattleClawVibro', 'BA Manipulator Adaptation [Vibro-Claw]'],
    ['BAHeavyBattleClaw', 'BA Manipulators [Heavy Battle Claw]'],
    [
      'BAHeavyBattleClawMagnets',
      'Heavy Battle Claw (w/ Magnets)',
      'BA Manipulator Adaptation [Heavy Magnetic Battle Claw]',
    ],
    [
      'BAHeavyBattleClawVibro',
      'Heavy Battle Claw (w/ Vibro-Claws)',
      'BA Manipulator Adaptation [Heavy Vibro-Claw]',
    ],
    ['BASalvageArm', 'BA Manipulators [Salvage Arm]'],
    ['BACargoLifter', 'BA Manipulators [Cargo Lifter]'],
    ['BAIndustrialDrill', 'BA Manipulators [Industrial Drill]'],
  ].flatMap(([internal, ...names]) =>
    [internal, ...names].map((name) => [name.toLowerCase(), internal] as const),
  ),
);

/**
 * The manipulator internal name in each arm of a BA squad, from its BLK
 * mount lines in load order; null where the arm has none.
 *
 * BattleArmor.getManipulator (BattleArmor.java:1820-1828) takes the first
 * F_BA_MANIPULATOR mount whose mount location is that arm.
 * BLKBattleArmorFile.loadEquipment (BLKBattleArmorFile.java:213-255) sets the
 * mount location from the first of `:Body`, `:LA`, `:RA`, `:TU` the line
 * contains, then strips that tag and the DWP/SSWM/APM/Shots/SIZE qualifiers.
 * A line with a second location tag keeps it in its name and resolves nothing.
 * Slotless lines (unit location NONE) never count: BLKFile strips their tags
 * and mounts them at LOC_NONE (BLKFile.java:431-469).
 */
export function battleArmorArmManipulators(
  mounts: readonly {
    readonly equipmentId: string;
    readonly unitLocation?: string;
  }[],
): {
  readonly leftArm: string | null;
  readonly rightArm: string | null;
} {
  const arms = {
    leftArm: null as string | null,
    rightArm: null as string | null,
  };
  for (const { equipmentId: line, unitLocation } of mounts) {
    if (unitLocation === 'NONE') continue;
    const [arm, tag] = line.includes(':LA')
      ? (['leftArm', ':LA'] as const)
      : line.includes(':RA')
        ? (['rightArm', ':RA'] as const)
        : [];
    if (!arm || arms[arm] !== null) continue;
    const name = line
      .replaceAll(tag, '')
      .replace(/:DWP|:SSWM|:APM|:Shots\d+#/g, '')
      .replace(/:SIZE:.*$/i, '')
      .trim();
    arms[arm] = BA_MANIPULATOR_INTERNAL_NAMES.get(name.toLowerCase()) ?? null;
  }
  return arms;
}

/** Shared BLK and catalog manipulator interpretation. */
export function parseBattleArmorManipulator(
  input: string | null | undefined,
): ManipulatorType {
  // Internal names are CamelCase (BABattleClawVibro -> "battle vibro").
  const value = input
    ?.replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/Claw|Manipulator/g, '')
    .replace(/\s+/g, ' ')
    .toLowerCase();
  if (!value) return ManipulatorType.NONE;

  if (value.includes('armored glove')) return ManipulatorType.ARMORED_GLOVE;
  if (value.includes('heavy battle vibro'))
    return ManipulatorType.HEAVY_BATTLE_VIBRO;
  if (value.includes('heavy battle')) return ManipulatorType.HEAVY_BATTLE;
  if (value.includes('battle vibro')) return ManipulatorType.BATTLE_VIBRO;
  if (value.includes('battle')) return ManipulatorType.BATTLE;
  if (value.includes('basic mine')) return ManipulatorType.BASIC_MINE_CLEARANCE;
  if (value.includes('basic')) return ManipulatorType.BASIC;
  if (value.includes('cargo')) return ManipulatorType.CARGO_LIFTER;
  if (value.includes('drill')) return ManipulatorType.INDUSTRIAL_DRILL;
  if (value.includes('salvage')) return ManipulatorType.SALVAGE_ARM;

  return ManipulatorType.NONE;
}

/**
 * The short name of each manipulator by MegaMek internal name: the 12
 * F_BA_MANIPULATOR MiscTypes plus "None" (BattleArmor.MANIPULATOR_TYPE_STRINGS,
 * BattleArmor.java:112-119; shortName at MiscType.java:11500-11821; pin
 * 48fcb2f64). MegaMekLab's record sheet prints the short name, as every
 * manipulator's full name is over 20 characters
 * (StandardInventoryEntry.getName, MegaMekLab 62bf193).
 */
const BA_MANIPULATOR_SHORT_NAMES = {
  None: 'None',
  BAArmoredGlove: 'Armored Glove',
  BABasicManipulator: 'Basic Manipulator',
  BABasicManipulatorMineClearance: 'Mine Clearance Equipment',
  BABattleClaw: 'Battle Claw',
  BABattleClawMagnets: 'Magnetic Battle Claw',
  BABattleClawVibro: 'Vibro-Claw',
  BAHeavyBattleClaw: 'Heavy Battle Claw',
  BAHeavyBattleClawMagnets: 'Heavy Magnetic Battle Claw',
  BAHeavyBattleClawVibro: 'Heavy Vibro-Claw',
  BASalvageArm: 'Salvage Arm',
  BACargoLifter: 'Cargo Lifter',
  BAIndustrialDrill: 'Industrial Drill',
} as const;
type BAManipulatorInternalName = keyof typeof BA_MANIPULATOR_SHORT_NAMES;

/**
 * The internal name each editor type stands for. The editor has no magnetic
 * claws: BABattleClawMagnets and BAHeavyBattleClawMagnets open as Battle and
 * Heavy Battle.
 */
const EDITOR_MANIPULATOR_INTERNAL_NAMES: Readonly<
  Record<ManipulatorType, BAManipulatorInternalName>
> = {
  [ManipulatorType.NONE]: 'None',
  [ManipulatorType.ARMORED_GLOVE]: 'BAArmoredGlove',
  [ManipulatorType.BASIC]: 'BABasicManipulator',
  [ManipulatorType.BASIC_MINE_CLEARANCE]: 'BABasicManipulatorMineClearance',
  [ManipulatorType.BATTLE]: 'BABattleClaw',
  [ManipulatorType.BATTLE_VIBRO]: 'BABattleClawVibro',
  [ManipulatorType.HEAVY_BATTLE]: 'BAHeavyBattleClaw',
  [ManipulatorType.HEAVY_BATTLE_VIBRO]: 'BAHeavyBattleClawVibro',
  [ManipulatorType.CARGO_LIFTER]: 'BACargoLifter',
  [ManipulatorType.INDUSTRIAL_DRILL]: 'BAIndustrialDrill',
  [ManipulatorType.SALVAGE_ARM]: 'BASalvageArm',
};

/**
 * The manipulator name the record sheet prints for one arm: the short name of
 * the arm's saved internal name, else of its editor type (an edited arm, or a
 * save that wrote editor values).
 */
export function battleArmorManipulatorSheetName(
  saved: string | null,
  editor: ManipulatorType,
): string {
  const internal = saved ?? 'None';
  return BA_MANIPULATOR_SHORT_NAMES[
    Object.hasOwn(BA_MANIPULATOR_SHORT_NAMES, internal)
      ? (internal as BAManipulatorInternalName)
      : EDITOR_MANIPULATOR_INTERNAL_NAMES[editor]
  ];
}
