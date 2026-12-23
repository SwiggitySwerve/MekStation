import type { IBlkDocument } from '@/types/formats/BlkFormat';

import {
  findBlkField,
  readBlkInteger,
} from '@/services/conversion/blkConstructionFields';
import { blkEngineCode } from '@/services/conversion/blkEngineIdentity';
/** FixedWingSupport serialized fuel inputs. MegaMek 48fcb2f64. */
import { isJavaInt } from '@/services/conversion/BlkParserService.helpers';

import { hasNativeBlkHeader } from '../blkSourceMass';

/** BLKFixedWingSupportFile.java:89-93 reads a nonnegative Java int. */
export function isFwsFuelPointCount(value: unknown): value is number {
  return isJavaInt(value) && value >= 0;
}

export const INVALID_FWS_FUEL_POINTS =
  'Fuel points must be a non-negative integer within the native range.';

export type FwsBlkFuelResolution =
  | { readonly status: 'present'; readonly fuelPoints: number }
  | { readonly status: 'missing' }
  | { readonly status: 'invalid'; readonly raw: unknown }
  | { readonly status: 'absent-partial' };

/**
 * Resolve FixedWingSupport `<fuel>` integer points at the BLK boundary without
 * conflating native missing `<fuel>` (`BLKFixedWingSupportFile.java:90-92`),
 * authoritative zero `<fuel>0</fuel>`, malformed/negative tokens, and partial
 * non-native inputs (`BuildingBlock.java:245-291`).
 */
export function resolveFwsBlkFuelPoints(
  document: Pick<IBlkDocument, 'rawTags' | 'fuel'>,
): FwsBlkFuelResolution {
  const field = readBlkInteger(document.rawTags, 'fuel', document.fuel);
  if (!field.present) {
    return hasNativeBlkHeader(document)
      ? { status: 'missing' }
      : { status: 'absent-partial' };
  }
  if (!isFwsFuelPointCount(field.value)) {
    const lines = findBlkField(document.rawTags, 'fuel');
    return { status: 'invalid', raw: lines ? (lines[0] ?? '') : document.fuel };
  }
  return { status: 'present', fuelPoints: field.value };
}

export function resolveFwsBlkEngineCode(
  document: IBlkDocument,
): number | undefined {
  const field = readBlkInteger(
    document.rawTags,
    'engine_type',
    document.engineType,
  );
  if (field.present) return field.value;
  // BLKFixedWingSupportFile.java:96-99: native FWS defaults omitted engine_type to FUSION (0).
  return hasNativeBlkHeader(document) ? blkEngineCode('FUSION') : undefined;
}
