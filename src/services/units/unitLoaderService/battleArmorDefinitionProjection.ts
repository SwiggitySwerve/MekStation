import type { IUnitContract } from '@/types/contracts';
import type { IBattleArmor } from '@/types/unit/PersonnelInterfaces';

import { BattleArmorLocation } from '@/types/construction/UnitLocation';
import { BattleArmorWeightClass } from '@/types/unit/PersonnelInterfaces';
import { battleArmorContractArmorType } from '@/utils/construction/battlearmor/battleArmorBVAdapter';

import { mapBattleArmorDefinitionToState } from './smallUnitDefinitionMapper';

type BattleArmorProjectionInput = Pick<
  IBattleArmor,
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
  readonly librarySource?: IUnitContract;
};

type BattleArmorArm = 'leftArm' | 'rightArm';

/**
 * The manipulator name each arm saves (row 2.2.39). An arm keeps its stored
 * name while the editor still shows the type that name opens as, and takes
 * the editor value once that arm is changed. The editor has no magnetic claws,
 * so writing an untouched arm from the editor would turn BABattleClawMagnets
 * into Battle.
 */
export function battleArmorSavedManipulators(
  value: Pick<
    BattleArmorProjectionInput,
    'leftManipulator' | 'rightManipulator' | 'librarySource'
  >,
): Record<BattleArmorArm, string | null> {
  const source = value.librarySource;
  const opened = source && mapBattleArmorDefinitionToState(source);
  const arm = (
    key: BattleArmorArm,
    editorKey: 'leftManipulator' | 'rightManipulator',
  ): string | null => {
    const stored = (
      source as
        | { manipulators?: Partial<Record<BattleArmorArm, string | null>> }
        | undefined
    )?.manipulators?.[key];
    const editor = value[editorKey];
    return opened && stored !== undefined && opened[editorKey] === editor
      ? stored
      : editor;
  };
  return {
    leftArm: arm('leftArm', 'leftManipulator'),
    rightArm: arm('rightArm', 'rightManipulator'),
  };
}

/** Shared BA fields before UnitContract admission applies schema defaults. */
export function projectBattleArmorDefinition(
  value: BattleArmorProjectionInput,
): Record<string, unknown> {
  return {
    tonnage: value.squadSize,
    squadSize: value.squadSize,
    weightClass:
      value.weightClass === BattleArmorWeightClass.PA_L
        ? 'PAL'
        : value.weightClass.toUpperCase(),
    chassisType: value.chassisType.toUpperCase(),
    motionType: value.motionType.toUpperCase(),
    movement: {
      groundMP: value.groundMP,
      jumpMP: value.jumpMP,
      umuMP: value.umuMP,
    },
    armor: {
      type: battleArmorContractArmorType(value.armorType),
      perTrooper: value.armorPerTrooper,
    },
    armorPerTrooper: value.armorPerTrooper,
    manipulators: battleArmorSavedManipulators(value),
    hasAntiPersonnelMount: value.hasAPMount,
    hasModularWeaponMount: value.hasModularMount,
    equipment: value.equipment.map((mount) => {
      const location = Object.entries(BattleArmorLocation).find(
        ([, name]) => name === mount.location,
      )?.[0];
      if (!location)
        throw new TypeError(`Unknown small-unit location: ${mount.location}`);
      return {
        id: mount.equipmentId,
        name: mount.name,
        location,
        ...('unitLocation' in mount
          ? { unitLocation: mount.unitLocation }
          : {}),
        ...('isAPMount' in mount ? { isAPMMounted: mount.isAPMount } : {}),
      };
    }),
  };
}
