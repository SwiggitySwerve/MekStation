/**
 * Pinned MegaMek failed-equipment verification policy and profile derivation.
 *
 * Single owner for verifier profiles, exact case-sensitive ignore lists,
 * `showFailedEquip` formatting, and BLK loader slotless-equipment capability.
 *
 * Pinned MegaMek citations (48fcb2f64a1b3f2d575707ce5653dad64927b587):
 * - testresources/data/mekfiles/UnitVerifierOptions.xml:43-45,61-63,93-94,110-112,144-145
 * - verifier/TestXMLOption.java:66-68,79-80,168-175,193-195
 * - verifier/EntityVerifier.java:79-95
 * - verifier/TestEntity.java:137-163,276-283,1624-1638
 * - verifier/TestMek.java:763, TestProtoMek.java:265, TestTank.java:420,
 *   TestSupportVehicle.java:1213, TestAero.java:825, TestSmallCraft.java:575,
 *   TestAdvancedAerospace.java:676, TestBattleArmor.java:1084
 * - verifier/TestInfantry.java:176-307 (never calls showFailedEquip / hasFailedEquipment)
 * - loaders/MekFileParser.java:232-259 (BLK UnitType -> loader dispatch)
 * - loaders/BLKTankFile.java:277, BLKVTOLFile.java:198, BLKSupportTankFile.java:201,
 *   BLKSupportVTOLFile.java:197, BLKLargeSupportTankFile.java:207,
 *   BLKAeroSpaceFighterFile.java:214, BLKConvFighterFile.java:176,
 *   BLKFixedWingSupportFile.java:175, BLKBattleArmorFile.java:169 (call loadSlotlessEquipment)
 * - loaders/BLKSmallCraftFile.java:190-207, BLKDropshipFile.java:205-227,
 *   BLKJumpshipFile.java:244-267, BLKSpaceStationFile.java:241-258,
 *   BLKWarshipFile.java:275-301, BLKProtoMekFile.java:140-165 (do NOT call loadSlotlessEquipment)
 */

import type { IBlkDocument } from '@/types/formats/BlkFormat';

/** Verifier profiles that actively enforce `showFailedEquip && hasFailedEquipment`. */
export type FailedEquipmentProfile =
  | 'mek'
  | 'tank'
  | 'protomek'
  | 'aero'
  | 'ba';

/**
 * Exact case-sensitive ignore lists per profile from pinned
 * `UnitVerifierOptions.xml:43-45,93-94,144-145` and `EntityVerifier.java:79-95`.
 *
 * Note: `<protomek>` and `<tank>` contain whitespace-only `<ignoreFailedEquipment>`
 * tags which `CSVAdapter` (`TestXMLOption.java:303-322`) trims to `[""]`; loaders
 * guard `!equipName.isBlank()`, so effectively no non-empty equipment name is ignored.
 */
export const FAILED_EQUIPMENT_IGNORE_BY_PROFILE: Readonly<
  Record<FailedEquipmentProfile, readonly string[]>
> = {
  mek: ['Claw (THB)', 'CC Sensors', 'Command Console', 'Dual Cockpit'],
  tank: [],
  protomek: [],
  aero: [],
  ba: [],
};

export interface IFailedEquipmentPolicyOptions {
  readonly profile: FailedEquipmentProfile;
  readonly ignoreList?: readonly string[];
  /** Default `true` (`TestXMLOption.java:79-80`). */
  readonly showFailedEquip?: boolean;
}

export interface IFailedEquipmentEvaluation {
  /** Verifier profile derived from the document; `undefined` when verifier ignores failed equipment (Infantry). */
  readonly profile: FailedEquipmentProfile | undefined;
  /** `true` when MegaMek's verifier class checks `showFailedEquip && hasFailedEquipment`. */
  readonly verifierChecksFailedEquipment: boolean;
  /** Post-strip equipment names that failed loader identity resolution (or WarShip orphan bay ammo). */
  readonly loaderFailedEquipment: readonly string[];
  /** Subset of `loaderFailedEquipment` suppressed by the profile's exact ignore list. */
  readonly ignoredFailedEquipment: readonly string[];
  /** Non-ignored failed equipment names that fail validation when `showFailedEquip !== false`. */
  readonly failedEquipment: readonly string[];
  /** MegaMek-compatible validation error strings (`TestEntity.java:1624-1638`). */
  readonly errors: readonly string[];
}

/**
 * Exact case-sensitive match against a profile's ignore list
 * (`TestXMLOption.java:168-175`: `s.equals(name)`).
 */
export function isIgnoredFailedEquipment(
  name: string,
  profile: FailedEquipmentProfile,
  ignoreList: readonly string[] = FAILED_EQUIPMENT_IGNORE_BY_PROFILE[profile],
): boolean {
  return ignoreList.includes(name);
}

/**
 * Filter loader-failed equipment names through `showFailedEquip` and the
 * profile's exact case-sensitive ignore list (`TestEntity.java:276-283,1624-1638`).
 */
export function filterUnignoredFailedEquipment(
  failedNames: readonly string[],
  options: IFailedEquipmentPolicyOptions,
): readonly string[] {
  if (options.showFailedEquip === false) {
    return [];
  }
  const ignoreList =
    options.ignoreList ?? FAILED_EQUIPMENT_IGNORE_BY_PROFILE[options.profile];
  return failedNames.filter(
    (name) => !isIgnoredFailedEquipment(name, options.profile, ignoreList),
  );
}

/**
 * Format validation error messages for unignored failed equipment
 * (`TestEntity.java:1624-1638`). Returns an empty array when `showFailedEquip`
 * is false or no unignored failed equipment remains.
 */
export function failedEquipmentErrors(
  failedNames: readonly string[],
  options: IFailedEquipmentPolicyOptions,
): string[] {
  return filterUnignoredFailedEquipment(failedNames, options).map(
    (name) => `Equipment that Failed to Load: ${name}`,
  );
}

/** Build a full evaluation summary from raw loader-failed names and profile policy. */
export function buildFailedEquipmentEvaluation(
  profile: FailedEquipmentProfile | undefined,
  loaderFailedEquipment: readonly string[],
  options?: {
    readonly ignoreList?: readonly string[];
    readonly showFailedEquip?: boolean;
  },
): IFailedEquipmentEvaluation {
  if (profile === undefined) {
    return {
      profile: undefined,
      verifierChecksFailedEquipment: false,
      loaderFailedEquipment: [],
      ignoredFailedEquipment: [],
      failedEquipment: [],
      errors: [],
    };
  }
  const ignoreList =
    options?.ignoreList ?? FAILED_EQUIPMENT_IGNORE_BY_PROFILE[profile];
  const ignoredFailedEquipment: string[] = [];
  const unignored: string[] = [];
  for (const name of loaderFailedEquipment) {
    if (isIgnoredFailedEquipment(name, profile, ignoreList)) {
      ignoredFailedEquipment.push(name);
    } else {
      unignored.push(name);
    }
  }
  const failedEquipment = options?.showFailedEquip === false ? [] : unignored;
  const errors = failedEquipment.map(
    (name) => `Equipment that Failed to Load: ${name}`,
  );
  return {
    profile,
    verifierChecksFailedEquipment: true,
    loaderFailedEquipment,
    ignoredFailedEquipment,
    failedEquipment,
    errors,
  };
}

/** Lowercased BLK `UnitType` -> verifier profile (`TestEntity.java:137-163`). */
const BLK_PROFILE_BY_UNIT_TYPE: Readonly<
  Record<string, FailedEquipmentProfile>
> = {
  tank: 'tank',
  naval: 'tank',
  surface: 'tank',
  hydrofoil: 'tank',
  vtol: 'tank',
  supporttank: 'tank',
  largesupporttank: 'tank',
  supportvtol: 'tank',
  // TestEntity.java:147 checks unit.isSupportVehicle() before ETYPE_AERO
  // (FixedWingSupport.java:131-133 returns true).
  fixedwingsupport: 'tank',
  aero: 'aero',
  aerospacefighter: 'aero',
  convfighter: 'aero',
  smallcraft: 'aero',
  dropship: 'aero',
  jumpship: 'aero',
  warship: 'aero',
  spacestation: 'aero',
  battlearmor: 'ba',
  protomech: 'protomek',
  protomek: 'protomek',
  mek: 'mek',
  mech: 'mek',
  battlemech: 'mek',
  industrialmech: 'mek',
};

/** BLK `UnitType` values whose pinned Java loader calls `BLKFile.loadSlotlessEquipment`. */
const BLK_SLOTLESS_UNIT_TYPES = new Set<string>([
  'tank',
  'naval',
  'surface',
  'hydrofoil',
  'vtol',
  'supporttank',
  'largesupporttank',
  'supportvtol',
  'aero',
  'aerospacefighter',
  'convfighter',
  'fixedwingsupport',
  'battlearmor',
]);

function readBlkUnitTypeKey(
  documentOrUnitType: Pick<IBlkDocument, 'unitType'> | string,
): string {
  const raw =
    typeof documentOrUnitType === 'string'
      ? documentOrUnitType
      : documentOrUnitType.unitType;
  return raw.trim().toLowerCase();
}

/**
 * Derive the MegaMek verifier profile directly from a parsed `IBlkDocument` or
 * raw BLK `UnitType` string (`TestEntity.java:137-163`).
 *
 * Returns `undefined` for `Infantry` (`TestInfantry.java:176-307` does not check
 * `showFailedEquip`) and unknown non-verifying unit types.
 */
export function deriveBlkFailedEquipmentProfile(
  documentOrUnitType: Pick<IBlkDocument, 'unitType'> | string,
): FailedEquipmentProfile | undefined {
  const key = readBlkUnitTypeKey(documentOrUnitType);
  return Object.prototype.hasOwnProperty.call(BLK_PROFILE_BY_UNIT_TYPE, key)
    ? BLK_PROFILE_BY_UNIT_TYPE[key]
    : undefined;
}

/**
 * Whether the pinned Java BLK loader for this `IBlkDocument` or `UnitType` calls
 * `BLKFile.loadSlotlessEquipment` (`BLKFile.java:404-482`).
 */
export function blkLoaderSupportsSlotlessEquipment(
  documentOrUnitType: Pick<IBlkDocument, 'unitType'> | string,
): boolean {
  return BLK_SLOTLESS_UNIT_TYPES.has(readBlkUnitTypeKey(documentOrUnitType));
}
