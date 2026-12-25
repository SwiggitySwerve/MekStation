import { isSavedDesignVersion } from '@/types/unit/UnitDefinition';

import { CANONICAL_LIBRARY_SOURCE_VERSION } from './mekstationGamePlugin';

export function isLibraryBackedEnrollment(unit: {
  readonly unitRef?: string;
}): boolean {
  return typeof unit.unitRef === 'string' && unit.unitRef.trim().length > 0;
}

export function pinSourceVersion(version: number | undefined): number {
  if (isSavedDesignVersion(version)) {
    return version;
  }
  return CANONICAL_LIBRARY_SOURCE_VERSION;
}
