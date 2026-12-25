/**
 * A design's settings in the words of the file it is written to, for the
 * read-back checks of a download (unitDesignExportReadBack.ts).
 */

import type { BattleArmorState } from '@/unit-editor/battleArmorState';
import type { InfantryState } from '@/unit-editor/infantryState';

import { exportedItemName } from '@/services/conversion/exportedItemName';
import { TechBaseMode } from '@/types/construction/TechBaseConfiguration';
import { RulesLevel } from '@/types/enums/RulesLevel';
import { TechBase } from '@/types/enums/TechBase';
import { standardArmorTechLevel } from '@/types/formats/ArmorTechSide';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { InfantrySpecialization } from '@/types/unit/PersonnelInterfaces';
import {
  resolveBattleArmorArmorSelection,
  resolveBattleArmorSourceArmorTech,
} from '@/utils/construction/battlearmor/armorSelection';
import { findCatalogInfantryWeapon } from '@/utils/construction/infantry/catalogInfantryWeapon';
import { resolveEffectiveInfantryFacts } from '@/utils/construction/infantry/infantryEffectiveFacts';
import {
  resolveEffectiveInfantryMotion,
  resolveEffectiveSpecializationMask,
} from '@/utils/construction/infantry/infantryMotionFacts';
import {
  infantryEditedEquipment,
  isAntiMekGearName,
} from '@/utils/construction/infantry/infantrySourceMounts';
import { findInfantryWeapon } from '@/utils/construction/infantry/infantryWeaponResolver';
import { platoonMovement } from '@/utils/construction/infantry/libraryMapping';

/**
 * A platoon with its weapons by catalog name, as the editor has labels of its
 * own, and with the facts a new one leaves to its other settings.
 */
function asWrittenPlatoon(platoon: InfantryState): Record<string, unknown> {
  const motion = resolveEffectiveInfantryMotion(platoon);
  const motive = motion.ok ? motion.motiveType : '';
  const named = (name?: string, id?: string) => {
    const weapon = findInfantryWeapon({ id, name });
    return (
      findCatalogInfantryWeapon(weapon?.editor?.catalogId ?? weapon?.id)
        ?.name ?? name
    );
  };
  const { mountedInstallations, fieldGuns } = platoon;
  const { armorKit, effectiveArmorFlags, hasAntiMekGear } =
    resolveEffectiveInfantryFacts(platoon);
  const { groundMP, jumpMP, umuMP } = platoonMovement(platoon);
  return {
    ...platoon,
    armorKitName: armorKit,
    armorFlags: [...effectiveArmorFlags].sort(),
    // One fact with three settings: the specialization, the training, the gear.
    hasAntiMechTraining: hasAntiMekGear,
    specialization:
      platoon.specialization === InfantrySpecialization.ANTI_MECH
        ? InfantrySpecialization.NONE
        : platoon.specialization,
    fieldGuns: fieldGuns.map((gun) => ({ ...gun, ammoRounds: undefined })),
    mountedInstallations: [
      ...(mountedInstallations ?? []).filter(
        (row) => row.location !== 'FIELD_GUNS' && !isAntiMekGearName(row.name),
      ),
      // The rounds shown on an added gun are bins in the file.
      ...infantryEditedEquipment({ mountedInstallations }, fieldGuns).flatMap(
        ({ id, name = id, location }) =>
          location === 'FIELD_GUNS' ? [exportedItemName(id, name)] : [],
      ),
    ],
    primaryWeapon: named(platoon.primaryWeapon, platoon.primaryWeaponId),
    primaryWeaponId: undefined,
    secondaryWeapon:
      platoon.secondaryWeapon &&
      named(platoon.secondaryWeapon, platoon.secondaryWeaponId),
    secondaryWeaponId: undefined,
    motiveDeclaration: platoon.motiveDeclaration ?? motive,
    specializationMask:
      platoon.specializationMask ??
      resolveEffectiveSpecializationMask(
        platoon.specialization,
        0,
        motive,
        false,
      ),
    customArmorDamageDivisor: platoon.customArmorDamageDivisor ?? 1,
    // What the design moves; the stored points may be from before an edit.
    groundMP,
    jumpMP,
    umuMP,
  };
}

/** Only an Inner Sphere BLK file can say Introductory (BLKFile.java:676-703). */
function writtenRulesLevel(state: object): object {
  const unit = state as Partial<InfantryState>;
  return unit.rulesLevel === RulesLevel.INTRODUCTORY &&
    (unit.techBaseMode === TechBaseMode.MIXED ||
      unit.techBase === TechBase.CLAN)
    ? { rulesLevel: RulesLevel.STANDARD }
    : {};
}

/** The settings as the file has to name them, where a draft does not. */
export function asWritten(saved: object): Record<string, unknown> {
  const type = 'unitType' in saved ? saved.unitType : undefined;
  const mech =
    type === UnitType.BATTLEMECH ||
    type === UnitType.OMNIMECH ||
    type === UnitType.INDUSTRIALMECH;
  const state = mech ? saved : { ...saved, ...writtenRulesLevel(saved) };
  if (type === UnitType.INFANTRY)
    return asWrittenPlatoon(state as InfantryState);
  if (type !== UnitType.BATTLE_ARMOR) return { ...state };
  const suit = state as BattleArmorState;
  const { armorTypeCode, armorEdited } = resolveBattleArmorArmorSelection(suit);
  return {
    ...suit,
    armorType: armorTypeCode,
    sourceArmorTech:
      resolveBattleArmorSourceArmorTech(suit, armorEdited) ??
      standardArmorTechLevel(suit.chassisTechBase ?? suit.techBase),
  };
}
