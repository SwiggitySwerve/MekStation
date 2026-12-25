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

import {
  serializeTechBaseMode,
  TechBaseMode,
} from '@/types/construction/TechBaseConfiguration';
import { TechBase } from '@/types/enums/TechBase';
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
 * preserving intentional caller differences (raw numeric codes `1`/unknown
 * vs editor defaults).
 */
export function resolveBattleArmorArmorSelection(
  unit: BattleArmorArmorSelectionInput,
): BattleArmorArmorSelection {
  const numeric = unit.armorType;
  const typed = unit.baArmorType;
  // A new draft holds 0, which is 'Mech standard armor in MegaMek
  // (EquipmentType.java:85). A suit starts as 28 there (BattleArmor.java:369).
  const normalizeCode = (code: number): number =>
    code === 0 ? BA_STANDARD_ARMOR_CODE : code;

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

    // An edited typed armor wins, unless the edited numeric code agrees with it
    // or is an unknown code beside plain Standard.
    const keepNumeric =
      !typedChanged ||
      (numericChanged &&
        (currentMatchesTyped ||
          (resolvedFromNumeric === undefined &&
            typed === BAArmorType.STANDARD)));
    const canonical = keepNumeric
      ? undefined
      : canonicalCodeForTypedArmor(typed);
    return {
      armorTypeCode: canonical ?? normalizeCode(numeric),
      armorEdited: true,
    };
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

/** Whether the squad still has the tech base of the design it came from. */
function keepsSourceTechBase(
  unit: IBattleArmorSourceArmorInput,
  source: Pick<IUnitContract, 'techBase'>,
): boolean {
  const mode =
    unit.techBaseMode === TechBaseMode.MIXED
      ? TechBaseMode.MIXED
      : unit.techBase === TechBase.CLAN
        ? TechBaseMode.CLAN
        : TechBaseMode.INNER_SPHERE;
  return source.techBase === serializeTechBaseMode(mode);
}

export interface IBattleArmorSourceArmorInput {
  readonly techBase: TechBase;
  readonly techBaseMode?: TechBaseMode;
  readonly sourceArmorTech?: number;
  readonly librarySource?: Pick<IUnitContract, 'armor' | 'techBase'>;
}

/**
 * Resolve persisted source armor tech level (`BLKFile.java:973,1950-1989`).
 * Never reuses stale `sourceArmorTech` or `librarySource.armor.sourceTechLevel`
 * after an armor change, while preserving opposite-side armor tech on unrelated
 * edits (active or detached). A draft from before `sourceArmorTech` reads it
 * from the design it came from, unless its armor or tech base differs from
 * that design. `isModified` cannot decide this: a save clears it.
 */
export function resolveBattleArmorSourceArmorTech(
  unit: IBattleArmorSourceArmorInput,
  armorEdited: boolean,
): number | undefined {
  if (armorEdited) {
    return undefined;
  }
  if (unit.sourceArmorTech !== undefined) {
    return unit.sourceArmorTech;
  }
  const source = unit.librarySource;
  return source && keepsSourceTechBase(unit, source)
    ? source.armor?.sourceTechLevel
    : undefined;
}
