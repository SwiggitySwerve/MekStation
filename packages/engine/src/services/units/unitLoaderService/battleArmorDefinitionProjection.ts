import type { TechBaseMode } from '@/types/construction/TechBaseConfiguration';
import type { IUnitContract } from '@/types/contracts';
import type { BAArmorType } from '@/types/unit/BattleArmorInterfaces';
import type {
  BattleArmorWeightClass,
  IBattleArmor,
} from '@/types/unit/PersonnelInterfaces';

import { BattleArmorLocation } from '@/types/construction/UnitLocation';
import { BattleArmorChassisType } from '@/types/unit/PersonnelInterfaces';
import {
  resolveBattleArmorArmorSelection,
  resolveBattleArmorSourceArmorTech,
} from '@/utils/construction/battlearmor/armorSelection';
import { battleArmorContractArmorType } from '@/utils/construction/battlearmor/battleArmorBVAdapter';
import { projectBattleArmorContractManipulators } from '@/utils/construction/battlearmor/manipulators';
import {
  BA_MECHANICAL_JUMP_BOOSTER_INTERNAL_NAME,
  projectBattleArmorContractMovement,
  shouldSynthesizeMechanicalJumpBooster,
} from '@/utils/construction/battlearmor/propulsionSync';
import { extractBattleArmorMountContractQualifiers } from '@/utils/construction/battlearmor/sourceEquipment';
import { toBattleArmorCatalogWeightClassToken } from '@/utils/construction/battlearmor/weightClass';

type BattleArmorProjectionInput = Pick<
  IBattleArmor,
  | 'techBase'
  | 'squadSize'
  | 'chassisType'
  | 'motionType'
  | 'armorType'
  | 'armorPerTrooper'
  | 'leftManipulator'
  | 'rightManipulator'
  | 'hasAPMount'
  | 'hasModularMount'
  | 'equipment'
> & {
  readonly weightClass: BattleArmorWeightClass;
  readonly groundMP: number;
  readonly jumpMP: number;
  readonly umuMP: number;
  readonly hasMechanicalJumpBoosters?: boolean;
  readonly baArmorType?: BAArmorType;
  readonly sourceArmorTech?: number;
  readonly isModified?: boolean;
  readonly librarySource?: Pick<IUnitContract, 'armor' | 'techBase'>;
  readonly techBaseMode?: TechBaseMode;
  readonly turretSize?: number;
  readonly hasModularTurret?: boolean;
  readonly isExoskeleton?: boolean;
  readonly clanExoWithoutHarJel?: boolean;
  readonly clanChassis?: boolean;
};

function assertNonNegativeInteger(value: number, label: string): void {
  if (!Number.isInteger(value) || value < 0) {
    throw new TypeError(`Invalid Battle Armor ${label}: ${value}`);
  }
}

/** Shared BA fields before UnitContract admission applies schema defaults. */
export function projectBattleArmorDefinition(
  value: BattleArmorProjectionInput,
): Record<string, unknown> {
  if (!Number.isInteger(value.squadSize) || value.squadSize < 1) {
    throw new TypeError(`Invalid Battle Armor squadSize: ${value.squadSize}`);
  }
  assertNonNegativeInteger(value.groundMP, 'groundMP');
  assertNonNegativeInteger(value.jumpMP, 'jumpMP');
  assertNonNegativeInteger(value.umuMP, 'umuMP');
  assertNonNegativeInteger(value.armorPerTrooper, 'armorPerTrooper');
  if (
    value.sourceArmorTech !== undefined &&
    (!Number.isInteger(value.sourceArmorTech) || value.sourceArmorTech < -1)
  ) {
    throw new TypeError(
      `Invalid Battle Armor sourceArmorTech: ${value.sourceArmorTech}`,
    );
  }
  if (value.turretSize !== undefined) {
    assertNonNegativeInteger(value.turretSize, 'turretSize');
  }
  if (value.clanExoWithoutHarJel === true && value.isExoskeleton === false) {
    throw new TypeError(
      'Invalid Battle Armor clanExoWithoutHarJel on non-exoskeleton unit',
    );
  }

  const hasActiveQuadTurret =
    value.chassisType === BattleArmorChassisType.QUAD &&
    value.turretSize !== undefined &&
    value.turretSize > 0;
  const { armorTypeCode, armorEdited } =
    resolveBattleArmorArmorSelection(value);
  const resolvedSourceArmorTech = resolveBattleArmorSourceArmorTech(
    value,
    armorEdited,
  );

  return {
    tonnage: value.squadSize,
    squadSize: value.squadSize,
    weightClass: toBattleArmorCatalogWeightClassToken(value.weightClass),
    chassisType: value.chassisType.toUpperCase(),
    motionType: value.motionType.toUpperCase(),
    movement: projectBattleArmorContractMovement(value),
    armor: {
      type: battleArmorContractArmorType(armorTypeCode),
      perTrooper: value.armorPerTrooper,
      sourceTechLevel: resolvedSourceArmorTech,
    },
    armorPerTrooper: value.armorPerTrooper,
    manipulators: projectBattleArmorContractManipulators(value),
    hasAntiPersonnelMount: value.hasAPMount,
    hasModularWeaponMount: value.hasModularMount,
    ...(value.clanChassis !== undefined
      ? { clanChassis: value.clanChassis }
      : {}),
    ...(value.isExoskeleton !== undefined
      ? { isExoskeleton: value.isExoskeleton }
      : {}),
    ...(value.clanExoWithoutHarJel !== undefined
      ? { clanExoWithoutHarJel: value.clanExoWithoutHarJel }
      : {}),
    ...(hasActiveQuadTurret
      ? {
          turretSize: value.turretSize,
          ...(value.hasModularTurret !== undefined
            ? { hasModularTurret: value.hasModularTurret }
            : {}),
        }
      : {}),
    equipment: [
      ...value.equipment.map((mount) => {
        const location = Object.entries(BattleArmorLocation).find(
          ([, name]) => name === mount.location,
        )?.[0];
        if (!location)
          throw new TypeError(`Unknown small-unit location: ${mount.location}`);
        const qualifiers = extractBattleArmorMountContractQualifiers(mount);
        return {
          id: mount.equipmentId,
          name: mount.name,
          location,
          ...(mount.unitLocation !== undefined
            ? { unitLocation: mount.unitLocation }
            : {}),
          ...('isAPMount' in mount ? { isAPMMounted: mount.isAPMount } : {}),
          ...qualifiers,
        };
      }),
      ...(shouldSynthesizeMechanicalJumpBooster(value)
        ? [
            {
              id: BA_MECHANICAL_JUMP_BOOSTER_INTERNAL_NAME,
              name: BA_MECHANICAL_JUMP_BOOSTER_INTERNAL_NAME,
              location: 'BODY',
              isAPMMounted: false,
            },
          ]
        : []),
    ],
  };
}
