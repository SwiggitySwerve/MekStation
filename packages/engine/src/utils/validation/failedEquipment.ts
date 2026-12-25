/**
 * Public entry point for pinned MegaMek failed-equipment identity & policy validation.
 *
 * Re-exports the single policy owner (`failedEquipmentPolicy`), exact catalog
 * identity lookup (`failedEquipmentLookup`), and separate pure resolvers for
 * BLK (`failedEquipmentBlk`) and MTF (`failedEquipmentMtf`) parsed documents.
 */

export {
  FAILED_EQUIPMENT_IGNORE_BY_PROFILE,
  blkLoaderSupportsSlotlessEquipment,
  deriveBlkFailedEquipmentProfile,
  failedEquipmentErrors,
  filterUnignoredFailedEquipment,
  isIgnoredFailedEquipment,
  type FailedEquipmentProfile,
} from './failedEquipmentPolicy';

export { isKnownSourceEquipment } from './failedEquipmentLookup';

export {
  evaluateBlkFailedEquipment,
  findFailedBlkEquipment,
} from './failedEquipmentBlk';

export {
  evaluateMtfFailedEquipment,
  extractMtfNoCritLines,
  findFailedMtfEquipment,
  resolveMtfTechContext,
  unarmoredMtfCriticalSlotToken,
  type IMtfFailedEquipmentDocument,
} from './failedEquipmentMtf';
