/** Fresh squad actions and capabilities from installed Battle Armor equipment.
 * @spec openspec/specs/record-sheet-export/spec.md
 */
import { SquadMotionType } from '@/types/unit/BaseUnitInterfaces';
import {
  BattleArmorChassisType,
  BattleArmorWeightClass,
  type IBattleArmor,
  type IBattleArmorCapabilities,
  ManipulatorType,
} from '@/types/unit/PersonnelInterfaces';

import { getEquipmentEntry } from '../equipmentBVResolver';
import { isMagneticClamp, nativeParts } from './battleArmorMounts';
import {
  battleArmorArmManipulators,
  manipulatorTypeToInternalName,
  selectedGrips,
} from './manipulators';

// MegaMek 48fcb2f64, Infantry.java:138-141, InfantryAttack.java:52,61.
// The weapon used while swarming is separate from the start and stop actions.
export const BA_INFANTRY_ATTACKS = {
  leg: 'legattack',
  swarm: 'swarmmek',
  weapon: 'swarmweaponmek',
  stop: 'stopswarm',
} as const;

// MiscType.java:11511,12153-12160. Armored gloves also carry the AP flag.
export function hasBAPersonnelMount(
  catalogId: string,
  armoredGlove: boolean,
): boolean {
  return catalogId === 'baapmount' || armoredGlove;
}

/** Whether a mounted item, named as a BLK line names it, carries `F_AP_MOUNT`. */
export function isBAPersonnelMountItem(equipName: string): boolean {
  const name = equipName.trim();
  const armoredGlove =
    battleArmorArmManipulators([{ equipmentId: `${name}:LA` }]).leftArm ===
    manipulatorTypeToInternalName(ManipulatorType.ARMORED_GLOVE);
  return hasBAPersonnelMount(
    getEquipmentEntry(name)?.id ?? name.toLowerCase(),
    armoredGlove,
  );
}

/**
 * Fresh squad capabilities, before temporary combat effects. The loader
 * adds attack actions independently of the BV calculation's burden check.
 * @spec openspec/specs/record-sheet-export/spec.md
 * MegaMek 48fcb2f64, BattleArmor.java:1360-1387, MekFileParser.java:710-807,
 * MiscType.java:11935-11946. MegaMekLab 62bf1936, BattleArmorUtil.java:127-144,
 * PrintBattleArmor.java:112-115.
 */
export function battleArmorCapabilities(
  unit: Pick<
    IBattleArmor,
    | 'chassisType'
    | 'motionType'
    | 'leftManipulator'
    | 'rightManipulator'
    | 'equipment'
  > & {
    readonly weightClass: BattleArmorWeightClass;
    readonly hasAPMount: boolean;
  },
): IBattleArmorCapabilities {
  const { weightClass } = unit;
  const biped = unit.chassisType !== BattleArmorChassisType.QUAD;
  const light =
    weightClass === BattleArmorWeightClass.PA_L ||
    weightClass === BattleArmorWeightClass.LIGHT;
  const grip = selectedGrips(unit);
  const basic = grip.basic + grip.mineClearance;
  const gloves = light && grip.gloves >= 2;
  const names = unit.equipment.map((m) =>
    nativeParts(m)[0].trim().toLowerCase(),
  );
  const attacks =
    biped &&
    (light || weightClass === BattleArmorWeightClass.MEDIUM) &&
    (gloves || basic >= 2 || grip.claws > 0);
  const mechanized =
    biped &&
    (names.some(isMagneticClamp) ||
      (weightClass !== BattleArmorWeightClass.ASSAULT &&
        (gloves || basic > 0 || grip.claws > 0)));
  return {
    mechanized,
    swarm:
      names.includes(BA_INFANTRY_ATTACKS.swarm) ||
      names.includes(BA_INFANTRY_ATTACKS.stop) ||
      (attacks && unit.motionType !== SquadMotionType.UMU),
    leg: names.includes(BA_INFANTRY_ATTACKS.leg) || attacks,
    ap:
      unit.hasAPMount ||
      grip.gloves > 0 ||
      names.some((name) =>
        hasBAPersonnelMount(getEquipmentEntry(name)?.id ?? name, false),
      ),
  };
}
