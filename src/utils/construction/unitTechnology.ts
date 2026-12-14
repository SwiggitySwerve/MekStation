/**
 * Shared Unit Technology Identity Owner (§6.1)
 *
 * Single facade re-exporting pure MTF/BLK technology identity decoding,
 * compound/simple TechConstants conversions, and typed native source accessors.
 *
 * Pinned authority: MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587.
 */

export {
  ALL_COMPOUND_TECH_LEVELS,
  ALL_SOURCE_RULES_LEVELS,
  SOURCE_RULES_LEVEL_ORDER,
  UNOFFICIAL_RULES_LEVEL,
  UnitTechnologyDecodeError,
  decodeBlkUnitTechnology,
  decodeMtfUnitTechnology,
  isCompoundTechLevel,
  toChassisTechBase,
  toCompoundTechLevel,
  toSimpleRulesLevel,
  toSimpleRulesOrdinal,
  type CompoundTechLevel,
  type IUnitTechnologyIdentity,
  type SimpleRulesOrdinal,
  type SourceRulesLevel,
} from './unitTechnologyDecoder';

export {
  readBlkUnitTechnology,
  readMtfUnitTechnology,
  readUnitTechnology,
  type NativeSourceBytes,
  type NativeUnitTechnologySource,
  type ParsedNativeBlkSource,
  type ParsedNativeMtfSource,
} from './unitTechnologySource';
