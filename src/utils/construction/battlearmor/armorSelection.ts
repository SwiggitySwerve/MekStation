/**
 * Shared Battle Armor armor selection & source armor tech owner.
 *
 * Reuses the existing armor code <-> typed armor maps in
 * `battleArmorBVAdapter.ts` and `libraryMapping.ts`.
 *
 * Pinned MegaMek authority (`config/reference-policy/derivation.json` goalPins,
 * commit `48fcb2f64a1b3f2d575707ce5653dad64927b587`):
 * - `EquipmentType.java:113-123` (`T_ARMOR_BA_STANDARD = 28` .. `T_ARMOR_BA_REACTIVE = 38`)
 * - `BLKFile.java:973,1950-1989` (`armor_type`, `armor_tech`, `normalizeAllTechBaseArmor`)
 */

import type { IUnitContract } from '@/types/contracts';

import { BAArmorType } from '@/types/unit/BattleArmorInterfaces';

import {
  battleArmorContractArmorType,
  mapBattleArmorContractArmor,
} from './battleArmorBVAdapter';
import { syncBattleArmorFromTypedArmor } from './libraryMapping';

export interface BattleArmorArmorSelectionInput {
  readonly armorType: number;
  readonly baArmorType?: BAArmorType;
  readonly sourceArmorTech?: number;
  readonly isModified?: boolean;
  readonly librarySource?: Pick<IUnitContract, 'armor'>;
}

export interface BattleArmorArmorSelectionOptions {
  /**
   * Normalize legacy new-draft numeric code `0` to `T_ARMOR_BA_STANDARD` (`28`).
   * Mass projection requires `28..38` (`sourceArmor.ts`), whereas BLK export
   * preserves raw native numeric codes (`0`, `1`, `28..38`).
   */
  readonly normalizeLegacyZeroToStandard?: boolean;
}

export interface BattleArmorArmorSelection {
  readonly armorTypeCode: number;
  readonly armorEdited: boolean;
}

const VALID_BA_ARMOR_TYPES: ReadonlySet<string> = new Set(
  Object.values(BAArmorType),
);

const BA_STANDARD_ARMOR_CODE = syncBattleArmorFromTypedArmor(
  BAArmorType.STANDARD,
).armorType;

function tryResolveTypedArmorFromCode(code: number): BAArmorType | undefined {
  try {
    return mapBattleArmorContractArmor(battleArmorContractArmorType(code))
      .baArmorType;
  } catch {
    return undefined;
  }
}

function canonicalCodeForTypedArmor(typed: BAArmorType): number | undefined {
  if (!VALID_BA_ARMOR_TYPES.has(typed)) {
    return undefined;
  }
  return syncBattleArmorFromTypedArmor(typed).armorType;
}

function tryResolveLibrarySourceArmor(
  librarySource?: Pick<IUnitContract, 'armor'>,
):
  | { readonly armorType: number; readonly baArmorType: BAArmorType }
  | undefined {
  const sourceType = librarySource?.armor?.type;
  if (typeof sourceType !== 'string') {
    return undefined;
  }
  try {
    return mapBattleArmorContractArmor(sourceType);
  } catch {
    return undefined;
  }
}

/**
 * Resolve BA `armor_type` code and whether armor diverged from its baseline,
 * guarding typed (`baArmorType`) vs legacy numeric (`armorType`) edits while
 * preserving intentional caller differences (raw numeric codes `0`/`1`/unknown
 * vs editor defaults).
 */
export function resolveBattleArmorArmorSelection(
  unit: BattleArmorArmorSelectionInput,
  options: BattleArmorArmorSelectionOptions = {},
): BattleArmorArmorSelection {
  const numeric = unit.armorType;
  const typed = unit.baArmorType;
  const normalizeCode = (code: number): number =>
    options.normalizeLegacyZeroToStandard && code === 0
      ? BA_STANDARD_ARMOR_CODE
      : code;

  // Native IBattleArmor and numeric-only callers have no typed `baArmorType`.
  if (typed === undefined) {
    const sourceBaseline = tryResolveLibrarySourceArmor(unit.librarySource);
    const comparableNumeric = numeric === 0 ? BA_STANDARD_ARMOR_CODE : numeric;
    const changedFromSource =
      sourceBaseline !== undefined &&
      comparableNumeric !== sourceBaseline.armorType;
    return {
      armorTypeCode: normalizeCode(numeric),
      armorEdited: changedFromSource,
    };
  }

  const resolvedFromNumeric = tryResolveTypedArmorFromCode(numeric);
  const currentMatchesTyped = resolvedFromNumeric === typed;
  const sourceBaseline = tryResolveLibrarySourceArmor(unit.librarySource);

  // Active librarySource baseline disambiguates typed edits vs legacy numeric edits.
  if (sourceBaseline !== undefined) {
    const comparableNumeric = numeric === 0 ? BA_STANDARD_ARMOR_CODE : numeric;
    const numericChanged = comparableNumeric !== sourceBaseline.armorType;
    const typedChanged = typed !== sourceBaseline.baArmorType;

    if (!numericChanged && !typedChanged) {
      return {
        armorTypeCode: normalizeCode(numeric),
        armorEdited: false,
      };
    }

    if (typedChanged && !numericChanged) {
      const canonical = canonicalCodeForTypedArmor(typed);
      if (canonical !== undefined) {
        return { armorTypeCode: canonical, armorEdited: true };
      }
      return { armorTypeCode: normalizeCode(numeric), armorEdited: true };
    }

    if (numericChanged && !typedChanged) {
      return { armorTypeCode: normalizeCode(numeric), armorEdited: true };
    }

    // Both fields changed relative to librarySource.
    if (currentMatchesTyped) {
      return { armorTypeCode: normalizeCode(numeric), armorEdited: true };
    }
    if (resolvedFromNumeric === undefined && typed === BAArmorType.STANDARD) {
      return { armorTypeCode: normalizeCode(numeric), armorEdited: true };
    }
    const canonical = canonicalCodeForTypedArmor(typed);
    if (canonical !== undefined) {
      return { armorTypeCode: canonical, armorEdited: true };
    }
    return { armorTypeCode: normalizeCode(numeric), armorEdited: true };
  }

  // Detached / draft state (no active librarySource baseline).
  if (currentMatchesTyped) {
    return {
      armorTypeCode: normalizeCode(numeric),
      armorEdited: false,
    };
  }

  if (typed !== BAArmorType.STANDARD) {
    const canonical = canonicalCodeForTypedArmor(typed);
    if (canonical !== undefined) {
      return { armorTypeCode: canonical, armorEdited: true };
    }
  }

  // Guarded typed-to-STANDARD edit on a modified detached state where legacy
  // numeric `armorType` stayed stale on a special BA code (31..38). Unmodified
  // default states with direct numeric `armorType` (e.g. `{ ...default, armorType: 35 }`)
  // and raw/unknown codes (`1`, `999`) retain `numeric`.
  if (
    typed === BAArmorType.STANDARD &&
    unit.isModified === true &&
    resolvedFromNumeric !== undefined
  ) {
    return { armorTypeCode: BA_STANDARD_ARMOR_CODE, armorEdited: true };
  }

  return { armorTypeCode: normalizeCode(numeric), armorEdited: false };
}

/**
 * Resolve persisted source armor tech level (`BLKFile.java:973,1950-1989`).
 * Never reuses stale `sourceArmorTech` or `librarySource.armor.sourceTechLevel`
 * after an armor change, while preserving opposite-side armor tech on unrelated
 * edits (active or detached).
 */
export function resolveBattleArmorSourceArmorTech(
  unit: Pick<
    BattleArmorArmorSelectionInput,
    'sourceArmorTech' | 'isModified' | 'librarySource'
  >,
  armorEdited: boolean,
): number | undefined {
  if (armorEdited) {
    return undefined;
  }
  if (unit.sourceArmorTech !== undefined) {
    return unit.sourceArmorTech;
  }
  if (
    !unit.isModified &&
    unit.librarySource?.armor?.sourceTechLevel !== undefined
  ) {
    return unit.librarySource.armor.sourceTechLevel;
  }
  return undefined;
}
