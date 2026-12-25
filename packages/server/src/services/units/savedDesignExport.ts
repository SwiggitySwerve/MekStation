import type {
  ICustomUnitRecord,
  ISerializedUnitEnvelope,
} from '@/types/persistence/UnitPersistence';

import { BUILD_VERSION } from '@/constants/appVersion';
import { getUnitRepository } from '@/services/units/UnitRepository';

const FORMAT_VERSION = '1.0.0';

/**
 * One saved design in its export envelope, with the record it came from; null
 * when no design has that id. Throws when the stored data is not JSON.
 */
export function exportSavedDesign(id: string): {
  readonly record: ICustomUnitRecord;
  readonly envelope: ISerializedUnitEnvelope;
} | null {
  const record = getUnitRepository().getById(id);
  if (!record) return null;
  return {
    record,
    envelope: {
      formatVersion: FORMAT_VERSION,
      savedAt: new Date().toISOString(),
      application: 'mekstation',
      applicationVersion: BUILD_VERSION,
      unit: JSON.parse(record.data) as Record<string, unknown>,
    },
  };
}
