/**
 * Pure MTF source failed-equipment resolver for BattleMechs / IndustrialMechs.
 *
 * Accepts a parsed MTF unit (`IMTFParsedUnit` or structural subset) directly
 * and derives tech base, QuadVee configuration, critical-slot tokens, and
 * `nocrit:` lines without callers repeating table facts.
 *
 * Pinned MegaMek citations (48fcb2f64a1b3f2d575707ce5653dad64927b587):
 * - loaders/MtfFile.java:544-552 (parseCrits + parseNoCritEquipment)
 * - loaders/MtfFile.java:737 (line trim), 848-890 (techbase / mixed tech)
 * - loaders/MtfFile.java:939-1053 (ARMORED, system slots, SIZE, OMNIPOD, T, R, SPLIT, facings, |)
 * - loaders/MtfFile.java:1189-1203 (EMPTY guard + mek.addFailedEquipment(critName))
 * - loaders/MtfFile.java:1210-1212 (getEquipmentType techBase routing)
 * - loaders/MtfFile.java:1224-1241,1735-1737 (nocrit: parsing via unqualified EquipmentType.get)
 * - loaders/MtfFile.java:1883-1885 (Weapons: summary section is skipped)
 * - units/QuadVee.java:65-91 (Conversion Gear pre-placed as TYPE_SYSTEM; skipped at MtfFile:1001)
 * - verifier/TestMek.java:763; verifier/TestEntity.java:143-144,1624-1638
 */

import { javaTrim, parseField } from '@/services/conversion/MTFParser.types';
import { isClanSourceChassis } from '@/services/units/handlers/unitHandlerShared';

import { resolveSourceEquipmentIdentity } from './failedEquipmentLookup';
import {
  buildFailedEquipmentEvaluation,
  type IFailedEquipmentEvaluation,
} from './failedEquipmentPolicy';

/** Structural input compatible with `IMTFParsedUnit` returned by `MTFParserService.parse`. */
export interface IMtfFailedEquipmentDocument {
  readonly criticalSlots?: Readonly<
    Record<string, ReadonlyArray<string | null>>
  >;
  readonly techBase?: string;
  readonly configuration?: string;
  readonly mtfSource?: {
    readonly text?: string;
    readonly configuration?: string;
  };
  /** Optional explicit `nocrit:` payloads (without leading `nocrit:`) when `mtfSource.text` is absent. */
  readonly noCritLines?: readonly string[];
}

export interface IMtfFailedEquipmentOptions {
  readonly ignoreList?: readonly string[];
  /** Default `true` (`TestXMLOption.java:79-80`). */
  readonly showFailedEquip?: boolean;
}

const MTF_SYSTEM_CRIT_EXACT_LOWER = new Set<string>([
  'fusion engine',
  'engine',
  'life support',
  'sensors',
  'cockpit',
  'gyro',
  'shoulder',
  'hip',
  'landing gear',
  'avionics',
]);

/**
 * Whether an unarmored MTF critical-slot token is a hardcoded MegaMek system
 * crit (`MtfFile.java:962-1003`, `QuadVee.java:65-91`).
 *
 * Intentionally does NOT include `Command Console` or `Dual Cockpit`:
 * `MtfFile.java:977` only exempts `"Cockpit"`, so those tokens flow into
 * `failedEquipment` and are suppressed by `UnitVerifierOptions.xml:44`.
 */
function isMtfSystemCriticalSlot(
  unarmoredToken: string,
  options?: { readonly isQuadVee?: boolean },
): boolean {
  const trimmed = unarmoredToken.trim();
  if (!trimmed) return false;
  const lower = trimmed.toLowerCase();
  if (MTF_SYSTEM_CRIT_EXACT_LOWER.has(lower)) {
    return true;
  }
  // MtfFile.java:987: `critName.contains("Actuator")`
  if (trimmed.includes('Actuator')) {
    return true;
  }
  // QuadVee.java:65-91 + MtfFile.java:1001: Conversion Gear is pre-placed as TYPE_SYSTEM.
  if (options?.isQuadVee && lower === 'conversion gear') {
    return true;
  }
  return false;
}

export interface IStrippedMtfCritToken {
  readonly critName: string;
  readonly isSystem: boolean;
  readonly isEmpty: boolean;
}

/** MtfFile.java:953-957 removes only (ARMORED) before checking for systems. */
export function unarmoredMtfCriticalSlotToken(rawToken: string): string {
  const token = rawToken.trim();
  return token.toUpperCase().endsWith('(ARMORED)')
    ? token.slice(0, -'(ARMORED)'.length).trim()
    : token;
}

/**
 * Strip MTF critical-slot decorators strictly per `MtfFile.java:944-1049`:
 * `(ARMORED)`, system-crit check, `:SIZE:<n>`, `(OMNIPOD)`, `(T)`, `(R)`,
 * `(SPLIT)`, `(FL)/(FR)/(RL)/(RR)`, and `a|b` primary split.
 */
function stripMtfCriticalSlotToken(
  rawToken: string,
  options?: { readonly isQuadVee?: boolean },
): IStrippedMtfCritToken {
  let critName = unarmoredMtfCriticalSlotToken(rawToken);
  let critNameUpper = critName.toUpperCase();

  if (isMtfSystemCriticalSlot(critName, options)) {
    return { critName, isSystem: true, isEmpty: false };
  }

  // MtfFile.java:1005-1009
  const sizeIndex = critNameUpper.indexOf(':SIZE:');
  if (sizeIndex > 0) {
    critNameUpper = critNameUpper.slice(0, sizeIndex);
  }
  // MtfFile.java:1010-1024
  if (critNameUpper.endsWith('(OMNIPOD)')) {
    critNameUpper = critNameUpper
      .slice(0, critNameUpper.length - '(OMNIPOD)'.length)
      .trim();
  }
  if (critNameUpper.endsWith('(T)')) {
    critNameUpper = critNameUpper.slice(0, critNameUpper.length - 3).trim();
  }
  if (critNameUpper.endsWith('(R)')) {
    critNameUpper = critNameUpper.slice(0, critNameUpper.length - 3).trim();
  }
  if (critNameUpper.endsWith('(SPLIT)')) {
    critNameUpper = critNameUpper.slice(0, critNameUpper.length - 7).trim();
  }
  // MtfFile.java:1027-1042
  for (const facing of ['(FL)', '(FR)', '(RL)', '(RR)'] as const) {
    if (critNameUpper.endsWith(facing)) {
      critNameUpper = critNameUpper.slice(0, critNameUpper.length - 4).trim();
    }
  }
  // MtfFile.java:1043
  critName = critName.slice(0, critNameUpper.length);

  // MtfFile.java:1045-1049: combined slot checks primary (left) token for failure.
  const pipeIndex = critName.indexOf('|');
  if (pipeIndex >= 0) {
    critName = critName.slice(0, pipeIndex);
  }

  // MtfFile.java:1190: `-Empty-` (and blank) are empty slots, never failed equipment.
  const isEmpty = critName === '' || critName === '-Empty-';
  return { critName, isSystem: false, isEmpty };
}

/**
 * Extract raw `nocrit:` payloads from raw MTF text (`MtfFile.java:737,1735-1737`).
 */
export function extractMtfNoCritLines(mtfText: string): readonly string[] {
  const results: string[] = [];
  for (const rawLine of mtfText.split(/\r?\n/)) {
    const trimmed = javaTrim(rawLine);
    if (trimmed.toLowerCase().startsWith('nocrit:')) {
      results.push(trimmed.slice('nocrit:'.length));
    }
  }
  return results;
}

/**
 * The technology a 'Mech's equipment names are looked up with. The `techbase:`
 * line of the source file decides, as in MegaMek (MtfFile.java:828-908); the
 * saved value counts only without that line.
 */
export function resolveMtfTechContext(document: IMtfFailedEquipmentDocument): {
  readonly isClan: boolean;
  readonly isMixedTech: boolean;
} {
  if (document.mtfSource?.text) {
    const rawTechBase = parseField(
      document.mtfSource.text.split(/\r?\n/),
      'techbase',
    );
    if (rawTechBase) {
      return {
        isClan: isClanSourceChassis(rawTechBase),
        isMixedTech: /\bmixed\b/i.test(rawTechBase),
      };
    }
  }
  const techBase = (document.techBase ?? '').trim().toUpperCase();
  if (techBase === 'MIXED') {
    return { isClan: false, isMixedTech: true };
  }
  return {
    isClan: techBase === 'CLAN' || isClanSourceChassis(document.techBase ?? ''),
    isMixedTech: /\bmixed\b/i.test(document.techBase ?? ''),
  };
}

/**
 * Evaluate failed source equipment for a parsed MTF unit (`IMTFParsedUnit` or
 * structural subset). Inspects critical-slot location blocks and `nocrit:`
 * lines while skipping `Weapons:` summary entries (`MtfFile.java:1883-1885`).
 */
export function evaluateMtfFailedEquipment(
  document: IMtfFailedEquipmentDocument,
  options?: IMtfFailedEquipmentOptions,
): IFailedEquipmentEvaluation {
  const { isClan, isMixedTech } = resolveMtfTechContext(document);
  const config =
    document.mtfSource?.configuration ?? document.configuration ?? '';
  const isQuadVee = /quadvee/i.test(config);
  const loaderFailed: string[] = [];

  // 1. Critical-slot location blocks (MtfFile.java:546-548,939-1208)
  if (document.criticalSlots) {
    for (const slots of Object.values(document.criticalSlots)) {
      for (const cell of slots) {
        if (cell === null || cell === undefined) continue;
        const stripped = stripMtfCriticalSlotToken(cell, { isQuadVee });
        if (stripped.isSystem || stripped.isEmpty) continue;

        const resolved = resolveSourceEquipmentIdentity(stripped.critName, {
          family: 'mtf-crit',
          isClan,
          isMixedTech,
        });
        if (!resolved) {
          loaderFailed.push(stripped.critName);
        }
      }
    }
  }

  // 2. `nocrit:` lines (MtfFile.java:550-551,1224-1241,1735-1737)
  const noCritEntries: string[] = [];
  if (document.mtfSource?.text) {
    noCritEntries.push(...extractMtfNoCritLines(document.mtfSource.text));
  }
  if (document.noCritLines) {
    noCritEntries.push(...document.noCritLines);
  }

  for (const rawNoCrit of noCritEntries) {
    const splitIndex = rawNoCrit.indexOf(':');
    const equipName =
      splitIndex > 0 ? rawNoCrit.slice(0, splitIndex) : rawNoCrit;
    if (!equipName.trim()) continue;

    // MtfFile.java:1231 calls EquipmentType.get(name) with techBase=null and no prefix fallback.
    const resolved = resolveSourceEquipmentIdentity(equipName, {
      family: 'mtf-nocrit',
      isClan: false,
      isMixedTech: true,
    });
    if (!resolved) {
      loaderFailed.push(equipName);
    }
  }

  return buildFailedEquipmentEvaluation('mek', loaderFailed, options);
}

/**
 * Convenience wrapper returning only the unignored failed equipment names for a
 * parsed MTF unit (`IMTFParsedUnit` or structural subset).
 */
export function findFailedMtfEquipment(
  document: IMtfFailedEquipmentDocument,
  options?: IMtfFailedEquipmentOptions,
): readonly string[] {
  return evaluateMtfFailedEquipment(document, options).failedEquipment;
}
