/**
 * Aerospace / conventional-fighter family — canonical template selection.
 *
 * Pure function mapping an `IAerospaceRecordSheetData` to a Wave-1
 * `templateKey`, mirroring MegaMekLab `PrintAero.getSVGFileName()`:
 * small craft select their hull-specific sheet, a `ConvFighter` selects
 * `fighter_conventional`, and aerospace fighters select `fighter_aerospace`.
 */

import type { IAerospaceRecordSheetData } from '@/types/printing';

import { AerospaceMotionType } from '@/types/unit/BaseUnitInterfaces';

/** Fighter and small-craft template keys from the pinned PrintAero selector. */
export type AerospaceTemplateKey =
  | 'fighter_aerospace'
  | 'fighter_conventional'
  | 'smallcraft_aerodyne_default'
  | 'smallcraft_spheroid_default';

/**
 * `isConventional` is set by the aerospace extractor from the construction
 * unit's `ConvFighter` type.
 */
export function selectAerospaceTemplate(
  data: IAerospaceRecordSheetData,
): AerospaceTemplateKey {
  if (data.smallCraftMotionType)
    return data.smallCraftMotionType === AerospaceMotionType.SPHEROID
      ? 'smallcraft_spheroid_default'
      : 'smallcraft_aerodyne_default';
  return data.isConventional ? 'fighter_conventional' : 'fighter_aerospace';
}
