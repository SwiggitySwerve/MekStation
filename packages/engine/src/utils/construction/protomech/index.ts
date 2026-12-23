/**
 * ProtoMech Construction — public barrel
 *
 * Re-exports the full construction surface for ProtoMech units.
 * Import from this barrel rather than reaching into sub-modules directly.
 */

// Weight class tables and chassis legality
export { setProtoArmorEquipment } from './armorType';
export {
  setProtoJumpJetEquipment,
  setProtoMagneticClampEquipment,
  setProtoMyomerBoosterEquipment,
} from './systemEquipment';
export {
  computeProtoWeight,
  computeProtoWeightBreakdown,
  getProtoArmorPoints,
} from './weight';

export {
  getProtoUnitWeightClass,
  getProtoWeightClass,
  PROTO_MAX_TONNAGE,
  PROTO_MIN_TONNAGE,
} from './weightClass';

// The legacy `Ultraheavy` chassis value: one read rule and one fingerprint rule
export { readSavedProtoChassis } from './legacyUltraheavy';

// Derived movement and engine formulas
export {
  computeProtoEngineRating,
  computeProtoEngineWeight,
  computeProtoWalkMPForRating,
  computeRunMP,
  effectiveJumpMP,
  hasProtoPartialWing,
  protoChassisCanJump,
  getProtoEngineWeightError,
} from './movementCaps';

// Editor input limits (MegaMekLab's spinner limits), built on the movement rules owner
export {
  clampProtoMovement,
  protoJumpLimit,
  protoMaxWalkMP,
  protoMinWalkMP,
  protoTonnageChangeError,
} from './movementLimits';

// Movement construction rules of TestProtoMek.correctMovement: the single owner
export { summarizeProtoJumpEquipment } from './movementRules';

// Main Gun and arm placement (pinned slot, weight and weapon-legality rules)
export {
  getProtoLocationSlotLimit,
  getProtoLocationWeightLimit,
  getProtoMainGunTopologyError,
  getProtoPlacementErrors,
  isProtoUltraheavyTonnage,
  protoMountTakesSlot,
} from './mainGun';

// Validation rules (VAL-PROTO-*)
export {
  PROTO_VALIDATION_RULE_IDS,
  RULE_PROTO_CHASSIS,
  RULE_PROTO_MAIN_GUN,
  RULE_PROTO_MP,
  RULE_PROTO_TECH_BASE,
  RULE_PROTO_TONNAGE,
  validateProtoChassis,
  validateProtoMainGun,
  validateProtoMech,
  validateProtoMP,
  validateProtoTechBase,
  validateProtoTonnage,
} from './validation';

// Battle Value (BV 2.0) calculator + breakdown types
export { calculateProtoMechBV, calculateProtoPointBV } from './protoMechBV';

export { protoMechBVTerms } from './bvTrace';

// Original internal structure and absent-location representation.
export {
  computeProtoStructure,
  getProtoStructureTonnageError,
  PROTO_CRITICAL_SLOT_COUNT,
} from './structure';

// Shared total and location armor limits, allocation and diagnostics.
export {
  allocateProtoArmor,
  computeProtoArmorLimits,
  getProtoArmorErrors,
  getProtoArmorMaxByTonnage,
} from './armor';
