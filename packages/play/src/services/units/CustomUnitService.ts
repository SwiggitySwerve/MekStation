/**
 * Custom Unit Service
 *
 * Saves and lists user-created unit variants stored in IndexedDB.
 */

import type { IUnitIndexEntry } from '@/services/core/types';
import type { IFullUnit } from '@/services/units/CanonicalUnitService';

import {
  createSingleton,
  type SingletonFactory,
} from '@/services/core/createSingleton';
import {
  getIndexedDBService,
  STORES,
} from '@/services/persistence/IndexedDBService';
import { getSavedUnitWeightClassFromData } from '@/services/units/customUnitMetadata';
import { mapRowsSkippingFailures } from '@/services/units/unitIndexMapper';
import { TechBase } from '@/types/enums/TechBase';
import { Era, getUnitEra } from '@/types/temporal/Era';
import { generateUUID } from '@/utils/uuid';

/**
 * Custom Unit Service implementation
 */
export class CustomUnitService {
  private initialized = false;

  /**
   * Ensure database is initialized
   */
  private async ensureInitialized(): Promise<void> {
    if (!this.initialized) {
      await getIndexedDBService().initialize();
      this.initialized = true;
    }
  }

  /**
   * Create a new custom unit or overwrite an existing one
   * @param unit - The unit data to save
   * @param overwriteId - Optional ID of existing unit to overwrite
   * @returns The unit ID (either generated or the overwriteId)
   */
  create = async (unit: IFullUnit, overwriteId?: string): Promise<string> => {
    await this.ensureInitialized();

    // If overwriting, use the existing ID; otherwise generate a new one
    const id = overwriteId || `custom-${generateUUID()}`;
    const unitWithId = { ...unit, id };

    await getIndexedDBService().put(STORES.CUSTOM_UNITS, id, unitWithId);

    return id;
  };

  /**
   * List all custom units as index entries
   */
  list = async (): Promise<readonly IUnitIndexEntry[]> => {
    await this.ensureInitialized();
    const units = await getIndexedDBService().getAll<IFullUnit>(
      STORES.CUSTOM_UNITS,
    );

    return mapRowsSkippingFailures(units, 'custom unit', (unit) =>
      this.toIndexEntry(unit),
    );
  };

  /**
   * Convert full unit to index entry
   */
  private toIndexEntry(unit: IFullUnit): IUnitIndexEntry {
    const tonnage = typeof unit.tonnage === 'number' ? unit.tonnage : 0;

    return {
      id: unit.id,
      name: `${unit.chassis} ${unit.variant}`,
      chassis: unit.chassis,
      variant: unit.variant,
      tonnage,
      techBase: (unit.techBase as TechBase) || TechBase.INNER_SPHERE,
      era: getUnitEra(unit.year, unit.era as Era) || Era.LATE_SUCCESSION_WARS,
      weightClass: getSavedUnitWeightClassFromData(
        tonnage,
        unit.unitType,
        unit,
      ),
      unitType: (unit.unitType as IUnitIndexEntry['unitType']) || 'BattleMech',
      filePath: '', // Custom units don't have file paths
    };
  }
}

// Singleton instance with lazy initialization
const customUnitServiceFactory: SingletonFactory<CustomUnitService> =
  createSingleton((): CustomUnitService => new CustomUnitService());

export function getCustomUnitService(): CustomUnitService {
  return customUnitServiceFactory.get();
}

export function resetCustomUnitService(): void {
  customUnitServiceFactory.reset();
}
