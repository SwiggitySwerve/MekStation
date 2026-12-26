import {
  keepSourceValue,
  type IMechBVContext,
} from '@/services/construction/editableMechProjection';
import {
  ArmorTypeEnum,
  NATIVE_ONLY_ARMOR_SOURCE_TAGS,
} from '@/types/construction/ArmorType';
import armorCodes from '@/types/formats/blk-armor-codes.json';

import type { IRawSerializedUnit } from './types';

import {
  mapMechLocation,
  mapTechBase,
  resolveArmorType,
} from './componentMappers';

export interface IArmorSaveLoss {
  /** The source armor by its name, not its tag. */
  readonly name: string;
  readonly message: string;
  readonly locations: readonly {
    readonly location: string;
    readonly type: string;
  }[];
  readonly consequence: string;
}

export type IReadOnlyArmor = Pick<IArmorSaveLoss, 'name' | 'locations'>;

/** An armor tag of a unit file as the editor names it; an unknown tag as is. */
function armorName(tag: string, techBase: string): string {
  const native = Object.entries(NATIVE_ONLY_ARMOR_SOURCE_TAGS).find(
    ([, sourceTag]) => sourceTag === tag,
  );
  return native?.[0] ?? resolveArmorType(tag, mapTechBase(techBase)) ?? tag;
}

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
  const name = armorName(armor.type, source.techBase);
  const names: Readonly<Record<string, string>> = armorCodes;
  const locations = Object.entries(armor.typeByLocation ?? {}).map(
    ([location, code]) => ({
      location: mapMechLocation(location) ?? location,
      type: names[String(code)]
        ? armorName(
            names[String(code)]!,
            armor.techBaseByLocation?.[location] ?? source.techBase,
          )
        : `Armor code ${code}`,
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
    return { readOnlyArmor: { name, locations } };
  return {
    armorSaveLoss: {
      name,
      message: `This draft cannot retain ${name} armor. Saving will replace it with ${ArmorTypeEnum.STANDARD} armor. Displayed weight and BV may differ from the original.`,
      locations,
      consequence:
        armor.type === 'PATCHWORK'
          ? 'BV can change after saving and reopening.'
          : 'Effect on the unit not established.',
    },
  };
}
