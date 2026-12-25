/**
 * Loader-specific BLK location selection and decorator stripping for
 * failed-equipment resolution.
 *
 * Pinned MegaMek citations (48fcb2f64a1b3f2d575707ce5653dad64927b587):
 * - loaders/MekFileParser.java:232-259 (UnitType dispatch)
 * - loaders/BLKFile.java:268-326 (loadEquipment), 425-452 (loadSlotlessEquipment)
 * - loaders/BLKTankFile.java:94-123,181-238; BLKVTOLFile.java:164-172;
 *   BLKSupportTankFile.java:157-167; BLKSupportVTOLFile.java:155-163;
 *   BLKLargeSupportTankFile.java:160-169
 * - loaders/BLKAeroSpaceFighterFile.java:201-270; BLKFixedWingSupportFile.java:154-234;
 *   BLKConvFighterFile.java:157-232; BLKSmallCraftFile.java:191-261
 * - loaders/BLKDropshipFile.java:207-305; BLKJumpshipFile.java:244-315;
 *   BLKSpaceStationFile.java:241-306; BLKWarshipFile.java:275-352
 * - loaders/BLKBattleArmorFile.java:159-254; battleArmor/BattleArmor.java:79-91,314-319,348-373
 * - loaders/BLKProtoMekFile.java:143-215; units/ProtoMek.java:87-88
 */

import type { IBlkDocument } from '@/types/formats/BlkFormat';

import { readBlkProtoEquipmentEntry } from '@/services/conversion/BlkProtoEquipmentEntry';
import { parseBattleArmorEquipmentLine } from '@/utils/construction/battlearmor/sourceEquipment';

export type BlkLoaderFamily =
  | 'tank'
  | 'vtol'
  | 'support-tank'
  | 'large-support-tank'
  | 'asf'
  | 'fws'
  | 'conv-fighter'
  | 'small-craft'
  | 'dropship'
  | 'jumpship'
  | 'space-station'
  | 'warship'
  | 'ba'
  | 'protomek'
  | 'infantry';

export interface IStrippedBlkEquipmentLine {
  readonly equipName: string;
  readonly hasAmmoCount: boolean;
  readonly skip?: boolean;
}

const BLK_LOADER_BY_UNIT_TYPE: Readonly<Record<string, BlkLoaderFamily>> = {
  tank: 'tank',
  naval: 'tank',
  surface: 'tank',
  hydrofoil: 'tank',
  vtol: 'vtol',
  supportvtol: 'vtol',
  supporttank: 'support-tank',
  largesupporttank: 'large-support-tank',
  aero: 'asf',
  aerospacefighter: 'asf',
  fixedwingsupport: 'fws',
  convfighter: 'conv-fighter',
  smallcraft: 'small-craft',
  dropship: 'dropship',
  jumpship: 'jumpship',
  spacestation: 'space-station',
  warship: 'warship',
  battlearmor: 'ba',
  protomech: 'protomek',
  protomek: 'protomek',
  infantry: 'infantry',
};

export function resolveBlkLoaderFamily(
  unitType: string,
): BlkLoaderFamily | undefined {
  const key = unitType.trim().toLowerCase();
  return Object.prototype.hasOwnProperty.call(BLK_LOADER_BY_UNIT_TYPE, key)
    ? BLK_LOADER_BY_UNIT_TYPE[key]
    : undefined;
}

/** `BLKTankFile.java:94-123`: superheavy threshold by movement mode and tonnage. */
function isSuperHeavyTank(document: IBlkDocument): boolean {
  const motion = (document.motionType ?? '').trim().toLowerCase();
  const weight = document.tonnage;
  if (motion === 'hover') return weight > 50;
  if (motion === 'naval' || motion === 'submarine') return weight > 300;
  if (motion === 'tracked') return weight > 100;
  // MegaMek reads "glider" as WiGE (EntityMovementMode.java, parseFromString).
  if (['wheeled', 'wige', 'glider'].includes(motion)) return weight > 80;
  return false;
}

/** Location block names read by the pinned Java loader for this BLK document. */
export function getBlkLoadedLocations(
  document: IBlkDocument,
  family: BlkLoaderFamily,
  isClan: boolean,
): readonly string[] {
  const armorLen = document.armor.length;
  switch (family) {
    case 'tank': {
      if (isSuperHeavyTank(document)) {
        const locs = [
          'Front',
          'Front Right',
          'Front Left',
          'Rear Left',
          'Rear Right',
          'Rear',
        ];
        if (armorLen === 7) locs.push('Turret');
        else if (armorLen === 8) locs.push('Rear Turret', 'Front Turret');
        else if (armorLen === 0) {
          locs.push('Turret', 'Rear Turret', 'Front Turret');
        }
        locs.push('Body');
        return locs;
      }
      const locs = ['Front', 'Right', 'Left', 'Rear'];
      if (armorLen === 5) locs.push('Turret');
      else if (armorLen === 6) locs.push('Rear Turret', 'Front Turret');
      else if (armorLen === 0) {
        locs.push('Turret', 'Rear Turret', 'Front Turret');
      }
      locs.push('Body');
      return locs;
    }
    case 'vtol': {
      const locs = ['Front', 'Right', 'Left', 'Rear', 'Body', 'Rotor'];
      if (armorLen === 6) locs.push('Turret');
      return locs;
    }
    case 'support-tank': {
      const locs = ['Front', 'Right', 'Left', 'Rear'];
      if (armorLen !== 4) locs.push('Turret', 'Rear Turret', 'Front Turret');
      locs.push('Body');
      return locs;
    }
    case 'large-support-tank': {
      const locs = [
        'Front',
        'Front Right',
        'Front Left',
        'Rear Right',
        'Rear Left',
        'Rear',
      ];
      if (armorLen !== 6) locs.push('Turret');
      locs.push('Body');
      return locs;
    }
    case 'asf':
    case 'conv-fighter':
      return ['Nose', 'Left Wing', 'Right Wing', 'Aft', 'Wings', 'Fuselage'];
    case 'fws':
      return ['Nose', 'Right Wing', 'Left Wing', 'Aft', 'Body'];
    case 'small-craft':
    case 'dropship':
      return ['Nose', 'Left Side', 'Right Side', 'Aft', 'Hull'];
    case 'jumpship':
    case 'space-station':
      return [
        'Nose',
        'Left Front Side',
        'Right Front Side',
        'Aft',
        'Aft Left Side',
        'Aft Right Side',
        'Hull',
        'Front Right Side',
        'Front Left Side',
      ];
    case 'warship':
      return [
        'Nose',
        'Left Front Side',
        'Right Front Side',
        'Aft',
        'Aft Left Side',
        'Aft Right Side',
        'Hull',
        'Left Broadsides',
        'Right Broadsides',
        'Front Right Side',
        'Front Left Side',
        'Right Broadside',
        'Left Broadside',
      ];
    case 'ba': {
      const squadSize =
        document.trooperCount && document.trooperCount > 0
          ? Math.min(document.trooperCount, 6)
          : isClan
            ? 5
            : 4;
      const locs: string[] = [isClan ? 'Point' : 'Squad'];
      for (let i = 1; i <= squadSize; i++) locs.push(`Trooper ${i}`);
      return locs;
    }
    case 'protomek': {
      const locs = ['Body', 'Head', 'Torso', 'Right Arm', 'Left Arm', 'Legs'];
      if (armorLen === 0 || armorLen >= 6) locs.push('Main Gun');
      return locs;
    }
    case 'infantry':
      return [];
  }
}

function stripSizeSuffix(equipName: string): string {
  const sizeIndex = equipName.toUpperCase().indexOf(':SIZE:');
  return sizeIndex > 0 ? equipName.slice(0, sizeIndex) : equipName;
}

function stripAeroVglFacings(equipName: string): string {
  let result = equipName;
  for (const suffix of ['(FL)', '(FR)', '(RL)', '(RR)'] as const) {
    if (result.toUpperCase().endsWith(suffix)) {
      result = result.slice(0, result.length - 4).trim();
    }
  }
  return result;
}

function stripCapitalAmmoCount(
  equipName: string,
  allowPod: boolean,
): IStrippedBlkEquipmentLine {
  if (
    equipName.includes(':') &&
    (equipName.includes('Ammo') || (allowPod && equipName.includes('Pod')))
  ) {
    const colon = equipName.indexOf(':');
    const countStr = equipName.slice(colon + 1);
    if (/^[+-]?\d+$/.test(countStr)) {
      return { equipName: equipName.slice(0, colon), hasAmmoCount: true };
    }
  }
  return { equipName, hasAmmoCount: false };
}

/**
 * Strip located BLK equipment line decorators strictly according to the named
 * Java BLK loader (`BLKFile.java:268-326` and each `BLK*File.loadEquipment`).
 */
export function stripBlkEquipmentLine(
  rawLine: string,
  family: BlkLoaderFamily,
): IStrippedBlkEquipmentLine {
  if (family === 'ba') {
    const parsed = parseBattleArmorEquipmentLine(rawLine, 0);
    return {
      equipName: parsed.equipName,
      hasAmmoCount: parsed.shots !== undefined,
    };
  }
  if (family === 'protomek') {
    const parsed = readBlkProtoEquipmentEntry(rawLine);
    if (parsed.lookupName === undefined) {
      return { equipName: '', hasAmmoCount: false, skip: true };
    }
    return {
      equipName: parsed.lookupName,
      hasAmmoCount: parsed.shots !== undefined,
    };
  }

  let equipName = rawLine.trim();
  let hasAmmoCount = false;

  switch (family) {
    case 'tank':
    case 'vtol':
    case 'support-tank':
    case 'large-support-tank': {
      equipName = stripSizeSuffix(equipName);
      const shotsIndex = equipName.toUpperCase().indexOf(':SHOTS');
      if (shotsIndex > 0) {
        const shotsEndOffset = equipName.slice(shotsIndex).indexOf('#');
        if (shotsEndOffset > 0) {
          hasAmmoCount = true;
          equipName = equipName.slice(0, shotsIndex);
        }
      }
      if (equipName.toUpperCase().endsWith(':OMNI')) {
        equipName = equipName.slice(0, equipName.length - 5).trim();
      }
      if (equipName.toUpperCase().endsWith('(PT)')) {
        equipName = equipName.slice(0, equipName.length - 4).trim();
      }
      if (equipName.toUpperCase().endsWith('(ST)')) {
        equipName = equipName.slice(0, equipName.length - 4).trim();
      }
      for (const facing of [
        '(F)',
        '(FL)',
        '(FR)',
        '(RL)',
        '(RR)',
        '(R)',
      ] as const) {
        if (equipName.toUpperCase().endsWith(facing)) {
          equipName = equipName
            .slice(0, Math.max(0, equipName.length - 4))
            .trim();
        }
      }
      return { equipName, hasAmmoCount };
    }
    case 'asf':
    case 'fws': {
      equipName = stripSizeSuffix(equipName.replaceAll(':OMNI', ''));
      if (equipName.startsWith('(R) ')) equipName = equipName.slice(4);
      return { equipName: stripAeroVglFacings(equipName), hasAmmoCount };
    }
    case 'conv-fighter':
    case 'small-craft': {
      equipName = stripSizeSuffix(equipName);
      if (equipName.startsWith('(R) ')) equipName = equipName.slice(4);
      return { equipName: stripAeroVglFacings(equipName), hasAmmoCount };
    }
    case 'dropship': {
      equipName = stripSizeSuffix(equipName);
      if (equipName.startsWith('(R) ')) equipName = equipName.slice(4);
      if (equipName.startsWith('(B) ')) equipName = equipName.slice(4);
      return stripCapitalAmmoCount(equipName, true);
    }
    case 'jumpship':
    case 'space-station':
    case 'warship': {
      equipName = stripSizeSuffix(equipName);
      if (equipName.startsWith('(B) ')) equipName = equipName.slice(4);
      return stripCapitalAmmoCount(equipName, false);
    }
    case 'infantry':
      return { equipName: '', hasAmmoCount: false, skip: true };
  }
}

/**
 * Strip `<slotless_equipment>` decorators strictly per `BLKFile.loadSlotlessEquipment`
 * (`BLKFile.java:425-452`).
 */
export function stripBlkSlotlessEquipmentLine(
  rawLine: string,
): IStrippedBlkEquipmentLine {
  let equipName = rawLine.trim();
  if (!equipName) return { equipName: '', hasAmmoCount: false, skip: true };
  let hasAmmoCount = false;
  const shotsIndex = equipName.indexOf(':Shots');
  if (shotsIndex > 0) {
    const shotsEnd = equipName.indexOf('#', shotsIndex);
    if (shotsEnd > shotsIndex) {
      hasAmmoCount = true;
      equipName = equipName.slice(0, shotsIndex);
    }
  }
  equipName = equipName
    .replaceAll(':Body', '')
    .replaceAll(':LA', '')
    .replaceAll(':RA', '')
    .replaceAll(':TU', '')
    .replaceAll(':OMNI', '');
  return { equipName, hasAmmoCount };
}
