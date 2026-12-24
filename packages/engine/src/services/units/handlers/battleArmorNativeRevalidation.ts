/**
 * Pure value-based Battle Armor BLK source provenance and 3-way reconciliation.
 *
 * Uses a deep-copied parse-time `IBlkDocument` bound directly on in-memory
 * parsed `IBattleArmor` units (`parsedBattleArmorSource`, never serialized to
 * catalog/BLK/editor saves) so revalidation survives clones, spreads, session-
 * local ID changes, and in-place source edits without identity-keyed WeakMaps
 * or duplicated field mirror tables:
 * - Unchanged source document -> typed fields remain authoritative (O(small) fast path).
 * - Invalid replacement document -> fail-closed (never merges; errors reported).
 * - Valid replacement document -> refreshes untouched fields, preserves exact typed edits.
 * - Missing provenance (synthetic/unparsed unit) -> fail-closed (returns input).
 */

import type { IBlkDocument } from '@/types/formats/BlkFormat';
import type { IBattleArmor } from '@/types/unit/PersonnelInterfaces';

import { WeightClass } from '@/types/enums';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { canMakeBAAntiMekAttacks } from '@/utils/construction/battlearmor/battleArmorMounts';
import { sameBattleArmorEquipment } from '@/utils/construction/battlearmor/handlerFallbackMass';
import { getBattleArmorUnitWeightClass } from '@/utils/construction/battlearmor/weightClass';
import { hasNativeBlkHeader } from '@/utils/construction/blkSourceMass';
import { itemAt } from '@/utils/indexed';

import { withNativeBlkUnitTechnology } from './blkUnitTechnology';
import {
  UnsupportedBlkTechnologyError,
  combineCommonUnitFields,
  type IBlkHeaderTechnology,
} from './unitHandlerShared';

export interface BattleArmorCommonFieldSource {
  readonly chassis: string;
  readonly model: string;
  readonly tonnage: number;
  readonly techBase: string;
  readonly technology: IBlkHeaderTechnology;
  readonly era: string;
  readonly year: number;
  readonly source?: string;
  readonly role?: string;
  readonly errors: readonly string[];
}

type ParsedBattleArmorFields = {
  readonly fields: Partial<IBattleArmor> & { readonly errors: string[] };
};

export interface BattleArmorSourceAdapter<
  TParsed extends ParsedBattleArmorFields,
> {
  readonly sourceTypeError: (document: IBlkDocument) => string | undefined;
  readonly parseCommonFields: (
    document: IBlkDocument,
  ) => BattleArmorCommonFieldSource;
  readonly readBattleArmorFields: (document: IBlkDocument) => TParsed;
}

export type ParsedBattleArmorSource<TParsed> = TParsed & {
  readonly commonFields: BattleArmorCommonFieldSource;
  readonly fields: Partial<IBattleArmor> & {
    readonly techBase: IBattleArmor['techBase'];
    readonly errors: string[];
  };
  readonly sourceErrors: readonly string[];
};

export type ResolvedBattleArmorSource<TParsed> =
  | { readonly sourceErrors: readonly string[] }
  | ParsedBattleArmorSource<TParsed>;

const SKIP_MERGE_KEYS: ReadonlySet<string> = new Set([
  'id',
  'isValid',
  'validationErrors',
  'bv',
  'cost',
  'nativePersonnelConstruction',
  'headerlessBattleArmorConstruction',
  'parsedBattleArmorSource',
  'failedEquipment',
  'parsedFailedEquipment',
]);

/** Deep-copy a parsed BLK document so in-place caller mutations cannot corrupt parse provenance. */
export function cloneBlkDocument(document: IBlkDocument): IBlkDocument {
  const equipmentByLocation: Record<string, readonly string[]> = {};
  for (const [loc, items] of Object.entries(
    document.equipmentByLocation ?? {},
  )) {
    equipmentByLocation[loc] = [...items];
  }
  const rawTags: Record<string, string | string[]> = {};
  for (const [tag, value] of Object.entries(document.rawTags ?? {})) {
    rawTags[tag] = Array.isArray(value) ? [...value] : value;
  }
  const weaponQuirks = document.weaponQuirks
    ? Object.fromEntries(
        Object.entries(document.weaponQuirks).map(([k, v]) => [k, [...v]]),
      )
    : undefined;
  return {
    ...document,
    armor: [...(document.armor ?? [])],
    equipmentByLocation,
    rawTags,
    ...(document.transporters
      ? { transporters: [...document.transporters] }
      : {}),
    ...(document.quirks ? { quirks: [...document.quirks] } : {}),
    ...(weaponQuirks ? { weaponQuirks } : {}),
  };
}

function samePlainValue(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (Array.isArray(a) || Array.isArray(b)) {
    return (
      Array.isArray(a) &&
      Array.isArray(b) &&
      a.length === b.length &&
      a.every((item, index) => samePlainValue(item, b[index]))
    );
  }
  if (
    typeof a !== 'object' ||
    a === null ||
    typeof b !== 'object' ||
    b === null
  ) {
    return false;
  }
  const aRec = a as Record<string, unknown>;
  const bRec = b as Record<string, unknown>;
  for (const key of new Set([...Object.keys(aRec), ...Object.keys(bRec)])) {
    if (!samePlainValue(aRec[key], bRec[key])) return false;
  }
  return true;
}

/** Match untouched parse-time scalars, including `NaN` that JSON serialized as `null`. */
function sameOriginValue(current: unknown, origin: unknown): boolean {
  return (
    (Number.isNaN(origin) && current === null) ||
    samePlainValue(current, origin)
  );
}

function mergePlainRecord<T extends object>(
  current: T | undefined,
  origin: T,
  next: T,
): T {
  const currentRec = (current ?? {}) as Record<string, unknown>;
  const originRec = origin as Record<string, unknown>;
  const nextRec = next as Record<string, unknown>;
  const merged: Record<string, unknown> = { ...currentRec };
  for (const key of new Set([
    ...Object.keys(originRec),
    ...Object.keys(nextRec),
  ])) {
    if (sameOriginValue(currentRec[key], originRec[key])) {
      if (nextRec[key] === undefined) {
        delete merged[key];
      } else {
        merged[key] = nextRec[key];
      }
    }
  }
  return merged as T;
}

/** Assemble a Battle Armor unit from common and BA-specific parsed fields. */
export function buildCombinedBattleArmorUnit(
  commonFields: BattleArmorCommonFieldSource,
  typeSpecificFields: Partial<IBattleArmor>,
): IBattleArmor {
  const unit = combineCommonUnitFields<IBattleArmor>({
    commonFields,
    typeSpecificFields,
    idPrefix: 'battlearmor',
    unitType: UnitType.BATTLE_ARMOR,
    weightClass:
      getBattleArmorUnitWeightClass(typeSpecificFields.baWeightClass) ??
      WeightClass.LIGHT,
    // BLKBattleArmorFile.java:90 (`t.setWeight(t.getSquadSize())`): squad
    // transport bay tonnage (1 t/trooper), distinct from class budget
    // (`weightDesign`) and actual loaded mass (`totalWeight`).
    ...(typeSpecificFields.squadSize !== undefined
      ? { tonnage: typeSpecificFields.squadSize }
      : {}),
  });
  return { ...unit, canAntiMech: canMakeBAAntiMekAttacks(unit) };
}

/** Read and fail-closed-validate a Battle Armor BLK document (common + BA fields). */
function readBattleArmorDocument<TParsed extends ParsedBattleArmorFields>(
  document: IBlkDocument,
  adapter: BattleArmorSourceAdapter<TParsed>,
): ResolvedBattleArmorSource<TParsed> {
  const mismatch = adapter.sourceTypeError(document);
  if (mismatch) return { sourceErrors: [mismatch] };
  let commonFields: BattleArmorCommonFieldSource;
  try {
    commonFields = adapter.parseCommonFields(document);
  } catch (error) {
    if (!(error instanceof UnsupportedBlkTechnologyError)) throw error;
    return { sourceErrors: [error.message] };
  }
  const parsed = adapter.readBattleArmorFields(document);
  return {
    ...parsed,
    commonFields,
    fields: { ...parsed.fields, techBase: commonFields.technology.techBase },
    sourceErrors: [...commonFields.errors, ...parsed.fields.errors],
  };
}

/** Read and fail-closed-validate a Battle Armor unit's attached BLK source. */
export function readBattleArmorSource<TParsed extends ParsedBattleArmorFields>(
  unit: IBattleArmor,
  adapter: BattleArmorSourceAdapter<TParsed>,
): ResolvedBattleArmorSource<TParsed> | undefined {
  const document =
    unit.nativePersonnelConstruction ?? unit.headerlessBattleArmorConstruction;
  return document ? readBattleArmorDocument(document, adapter) : undefined;
}

/** Fail closed whenever an attached BLK source carries parse-stage errors. */
export function assertValidBattleArmorSource<
  TParsed extends ParsedBattleArmorFields,
>(
  source: ResolvedBattleArmorSource<TParsed> | undefined,
  errorPrefix: string,
): ParsedBattleArmorSource<TParsed> | undefined {
  if (source?.sourceErrors.length) {
    throw new Error(`${errorPrefix}: ${source.sourceErrors.join('; ')}`);
  }
  return source && 'fields' in source ? source : undefined;
}

function buildUnitFromSource<TParsed extends ParsedBattleArmorFields>(
  source: ParsedBattleArmorSource<TParsed>,
  document: IBlkDocument,
): IBattleArmor {
  const built = buildCombinedBattleArmorUnit(
    source.commonFields,
    source.fields,
  );
  return hasNativeBlkHeader(document)
    ? built
    : withNativeBlkUnitTechnology(built, document);
}

/**
 * Reconcile a Battle Armor unit whose attached BLK source changed after `parse`,
 * refreshing untouched parse snapshots from the current source while preserving
 * every caller-edited typed field.
 */
export function reconcileNativeBattleArmorUnit<
  TParsed extends ParsedBattleArmorFields,
>(
  input: IBattleArmor,
  adapter: BattleArmorSourceAdapter<TParsed>,
): IBattleArmor {
  const currentDoc =
    input.nativePersonnelConstruction ??
    input.headerlessBattleArmorConstruction;
  const originDoc = input.parsedBattleArmorSource;
  if (!currentDoc || !originDoc || samePlainValue(originDoc, currentDoc)) {
    return input;
  }

  const nextSource = readBattleArmorDocument(currentDoc, adapter);
  if (!('fields' in nextSource) || nextSource.sourceErrors.length > 0) {
    return input;
  }
  const originSource = readBattleArmorDocument(originDoc, adapter);
  if (!('fields' in originSource) || originSource.sourceErrors.length > 0) {
    return input;
  }

  const originUnit = buildUnitFromSource(originSource, originDoc);
  const nextUnit = buildUnitFromSource(nextSource, currentDoc);
  const inputRec = input as unknown as Record<string, unknown>;
  const originRec = originUnit as unknown as Record<string, unknown>;
  const nextRec = nextUnit as unknown as Record<string, unknown>;
  const mergedRec: Record<string, unknown> = { ...inputRec };

  for (const key of new Set([
    ...Object.keys(originRec),
    ...Object.keys(nextRec),
  ])) {
    if (SKIP_MERGE_KEYS.has(key)) continue;
    if (key === 'metadata') {
      mergedRec[key] = mergePlainRecord(
        input.metadata,
        originUnit.metadata,
        nextUnit.metadata,
      );
    } else if (key === 'movement') {
      mergedRec[key] = mergePlainRecord(
        input.movement,
        originUnit.movement,
        nextUnit.movement,
      );
    } else if (key === 'equipment') {
      if (
        sameBattleArmorEquipment(input.equipment, originUnit.equipment) &&
        input.equipment.every(
          (mount, i) =>
            mount.sourceRow === itemAt(originUnit.equipment, i).sourceRow,
        )
      ) {
        mergedRec[key] = nextUnit.equipment;
      }
    } else if (sameOriginValue(inputRec[key], originRec[key])) {
      if (nextRec[key] === undefined) {
        delete mergedRec[key];
      } else {
        mergedRec[key] = nextRec[key];
      }
    }
  }

  if (sameOriginValue(input.canAntiMech, originUnit.canAntiMech)) {
    mergedRec['canAntiMech'] = canMakeBAAntiMekAttacks(
      mergedRec as unknown as IBattleArmor,
    );
  }

  return mergedRec as unknown as IBattleArmor;
}
