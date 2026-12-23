import {
  createSingleton,
  type SingletonFactory,
} from '@/services/core/createSingleton';

import {
  BlkExportService as BlkExportServiceCore,
  type ExportableBlkUnit,
} from './BlkExportServiceCore';

export type { ExportableBlkUnit };

export class BlkExportService extends BlkExportServiceCore {}

const blkExportServiceFactory: SingletonFactory<BlkExportService> =
  createSingleton((): BlkExportService => new BlkExportService());

export function getBlkExportService(): BlkExportService {
  return blkExportServiceFactory.get();
}
