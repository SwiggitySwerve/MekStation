import type { ArmorTypeEnum } from '@/types/construction/ArmorType';
import type { VehicleEngineType } from '@/types/construction/EngineType';
import type { ProtoMechState } from '@/unit-editor/protoMechState';

import { AerospaceLocation } from '@/types/construction/UnitLocation';
import { RulesLevel } from '@/types/enums/RulesLevel';
import { TechBase } from '@/types/enums/TechBase';
import { standardArmorTechLevel } from '@/types/formats/ArmorTechSide';
import armorOrder from '@/types/formats/blk-aerospace-armor.json';
import {
  BLK_PROTOMECH_ARMOR_LOCATIONS,
  BLK_PROTOMECH_CHASSIS,
} from '@/types/formats/BlkFormat';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { BattleArmorChassisType } from '@/types/unit/PersonnelInterfaces';
import { ProtoChassis } from '@/types/unit/ProtoMechInterfaces';
import {
  BATTLE_ARMOR_DEFAULT_WEIGHT_CLASS_CODE,
  battleArmorWeightClassToCode,
  type BattleArmorWeightClassLabel,
} from '@/utils/construction/battlearmor/weightClass';
import { entryAt } from '@/utils/indexed';

import { encodeBlkArmorType } from './BlkArmorCodes';
import { encodeBlkEngine } from './blkEngineIdentity';

export function formatMotionType(motionType: GroundMotionType): string {
  const map: Record<GroundMotionType, string> = {
    [GroundMotionType.TRACKED]: 'Tracked',
    [GroundMotionType.WHEELED]: 'Wheeled',
    [GroundMotionType.HOVER]: 'Hover',
    [GroundMotionType.VTOL]: 'VTOL',
    [GroundMotionType.WIGE]: 'WiGE',
    [GroundMotionType.NAVAL]: 'Naval',
    [GroundMotionType.HYDROFOIL]: 'Hydrofoil',
    [GroundMotionType.SUBMARINE]: 'Submarine',
    [GroundMotionType.RAIL]: 'Rail',
    [GroundMotionType.MAGLEV]: 'Maglev',
  };
  return map[motionType] || 'Tracked';
}

export function formatBAChassisType(
  chassisType: BattleArmorChassisType,
): string {
  return chassisType || BattleArmorChassisType.BIPED;
}

export function formatBAWeightClass(
  weightClass: BattleArmorWeightClassLabel,
): string {
  return String(
    battleArmorWeightClassToCode(weightClass) ??
      BATTLE_ARMOR_DEFAULT_WEIGHT_CLASS_CODE,
  );
}

/** Clan technology has no introductory level (BLKFile.java:691-703, :1396-1408). */
export function formatTechType(
  techBase: TechBase,
  rulesLevel: RulesLevel,
): string {
  const base = techBase === TechBase.CLAN ? 'Clan' : 'IS';
  const levelMap: Record<RulesLevel, string> = {
    [RulesLevel.INTRODUCTORY]: 'Level 1',
    [RulesLevel.STANDARD]: 'Level 2',
    [RulesLevel.ADVANCED]: 'Level 3',
    [RulesLevel.EXPERIMENTAL]: 'Level 4',
  };
  if (techBase === TechBase.CLAN && rulesLevel === RulesLevel.INTRODUCTORY)
    return 'Clan Level 2';
  return `${base} ${levelMap[rulesLevel] || 'Level 2'}`;
}

export function formatEngineTypeCode(engineType: VehicleEngineType): string {
  return encodeBlkEngine(engineType);
}

export function formatArmorTypeCode(armorType: ArmorTypeEnum): string {
  return String(encodeBlkArmorType(armorType));
}

export function formatArmorTechCode(techBase: TechBase): string {
  return String(standardArmorTechLevel(techBase));
}

export function formatAerospaceArmor(
  allocation: Record<string, number>,
): string {
  const locations: Readonly<Record<string, AerospaceLocation>> = {
    NOSE: AerospaceLocation.NOSE,
    LEFT_WING: AerospaceLocation.LEFT_WING,
    RIGHT_WING: AerospaceLocation.RIGHT_WING,
    AFT: AerospaceLocation.AFT,
  };
  return armorOrder.fighter
    .map((arc) => allocation[entryAt(locations, arc)] || 0)
    .join('\n');
}

export function formatProtoMechArmor(
  unit: Pick<ProtoMechState, 'armorByLocation' | 'hasMainGun'>,
): string {
  const armor = unit.armorByLocation;
  const locations = unit.hasMainGun
    ? BLK_PROTOMECH_ARMOR_LOCATIONS
    : BLK_PROTOMECH_ARMOR_LOCATIONS.slice(0, -1);
  const values = locations.map((location) => armor[location] || 0);
  return values.join('\n');
}

export function formatProtoMechMotion(chassis: ProtoChassis): string {
  const effective =
    chassis === ProtoChassis.ULTRAHEAVY ? ProtoChassis.BIPED : chassis;
  const entry = Object.entries(BLK_PROTOMECH_CHASSIS).find(
    ([, value]) => value === effective,
  );
  if (!entry) throw new Error(`Unsupported ProtoMek chassis: ${chassis}`);
  return entry[0];
}
