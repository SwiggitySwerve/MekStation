/**
 * BLK handler runtime integration for pinned MegaMek unit source technology.
 *
 * Bridges parsed native BLK documents (`IBlkDocument`) and handler unit records
 * (`IBaseUnit`) to the single technology identity owner in
 * `@/utils/construction/unitTechnology` without altering lossy `RulesLevel`,
 * pure-import compatibility, or sparse synthetic mocks.
 *
 * Pinned MegaMek citations (`config/reference-policy/derivation.json` `goalPins`:
 * `megamek` `48fcb2f64a1b3f2d575707ce5653dad64927b587`):
 * - `loaders/BLKFile.java:654-742` (`setTechLevel` switch, bare IS 3025, Mixed, Level 5)
 * - `units/Entity.java:1971-2008` (`isClan`, `getTechBase`, `isMixedTech`)
 * - `TechConstants.java:57-71,90-94,394-399` (`T_*` compound and `T_SIMPLE_*` constants)
 * - `SimpleTechLevel.java:46-51,98-122` (`getCompoundTechLevel`, `convertCompoundToSimple`)
 */

import type { IBlkDocument } from '@/types/formats/BlkFormat';
import type { IBaseUnit } from '@/types/unit/BaseUnitInterfaces';

import { RulesLevel } from '@/types/enums/RulesLevel';
import { hasNativeBlkHeader } from '@/utils/construction/blkSourceMass';
import {
  UnitTechnologyDecodeError,
  decodeBlkUnitTechnology,
  readBlkUnitTechnology,
  toCompoundTechLevel,
  toSimpleRulesOrdinal,
  type CompoundTechLevel,
  type IUnitTechnologyIdentity,
  type SimpleRulesOrdinal,
} from '@/utils/construction/unitTechnology';

export type { CompoundTechLevel, IUnitTechnologyIdentity, SimpleRulesOrdinal };
export { UnitTechnologyDecodeError };

export type BlkUnitSourceTechnologyInput = Pick<
  IBaseUnit,
  | 'techBase'
  | 'rulesLevel'
  | 'sourceTechnology'
  | 'sourceTechnologyError'
  | 'nativeAerospaceConstruction'
  | 'nativePersonnelConstruction'
>;

function getNativeBlkDocument(
  unit: Pick<
    IBaseUnit,
    'nativeAerospaceConstruction' | 'nativePersonnelConstruction'
  >,
): IBlkDocument | undefined {
  const source =
    unit.nativeAerospaceConstruction ?? unit.nativePersonnelConstruction;
  return source && hasNativeBlkHeader(source) ? source : undefined;
}

function matchesBinaryUnitTechnology(
  unit: Pick<IBaseUnit, 'techBase' | 'rulesLevel'>,
  identity: IUnitTechnologyIdentity,
): boolean {
  return (
    !identity.isMixedTech &&
    identity.chassisTechBase === unit.techBase &&
    identity.rulesLevel === unit.rulesLevel
  );
}

function assertValidUnitTechnologyIdentity(
  identity: unknown,
): IUnitTechnologyIdentity {
  if (!identity || typeof identity !== 'object') {
    throw new UnitTechnologyDecodeError(
      'Invalid sourceTechnology: expected IUnitTechnologyIdentity object',
    );
  }
  const candidate = identity as Partial<IUnitTechnologyIdentity>;
  if (typeof candidate.isMixedTech !== 'boolean') {
    throw new UnitTechnologyDecodeError(
      `Invalid isMixedTech: expected boolean, got ${typeof candidate.isMixedTech}`,
    );
  }
  // Validates chassisTechBase, rulesLevel, and rejects Clan Introductory
  // (BLKFile.java:691-703; Entity.java:1978-1983).
  toCompoundTechLevel({
    chassisTechBase:
      candidate.chassisTechBase as IUnitTechnologyIdentity['chassisTechBase'],
    rulesLevel: candidate.rulesLevel as IUnitTechnologyIdentity['rulesLevel'],
  });
  // BLKFile.java:704-735: Mixed tech never allows Introductory rules level.
  if (
    candidate.isMixedTech &&
    candidate.rulesLevel === RulesLevel.INTRODUCTORY
  ) {
    throw new UnitTechnologyDecodeError(
      'Invalid technology identity: Mixed tech cannot have Introductory rules level',
    );
  }
  return {
    chassisTechBase: candidate.chassisTechBase!,
    rulesLevel: candidate.rulesLevel!,
    isMixedTech: candidate.isMixedTech,
  };
}

/**
 * Attach lossless native BLK technology identity onto a parsed handler unit
 * only when needed:
 * - Units that already retain `nativeAerospaceConstruction` or
 *   `nativePersonnelConstruction` (with `<UnitType>` header) return unchanged
 *   and are decoded live in `getUnitSourceTechnology` to avoid stale snapshots.
 * - Pure units whose binary `(techBase, rulesLevel, isMixedTech: false)` fields
 *   already equal the decoded identity return unchanged.
 * - Units whose native BLK identity differs (Mixed tech, Level 5 / Unofficial,
 *   bare `IS`+`3025`, or family Level 4) carry an enumerable frozen
 *   `sourceTechnology` record so it survives spread and JSON serialization.
 * - Native BLK documents (`<UnitType>` present) with malformed `<type>`/`<year>`
 *   preserve legacy `parse()` behavior while recording `sourceTechnologyError`
 *   so `getUnitSourceTechnology` rejects them consistently.
 * - Sparse synthetic mocks without `<UnitType>` in `rawTags` decode valid
 *   `<type>`/`<year>` pairs when possible and ignore legacy mock strings.
 */
export function withNativeBlkUnitTechnology<T extends IBaseUnit>(
  unit: T,
  document: IBlkDocument,
): T {
  if (getNativeBlkDocument(unit) !== undefined) {
    return unit;
  }

  if (hasNativeBlkHeader(document)) {
    try {
      const decoded = readBlkUnitTechnology(document);
      if (matchesBinaryUnitTechnology(unit, decoded)) {
        return unit;
      }
      return {
        ...unit,
        sourceTechnology: Object.freeze({ ...decoded }),
      };
    } catch (error) {
      if (!(error instanceof UnitTechnologyDecodeError)) throw error;
      return {
        ...unit,
        sourceTechnologyError: error.message,
      };
    }
  }

  try {
    const decoded = decodeBlkUnitTechnology(document.type, document.year);
    if (matchesBinaryUnitTechnology(unit, decoded)) {
      return unit;
    }
    return {
      ...unit,
      sourceTechnology: Object.freeze({ ...decoded }),
    };
  } catch (error) {
    if (!(error instanceof UnitTechnologyDecodeError)) throw error;
    return unit;
  }
}

/**
 * Pure accessor returning the exact validated `IUnitTechnologyIdentity` for a
 * BLK handler unit (`BLKFile.java:654-742`; `Entity.java:1971-2008`).
 *
 * Resolution order:
 * 1. Explicit `unit.sourceTechnology` (validated strictly).
 * 2. Live `readBlkUnitTechnology` from `nativeAerospaceConstruction` or
 *    `nativePersonnelConstruction` when `<UnitType>` is present.
 * 3. Recorded `unit.sourceTechnologyError` from a malformed native header.
 * 4. Validated binary fallback `{ chassisTechBase: unit.techBase, rulesLevel: unit.rulesLevel, isMixedTech: false }`.
 */
export function getUnitSourceTechnology(
  unit: BlkUnitSourceTechnologyInput,
): IUnitTechnologyIdentity {
  if (!unit || typeof unit !== 'object') {
    throw new UnitTechnologyDecodeError(
      'Invalid unit: expected object with techBase and rulesLevel',
    );
  }
  if (unit.sourceTechnology !== undefined) {
    return assertValidUnitTechnologyIdentity(unit.sourceTechnology);
  }
  const nativeSource = getNativeBlkDocument(unit);
  if (nativeSource !== undefined) {
    return readBlkUnitTechnology(nativeSource);
  }
  if (unit.sourceTechnologyError !== undefined) {
    throw new UnitTechnologyDecodeError(unit.sourceTechnologyError);
  }
  return assertValidUnitTechnologyIdentity({
    chassisTechBase: unit.techBase,
    rulesLevel: unit.rulesLevel,
    isMixedTech: false,
  });
}

/**
 * Raw MegaMek `TechConstants.T_*` compound tech level (`0, 1, 2, 5, 6, 7, 8, 9, 10`)
 * for a BLK handler unit (`TechConstants.java:57-71`; `SimpleTechLevel.java:98-106`).
 */
export function getUnitSourceCompoundTechLevel(
  unit: BlkUnitSourceTechnologyInput,
): CompoundTechLevel {
  return toCompoundTechLevel(getUnitSourceTechnology(unit));
}

/**
 * Raw MegaMek `SimpleTechLevel` ordinal (`0..4`) for a BLK handler unit
 * (`SimpleTechLevel.java:46-51,114-122`; `TechConstants.java:90-94`).
 */
export function getUnitSourceSimpleRulesOrdinal(
  unit: BlkUnitSourceTechnologyInput,
): SimpleRulesOrdinal {
  return toSimpleRulesOrdinal(getUnitSourceCompoundTechLevel(unit));
}
