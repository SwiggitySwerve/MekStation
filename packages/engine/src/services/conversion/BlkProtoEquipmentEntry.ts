import type { IBlkProtoEquipmentSyntax } from '@/types/formats/BlkProtoEquipmentSource';

import { parseEquipmentSizeNumber } from '@/utils/equipment/equipmentSize';

import { parseJavaInt, trimBlkWhitespace } from './BlkParserService.helpers';

export function readBlkProtoEquipmentEntry(
  raw: string,
): IBlkProtoEquipmentSyntax {
  let syntax: IBlkProtoEquipmentSyntax = { rawEntry: raw, errors: [] };
  let name = trimBlkWhitespace(raw);
  if (name.startsWith('#')) return syntax;
  const sizeIndex = name.toUpperCase().indexOf(':SIZE:');
  if (sizeIndex > 0) {
    const size = trimBlkWhitespace(name.slice(sizeIndex + 6));
    const value = parseEquipmentSizeNumber(size);
    if (value === undefined) {
      return {
        ...syntax,
        errors: [`Invalid ProtoMek equipment size: ${raw}`],
      };
    }
    syntax = { ...syntax, size: value };
    name = name.slice(0, sizeIndex);
  }
  syntax = { ...syntax, rearPrefix: name.startsWith('(R) ') };
  if (syntax.rearPrefix) name = name.slice(4);
  const shotsIndex = name.lastIndexOf(' (');
  if (shotsIndex > 0) {
    const count = parseJavaInt(name.slice(shotsIndex + 2, -1));
    if (count === undefined || count < 0) {
      return {
        ...syntax,
        errors: [`Invalid ProtoMek equipment shot count: ${raw}`],
      };
    }
    syntax = { ...syntax, shots: count };
    name = name.slice(0, shotsIndex);
  }
  return { ...syntax, lookupName: name };
}

/** Compatibility view used by native booster interpretation and export checks. */
export function readBlkProtoEquipmentName(
  raw: string,
  errors: string[],
): string | undefined {
  const syntax = readBlkProtoEquipmentEntry(raw);
  errors.push(...syntax.errors);
  return syntax.lookupName;
}
