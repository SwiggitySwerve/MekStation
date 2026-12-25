/**
 * Keeps custom equipment formulas in the browser's IndexedDB.
 */
import type { ICustomFormulaStorage } from '@/services/equipment/FormulaRegistry';
import type { IStoredFormula } from '@/types/equipment/VariableEquipment';

import {
  getIndexedDBService,
  STORES,
} from '@/services/persistence/IndexedDBService';

export const customFormulaStorage: ICustomFormulaStorage = {
  load: async () => {
    const db = getIndexedDBService();
    await db.initialize();
    return db.getAll<IStoredFormula>(STORES.CUSTOM_FORMULAS);
  },
  save: (record) =>
    getIndexedDBService().put(
      STORES.CUSTOM_FORMULAS,
      record.equipmentId,
      record,
    ),
  remove: (equipmentId) =>
    getIndexedDBService().delete(STORES.CUSTOM_FORMULAS, equipmentId),
};
