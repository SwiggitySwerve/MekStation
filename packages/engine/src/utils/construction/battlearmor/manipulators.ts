/**
 * Battle Armor Manipulator Utilities
 *
 * Validates manipulator selection and weapon/manipulator compatibility.
 *
 * @spec openspec/changes/add-battlearmor-construction/specs/battle-armor-unit-system/spec.md
 * Requirement: Weapon / Manipulator Compatibility
 */

import { BattleArmorLocation } from '@/types/construction/UnitLocation';
import {
  BAChassisType,
  BAManipulator,
  BA_MANIPULATOR_DATA,
  BA_VALIDATION_RULES,
  IBAWeaponMount,
} from '@/types/unit/BattleArmorInterfaces';
import {
  type IBattleArmor,
  ManipulatorType,
} from '@/types/unit/PersonnelInterfaces';

interface ISelectedGrips {
  readonly basic: number;
  readonly mineClearance: number;
  readonly claws: number;
  readonly gloves: number;
}

// MegaMek 48fcb2f64, MiscType.java:11511,11536,11562,11589,11692,
// 11720,11748-11751,11779,11807. Keep the mine-clearance adaptation
// distinct because the existing BV path also consults native mount names.
export function selectedGrips(
  unit: Pick<IBattleArmor, 'leftManipulator' | 'rightManipulator'>,
): ISelectedGrips {
  const arms = [unit.leftManipulator, unit.rightManipulator];
  return {
    basic: arms.filter((arm) => arm === ManipulatorType.BASIC).length,
    mineClearance: arms.filter(
      (arm) => arm === ManipulatorType.BASIC_MINE_CLEARANCE,
    ).length,
    claws: arms.filter((arm) =>
      [
        ManipulatorType.BATTLE,
        ManipulatorType.BATTLE_VIBRO,
        ManipulatorType.HEAVY_BATTLE,
        ManipulatorType.HEAVY_BATTLE_VIBRO,
      ].includes(arm),
    ).length,
    gloves: arms.filter((arm) => arm === ManipulatorType.ARMORED_GLOVE).length,
  };
}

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
 * Every F_BA_MANIPULATOR MiscType (MiscType.java:11500-11821, pin 48fcb2f64):
 * internal name (BattleArmor.java:112-119), short name, then the other names
 * EquipmentType.get resolves (EquipmentType.java:873-895): the display name
 * (BattleArmor.java:127-139) and lookup aliases. The short name is not one of
 * them.
 */
const BA_MANIPULATORS: readonly (readonly [
  internal: string,
  shortName: string,
  ...lookupNames: string[],
])[] = [
  ['BAArmoredGlove', 'Armored Glove', 'BA Manipulators [Armored Gloves]'],
  [
    'BABasicManipulator',
    'Basic Manipulator',
    'BA Manipulators [Manipulator (Basic)]',
  ],
  [
    'BABasicManipulatorMineClearance',
    'Mine Clearance Equipment',
    'BA Manipulator Adaptation [Mine Clearance Equipment]',
  ],
  ['BABattleClaw', 'Battle Claw', 'BA Manipulators [Battle Claw]'],
  [
    'BABattleClawMagnets',
    'Magnetic Battle Claw',
    'BA Manipulator Adaptation [Magnetic Battle Claw]',
  ],
  ['BABattleClawVibro', 'Vibro-Claw', 'BA Manipulator Adaptation [Vibro-Claw]'],
  [
    'BAHeavyBattleClaw',
    'Heavy Battle Claw',
    'BA Manipulators [Heavy Battle Claw]',
  ],
  [
    'BAHeavyBattleClawMagnets',
    'Heavy Magnetic Battle Claw',
    'Heavy Battle Claw (w/ Magnets)',
    'BA Manipulator Adaptation [Heavy Magnetic Battle Claw]',
  ],
  [
    'BAHeavyBattleClawVibro',
    'Heavy Vibro-Claw',
    'Heavy Battle Claw (w/ Vibro-Claws)',
    'BA Manipulator Adaptation [Heavy Vibro-Claw]',
  ],
  ['BASalvageArm', 'Salvage Arm', 'BA Manipulators [Salvage Arm]'],
  ['BACargoLifter', 'Cargo Lifter', 'BA Manipulators [Cargo Lifter]'],
  [
    'BAIndustrialDrill',
    'Industrial Drill',
    'BA Manipulators [Industrial Drill]',
  ],
];

/** Internal name by each name EquipmentType.get resolves, lower-cased. */
const BA_MANIPULATOR_INTERNAL_NAMES: ReadonlyMap<string, string> = new Map(
  BA_MANIPULATORS.flatMap(([internal, , ...names]) =>
    [internal, ...names].map((name) => [name.toLowerCase(), internal] as const),
  ),
);

const BA_MANIPULATOR_SHORT_NAMES: ReadonlyMap<string, string> = new Map(
  BA_MANIPULATORS.map(([internal, shortName]) => [internal, shortName]),
);

/** The internal names alone, without the aliases that the lookup above also takes. */
export const BA_MANIPULATOR_ITEM_NAMES: ReadonlySet<string> = new Set(
  BA_MANIPULATOR_INTERNAL_NAMES.values(),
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
    readonly location?: BattleArmorLocation;
  }[],
): {
  readonly leftArm: string | null;
  readonly rightArm: string | null;
} {
  const arms = {
    leftArm: null as string | null,
    rightArm: null as string | null,
  };
  for (const { equipmentId: line, unitLocation, location } of mounts) {
    if (unitLocation === 'NONE') continue;
    const hasInlineLocation =
      line.includes(':Body') ||
      line.includes(':LA') ||
      line.includes(':RA') ||
      line.includes(':TU');
    const [arm, tag] = hasInlineLocation
      ? line.includes(':LA')
        ? (['leftArm', ':LA'] as const)
        : line.includes(':RA')
          ? (['rightArm', ':RA'] as const)
          : []
      : location === BattleArmorLocation.LEFT_ARM
        ? (['leftArm', ''] as const)
        : location === BattleArmorLocation.RIGHT_ARM
          ? (['rightArm', ''] as const)
          : [];
    if (!arm || arms[arm] !== null) continue;
    const stripped = tag ? line.replaceAll(tag, '') : line;
    const name = stripped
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
 * Fixed-weight `ManipulatorType` -> pinned MegaMek internal name
 * (`MiscType.java:11500-11821`, pin `48fcb2f64a1b3f2d575707ce5653dad64927b587`).
 * `NONE` mounts nothing; `CARGO_LIFTER` is variable-weight (`:SIZE:`) and has no
 * fixed mass without an explicit lift-capacity tag, so both map to `undefined`.
 */
const FIXED_MANIPULATOR_INTERNAL_NAMES: Readonly<
  Partial<Record<ManipulatorType, string>>
> = {
  [ManipulatorType.ARMORED_GLOVE]: 'BAArmoredGlove',
  [ManipulatorType.BASIC]: 'BABasicManipulator',
  [ManipulatorType.BASIC_MINE_CLEARANCE]: 'BABasicManipulatorMineClearance',
  [ManipulatorType.BATTLE]: 'BABattleClaw',
  [ManipulatorType.BATTLE_VIBRO]: 'BABattleClawVibro',
  [ManipulatorType.HEAVY_BATTLE]: 'BAHeavyBattleClaw',
  [ManipulatorType.HEAVY_BATTLE_VIBRO]: 'BAHeavyBattleClawVibro',
  [ManipulatorType.INDUSTRIAL_DRILL]: 'BAIndustrialDrill',
  [ManipulatorType.SALVAGE_ARM]: 'BASalvageArm',
};

/**
 * Resolve a fixed-weight `ManipulatorType` to its pinned MegaMek internal name,
 * or `undefined` for `NONE` or variable-weight `CARGO_LIFTER`.
 */
export function manipulatorTypeToInternalName(
  type: ManipulatorType,
): string | undefined {
  return FIXED_MANIPULATOR_INTERNAL_NAMES[type];
}

/**
 * Resolve a `ManipulatorType` to its pinned MegaMek contract string
 * (`BattleArmor.java:112-120`, pin `48fcb2f64a1b3f2d575707ce5653dad64927b587`),
 * emitting `null` for `NONE` (never legacy `"None"`) and refusing unknown types.
 */
export function manipulatorTypeToContractName(
  type: ManipulatorType,
): string | null {
  if (type === ManipulatorType.NONE) return null;
  if (type === ManipulatorType.CARGO_LIFTER) return 'BACargoLifter';
  const internal = FIXED_MANIPULATOR_INTERNAL_NAMES[type];
  if (!internal) {
    throw new TypeError(`Unknown battle armor manipulator: ${String(type)}`);
  }
  return internal;
}

/**
 * Single owner projecting BA editor manipulator selections and arm mounts onto
 * canonical MegaMek internal names (`BattleArmor.java:112-120,1820-1828`),
 * preserving magnetic/cargo arm-mount identities when they match the selected
 * `ManipulatorType` and emitting `null` for `NONE`.
 */
export function projectBattleArmorContractManipulators(input: {
  readonly leftManipulator: ManipulatorType;
  readonly rightManipulator: ManipulatorType;
  readonly equipment: readonly {
    readonly equipmentId: string;
    readonly unitLocation?: string;
    readonly location?: BattleArmorLocation;
  }[];
}): {
  readonly leftArm: string | null;
  readonly rightArm: string | null;
} {
  const mounted = battleArmorArmManipulators(input.equipment);
  const projectArm = (
    selected: ManipulatorType,
    armMount: string | null,
  ): string | null => {
    if (selected === ManipulatorType.NONE) return null;
    if (
      armMount !== null &&
      parseBattleArmorManipulator(armMount) === selected
    ) {
      return armMount;
    }
    return manipulatorTypeToContractName(selected);
  };
  return {
    leftArm: projectArm(input.leftManipulator, mounted.leftArm),
    rightArm: projectArm(input.rightManipulator, mounted.rightArm),
  };
}

/**
 * The name the record sheet prints for each arm: the short name of the
 * manipulator the arm saves, or "None". The editor's own labels cannot be used,
 * as it has no magnetic claws and shows them as plain ones. MegaMekLab prints
 * the short name because every full name is over 20 characters
 * (StandardInventoryEntry.getName, MegaMekLab 62bf193).
 */
export function battleArmorManipulatorSheetNames(
  input: Parameters<typeof projectBattleArmorContractManipulators>[0],
): { readonly left: string; readonly right: string } {
  const { leftArm, rightArm } = projectBattleArmorContractManipulators(input);
  const shortName = (internal: string | null): string =>
    internal === null
      ? 'None'
      : (BA_MANIPULATOR_SHORT_NAMES.get(internal) ?? internal);
  return { left: shortName(leftArm), right: shortName(rightArm) };
}
