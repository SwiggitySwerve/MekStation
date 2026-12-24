/**
 * Equipment List Utilities
 *
 * Functions for creating and managing equipment lists for BattleMech components.
 * These functions handle jump jets, internal structure, armor, heat sinks,
 * and movement enhancements.
 *
 * All created equipment items are configuration-based (isRemovable: false)
 * and are managed through their respective configuration tabs, not the loadout tray.
 */

export {
  getJumpJetEquipmentId,
  getJumpJetEquipment,
  createJumpJetEquipmentList,
  filterOutJumpJets,
  resizeJumpJetEquipment,
} from './jumpJetUtils';

export {
  createInternalStructureEquipmentList,
  filterOutInternalStructure,
} from './internalStructureSlotUtils';

export {
  createArmorEquipmentList,
  filterOutArmorSlots,
} from './armorSlotUtils';

export {
  getHeatSinkEquipmentId,
  getHeatSinkEquipment,
  createHeatSinkEquipmentList,
  filterOutHeatSinks,
  resizeHeatSinkEquipment,
} from './heatSinkEquipmentUtils';

export {
  getEnhancementEquipmentId,
  getEnhancementEquipment,
  calculateEnhancementWeight,
  calculateEnhancementSlots,
  createEnhancementEquipmentList,
  filterOutEnhancementEquipment,
} from './enhancementEquipmentUtils';

export {
  getTargetingComputerEquipment,
  getTargetingComputerFormulaId,
  calculateTargetingComputerWeight,
  calculateTargetingComputerSlots,
  calculateTargetingComputerCost,
  createTargetingComputerEquipmentList,
  filterOutTargetingComputer,
} from './targetingComputerUtils';
