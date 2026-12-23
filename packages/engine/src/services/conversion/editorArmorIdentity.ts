/** Preserve the side used to price a uniform material in BLK and saved editors.
 * MegaMek 48fcb2f64 ArmorType.java:96-101, BLKFile.java:501-525,1950-1958.
 */
import type { ArmorTypeEnum } from '@/types/construction/ArmorType';
import type { TechBase } from '@/types/enums/TechBase';

import { sidedArmorTechBase } from '@/services/units/unitLoaderService/componentMappers';
import {
  TechBaseComponent,
  TechBaseMode,
  serializeComponentTechBases,
} from '@/types/construction/TechBaseConfiguration';
import { standardArmorTechLevel } from '@/types/formats/ArmorTechSide';
import { usesSmallCraftStandardArmor } from '@/utils/construction/aerospace/aerospaceArmorIdentity';

interface IEditorArmorIdentity {
  readonly techBase: TechBase;
  readonly techBaseMode?: TechBaseMode;
  readonly armorType: ArmorTypeEnum;
  readonly usesBarArmor?: boolean;
  readonly smallCraftArmorType?: string;
  readonly smallCraftArmorTechBase?: TechBase;
}

function explicitArmorSide(state: IEditorArmorIdentity): TechBase | undefined {
  if (state.usesBarArmor) return undefined;
  const side = usesSmallCraftStandardArmor(state.smallCraftArmorType)
    ? state.smallCraftArmorTechBase
    : sidedArmorTechBase(state.armorType);
  return state.techBaseMode === TechBaseMode.MIXED || side !== state.techBase
    ? side
    : undefined;
}

export function editorArmorTechLevel(
  state: IEditorArmorIdentity,
): number | undefined {
  const side = explicitArmorSide(state);
  return side === undefined ? undefined : standardArmorTechLevel(side);
}

export function editorArmorComponentFields(state: IEditorArmorIdentity): {
  readonly componentTechBases?: ReturnType<typeof serializeComponentTechBases>;
} {
  const side = explicitArmorSide(state);
  return side === undefined
    ? {}
    : {
        componentTechBases: serializeComponentTechBases({
          [TechBaseComponent.ARMOR]: side,
        }),
      };
}
