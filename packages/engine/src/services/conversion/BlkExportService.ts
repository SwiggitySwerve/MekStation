import {
  createSingleton,
  type SingletonFactory,
} from '@/services/core/createSingleton';

import {
  BlkExportService as BlkExportServiceCore,
  type ExportableBlkUnit,
  type ExportableNativeUnit,
  type ExportableUnitState,
  type IBlkExportResult,
} from './BlkExportServiceCore';

export type {
  ExportableBlkUnit,
  ExportableNativeUnit,
  ExportableUnitState,
  IBlkExportResult,
};

export class BlkExportService extends BlkExportServiceCore {}

const blkExportServiceFactory: SingletonFactory<BlkExportService> =
  createSingleton((): BlkExportService => new BlkExportService());

export function getBlkExportService(): BlkExportService {
  return blkExportServiceFactory.get();
}

export function resetBlkExportService(): void {
  blkExportServiceFactory.reset();
}
