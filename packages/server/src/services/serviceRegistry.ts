import {
  getCalculationService,
  getValidationService,
} from '@/services/construction';
import {
  getEquipmentLoader,
  getEquipmentNameMapper,
  getEquipmentRegistry,
} from '@/services/equipment';
import { getUnitFactory } from '@/services/units';

import { getFileService, getIndexedDBService } from './persistence';
import { getPilotRepository, getPilotService } from './pilots';

export const services = {
  persistence: {
    get db() {
      return getIndexedDBService();
    },
    get file() {
      return getFileService();
    },
  },
  equipment: {
    get loader() {
      return getEquipmentLoader();
    },
    get registry() {
      return getEquipmentRegistry();
    },
    get nameMapper() {
      return getEquipmentNameMapper();
    },
  },
  units: {
    get factory() {
      return getUnitFactory();
    },
  },
  construction: {
    get validation() {
      return getValidationService();
    },
    get calculation() {
      return getCalculationService();
    },
  },
  pilots: {
    get service() {
      return getPilotService();
    },
    get repository() {
      return getPilotRepository();
    },
  },
} as const;

export async function initializeServices(): Promise<void> {
  await services.persistence.db.initialize();
  await services.equipment.registry.initialize();
}

export function shutdownServices(): void {
  services.persistence.db.close();
}
