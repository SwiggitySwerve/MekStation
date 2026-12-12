import {
  keepSourceValue,
  type IMechBVContext,
} from '@/services/construction/editableMechProjection';
import { ArmorTypeEnum } from '@/types/construction/ArmorType';
import armorCodes from '@/types/formats/blk-armor-codes.json';

import type { IRawSerializedUnit } from './types';

import {
  mapMechLocation,
  mapTechBase,
  resolveArmorType,
} from './componentMappers';

export interface IArmorSaveLoss {
  readonly sourceType: string;
  readonly message: string;
  readonly locations: readonly {
    readonly location: string;
    readonly type: string;
  }[];
  readonly consequence: string;
  readonly evidence?: {
    readonly unit: string;
    readonly source: string;
    readonly testFile: string;
    readonly testName: string;
  };
}

const patchworkConsequence = {
  consequence: 'BV can change after saving and reopening.',
  evidence: {
    unit: 'Zeus-X ZEU-X',
    source: 'parity-R2/phase3-patchwork/SAVE-REOPEN.md',
    testFile:
      'src/components/customizer/shared/__tests__/armorSaveLoss.test.tsx',
    testName:
      'keeps Patchwork source identity and per-location types through save/reopen',
  },
} as const;

export type IReadOnlyArmor = Pick<IArmorSaveLoss, 'sourceType' | 'locations'>;

/** A catalog refresh can describe a legacy draft but cannot change the data its writer uses. */
export function getArmorSaveDiagnostics(
  source: IRawSerializedUnit | undefined,
  armorType: ArmorTypeEnum,
  context?: IMechBVContext,
): { armorSaveLoss?: IArmorSaveLoss; readOnlyArmor?: IReadOnlyArmor } {
  const armor = source?.armor;
  if (!source || !armor?.type || armorType !== ArmorTypeEnum.STANDARD)
    return {};
  // The mapper's own resolver owns every native/alias support decision. Do not
  // compare wire spellings or maintain another list of unsupported armor types.
  if (resolveArmorType(armor.type, mapTechBase(source.techBase)) !== undefined)
    return {};
  const names: Readonly<Record<string, string>> = armorCodes;
  const locations = Object.entries(armor.typeByLocation ?? {}).map(
    ([location, code]) => ({
      location: mapMechLocation(location) ?? location,
      type: names[String(code)] ?? `Armor code ${code}`,
    }),
  );
  if (
    keepSourceValue(
      armorType,
      context?.types.armorType,
      context?.source.armor?.type,
      undefined,
    ) === armor.type
  )
    return { readOnlyArmor: { sourceType: armor.type, locations } };
  return {
    armorSaveLoss: {
      sourceType: armor.type,
      message: `This draft cannot retain ${armor.type} armor. Saving will replace it with ${ArmorTypeEnum.STANDARD} armor. Displayed weight and BV may differ from the original.`,
      locations,
      ...(armor.type === 'PATCHWORK'
        ? patchworkConsequence
        : { consequence: 'Effect on the unit not established.' }),
    },
  };
}
