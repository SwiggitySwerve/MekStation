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
  type IFailedEquipmentEvaluation,
  type IFailedEquipmentPolicyOptions,
} from './failedEquipmentPolicy';

export {
  isKnownSourceEquipment,
  resolveSourceEquipmentIdentity,
  type IResolvedSourceEquipment,
  type ISourceEquipmentLookupContext,
  type SourceEquipmentKind,
  type SourceLookupFamily,
} from './failedEquipmentLookup';

export {
  evaluateBlkFailedEquipment,
  findFailedBlkEquipment,
  stripBlkEquipmentLine,
  stripBlkSlotlessEquipmentLine,
  type BlkLoaderFamily,
  type IBlkFailedEquipmentOptions,
  type IStrippedBlkEquipmentLine,
} from './failedEquipmentBlk';

export {
  evaluateMtfFailedEquipment,
  extractMtfNoCritLines,
  findFailedMtfEquipment,
  isMtfSystemCriticalSlot,
  stripMtfCriticalSlotToken,
  unarmoredMtfCriticalSlotToken,
  type IMtfFailedEquipmentDocument,
  type IMtfFailedEquipmentOptions,
  type IStrippedMtfCritToken,
} from './failedEquipmentMtf';
