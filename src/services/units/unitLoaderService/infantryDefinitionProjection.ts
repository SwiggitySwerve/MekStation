import type { IUnitContract } from '@/types/contracts';
import type {
  IInfantryFieldGun,
  IPlatoonComposition,
} from '@/types/unit/InfantryInterfaces';
import type { IInfantry } from '@/types/unit/PersonnelInterfaces';

import { infantryEditedEquipment } from '@/utils/construction/infantry/infantrySourceMounts';
import { totalTroopers } from '@/utils/construction/infantry/platoonComposition';

type InfantryProjectionInput = Pick<
  IInfantry,
  | 'squadSize'
  | 'numberOfSquads'
  | 'motionType'
  | 'primaryWeapon'
  | 'primaryWeaponId'
  | 'secondaryWeapon'
  | 'secondaryWeaponId'
  | 'secondaryWeaponCount'
  | 'damageDivisor'
> & {
  readonly platoonComposition: IPlatoonComposition;
  readonly motiveType: string;
  readonly armorKit: string;
};

/** Source installations with the editor's field guns, and the list mirroring them. */
function projectEditedInstallations(
  source: IUnitContract | undefined,
  fieldGuns: readonly IInfantryFieldGun[],
) {
  const equipment = infantryEditedEquipment(source, fieldGuns);
  const guns = equipment.filter((mount) => mount.location === 'FIELD_GUNS');
  return {
    equipment,
    fieldGuns: guns.length
      ? guns.map(({ id, name }) => ({ id, name }))
      : undefined,
  };
}

/** Shared infantry fields before UnitContract admission applies schema defaults. */
export function projectInfantryDefinition(
  value: InfantryProjectionInput,
  editor?: {
    readonly librarySource?: IUnitContract;
    readonly fieldGuns: readonly IInfantryFieldGun[];
  },
): Record<string, unknown> {
  return {
    platoon: {
      squadSize: value.squadSize,
      squadCount: value.numberOfSquads,
      totalTroopers: totalTroopers(value.platoonComposition),
    },
    motionType: value.motionType.toUpperCase(),
    motiveType: value.motiveType,
    primaryWeapon: {
      id: value.primaryWeaponId ?? value.primaryWeapon,
      name: value.primaryWeapon,
    },
    secondaryWeapon: value.secondaryWeapon
      ? {
          id: value.secondaryWeaponId ?? value.secondaryWeapon,
          name: value.secondaryWeapon,
          count: value.secondaryWeaponCount,
        }
      : undefined,
    armorKit: value.armorKit,
    damageDivisor: value.damageDivisor,
    ...(editor && (editor.librarySource || editor.fieldGuns.length)
      ? projectEditedInstallations(editor.librarySource, editor.fieldGuns)
      : {}),
  };
}
