/**
 * MTF / BattleMech failed-equipment extraction for UnitLoaderService.
 *
 * Delegates exclusively to the shared failed-equipment owner
 * (`packages/engine/src/utils/validation/failedEquipment.ts`) so loader markers, critical slots
 * vs `Weapons:` summary, `nocrit:` lines, and known-identity resolution never
 * drift or duplicate tables.
 *
 * Pinned MegaMek citations (48fcb2f64a1b3f2d575707ce5653dad64927b587):
 * - loaders/MtfFile.java:544-552,803-810,939-1053,1189-1241,1735-1737,1883-1885
 * - units/Entity.java:710,5186-5188
 */

import {
  getMTFCriticalSlotSystemIdentity,
  getMTFCriticalSlotSystemToken,
} from '@/services/conversion/MTFVocabulary';
import { isClanSourceChassis } from '@/services/units/handlers/unitHandlerShared';
import { getFixedLimbSlotNames } from '@/utils/construction/slotOperations/topology';
import { itemAt } from '@/utils/indexed';
import {
  evaluateMtfFailedEquipment,
  unarmoredMtfCriticalSlotToken,
  isKnownSourceEquipment,
  type IMtfFailedEquipmentDocument,
} from '@/utils/validation/failedEquipment';

import type { IRawSerializedUnit } from './types';

import { mapMechLocation } from './componentMappers';

interface ISerializedMtfSource {
  readonly text?: string;
  readonly configuration?: string;
  readonly noCritLines?: readonly string[];
  readonly failedEquipment?: readonly string[];
}

function readStringArray(value: unknown): readonly string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const strings = value.filter(
    (entry): entry is string => typeof entry === 'string' && entry.length > 0,
  );
  return strings.length > 0 ? strings : undefined;
}

function readMtfSource(
  serialized: IRawSerializedUnit,
): ISerializedMtfSource | undefined {
  const raw = serialized.mtfSource;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return undefined;
  }
  const record = raw as Readonly<Record<string, unknown>>;
  return {
    ...(typeof record.text === 'string' ? { text: record.text } : {}),
    ...(typeof record.configuration === 'string'
      ? { configuration: record.configuration }
      : {}),
    ...(readStringArray(record.noCritLines)
      ? { noCritLines: readStringArray(record.noCritLines) }
      : {}),
    ...(readStringArray(record.failedEquipment)
      ? { failedEquipment: readStringArray(record.failedEquipment) }
      : {}),
  };
}

function normalizeMatchKey(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function deriveTechContext(
  serialized: IRawSerializedUnit,
  mtfSource?: ISerializedMtfSource,
): { readonly isClan: boolean; readonly isMixedTech: boolean } {
  const rawTech = serialized.techBase ?? '';
  const upper = rawTech.trim().toUpperCase();
  if (upper === 'MIXED') {
    return { isClan: false, isMixedTech: true };
  }
  if (mtfSource?.text) {
    const match = /^techbase\s*:(.*)$/im.exec(mtfSource.text);
    if (match) {
      const value = itemAt(match, 1).trim();
      return {
        isClan: isClanSourceChassis(value),
        isMixedTech: /\bmixed\b/i.test(value),
      };
    }
  }
  return {
    isClan: upper === 'CLAN' || isClanSourceChassis(rawTech),
    isMixedTech: /\bmixed\b/i.test(rawTech),
  };
}

/**
 * Whether `serialized` represents a native MTF import carrying critical slots.
 * In MegaMek (`MtfFile.java:803-810,1883-1885`), `Weapons:` summary lines are
 * skipped; only critical-slot blocks and `nocrit:` lines define mounted and
 * failed equipment.
 */
export function isNativeMtfWithCriticalSlots(
  serialized: IRawSerializedUnit,
): boolean {
  return (
    readMtfSource(serialized) !== undefined &&
    serialized.criticalSlots !== undefined &&
    Object.keys(serialized.criticalSlots).length > 0
  );
}

/**
 * Early portable saves wrote the editor label at each fixed limb position.
 * Translate only those cells for lookup. Native MTF parsing and the original
 * grid retain their own spellings (MtfFile.java:911-941,953-1003,1189-1203).
 */
function portableGridForLookup(
  grid: IRawSerializedUnit['criticalSlots'],
): IRawSerializedUnit['criticalSlots'] {
  if (!grid) return grid;
  return Object.fromEntries(
    Object.entries(grid).map(([key, slots]) => {
      const location = mapMechLocation(key);
      if (!location) return [key, slots];
      const fixed = getFixedLimbSlotNames(location);
      if (!fixed.size) return [key, slots];
      return [
        key,
        slots.map((cell, index) => {
          const label = fixed.get(index);
          if (!cell || !label || unarmoredMtfCriticalSlotToken(cell) !== label)
            return cell;
          const identity = getMTFCriticalSlotSystemIdentity(label);
          return (identity && getMTFCriticalSlotSystemToken(identity)) ?? cell;
        }),
      ];
    }),
  );
}

/**
 * Resolve loader-failed equipment names for a BattleMech definition entering
 * `UnitLoaderService.mapToUnitState`.
 *
 * Returns exact post-strip source names prior to verifier ignore filtering
 * (matching `Entity.failedEquipmentList`, `Entity.java:710,5186-5188`) so
 * `VAL-UNIV-016` applies the single policy owner consistently.
 */
export function resolveMechFailedEquipment(
  serialized: IRawSerializedUnit,
  unresolvedEquipmentIds: readonly string[] = [],
): readonly string[] {
  const mtfSource = readMtfSource(serialized);
  const explicitNoCritLines =
    mtfSource?.noCritLines ?? readStringArray(serialized.noCritLines);
  const hasMtfText = Boolean(mtfSource?.text);
  const hasCriticalSlots = serialized.criticalSlots !== undefined;
  const hasExplicitNoCrit = !hasMtfText && Boolean(explicitNoCritLines?.length);

  const failed: string[] = [];

  if (hasCriticalSlots || hasMtfText || hasExplicitNoCrit) {
    const doc: IMtfFailedEquipmentDocument = {
      criticalSlots: mtfSource
        ? serialized.criticalSlots
        : portableGridForLookup(serialized.criticalSlots),
      techBase: serialized.techBase,
      configuration: serialized.configuration,
      ...(hasMtfText || mtfSource?.configuration
        ? {
            mtfSource: {
              ...(hasMtfText ? { text: mtfSource?.text } : {}),
              ...(mtfSource?.configuration
                ? { configuration: mtfSource.configuration }
                : {}),
            },
          }
        : {}),
      // Pass explicit noCritLines only when mtfSource.text is absent so nocrit:
      // entries are never evaluated twice (failedEquipmentMtf.ts:40,236-242).
      ...(hasExplicitNoCrit ? { noCritLines: explicitNoCritLines } : {}),
    };
    failed.push(...evaluateMtfFailedEquipment(doc).loaderFailedEquipment);
  } else {
    const precomputed =
      mtfSource?.failedEquipment ?? readStringArray(serialized.failedEquipment);
    if (precomputed) {
      failed.push(...precomputed);
    }
  }

  // Non-MTF / explicitly placed serialized equipment entries that missed the
  // editor lookup catalog: verify against the single identity owner so known
  // items with unresolved mass or missing editor catalog rows are never flagged.
  if (unresolvedEquipmentIds.length > 0) {
    const { isClan, isMixedTech } = deriveTechContext(serialized, mtfSource);
    const seenKeys = new Set(failed.map(normalizeMatchKey));
    for (const rawId of unresolvedEquipmentIds) {
      const trimmed = rawId.trim();
      if (!trimmed) continue;
      if (
        isKnownSourceEquipment(trimmed, {
          family: 'mtf-crit',
          isClan,
          isMixedTech,
        })
      ) {
        continue;
      }
      const key = normalizeMatchKey(trimmed);
      if (seenKeys.has(key)) continue;
      seenKeys.add(key);
      failed.push(trimmed);
    }
  }

  return failed;
}
