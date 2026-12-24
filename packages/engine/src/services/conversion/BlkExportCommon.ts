/**
 * Shared identity, header, armor-code, and line-safety helpers for BLK export.
 *
 * Pinned MegaMek authority (`config/reference-policy/derivation.json` goalPins,
 * commit `48fcb2f64a1b3f2d575707ce5653dad64927b587`):
 * - `BLKFile.java:796-810` (Name, Model, mul id:, year, type, role)
 * - `BLKFile.java:1377-1410` (`getType`: Mixed chassis + rules level formatting)
 * - `EquipmentType.java:84-136` (shared via `packages/engine/src/types/formats/blk-armor-codes.json`)
 */

import type { IUnitTechBaseIdentity } from '@/types/construction/TechBaseConfiguration';
import type { IUnitMetadata } from '@/types/unit/BattleMechInterfaces';
import type { IUnitPublication } from '@/types/unit/UnitPublication';

import { isSupportBarRating } from '@/types/construction/SupportArmorCodes';
import { TechBaseMode } from '@/types/construction/TechBaseConfiguration';
import { RulesLevel } from '@/types/enums/RulesLevel';
import { TechBase } from '@/types/enums/TechBase';
import { parseNativeWeaponQuirkKey } from '@/utils/serialization/weaponQuirkParsing';

import { formatTechType } from './BlkExportServiceCore.formatters';
import { tag, writeLicenseHeader } from './BlkExportServiceCore.writers';

export interface IBlkExportIdentity {
  readonly chassis: string;
  readonly model: string;
  readonly mulId?: string;
  readonly year: number;
  readonly techBase: TechBase;
  readonly rulesLevel: RulesLevel;
  /** MegaMek's level 5, which the editor's `rulesLevel` holds as Experimental. */
  readonly isUnofficial?: boolean;
  readonly role?: string;
  readonly source?: string;
  readonly techBaseMode?: TechBaseMode;
  readonly chassisTechBase?: TechBase;
}

type IdentityCandidate = Partial<IUnitTechBaseIdentity> & {
  readonly chassis?: string;
  readonly model?: string;
  readonly mulId?: string | number;
  readonly year?: number;
  readonly techBase: TechBase;
  readonly rulesLevel: RulesLevel;
  readonly role?: string;
  readonly metadata?: IUnitMetadata;
  /** The definition an infantry, battle armor or ProtoMech editor was opened from. */
  readonly librarySource?: {
    readonly rulesLevel?: string;
    readonly role?: string;
    readonly source?: string;
  };
  /** The same facts in a vehicle or aircraft editor. */
  readonly sourcePublication?: IUnitPublication;
};

/**
 * Whether the design was loaded as Unofficial and its level has not been
 * changed since. An editor opened from a library definition reads Unofficial
 * as Experimental, so any other level is the player's own choice.
 */
function isStillUnofficial(unit: IdentityCandidate): boolean {
  const { librarySource, sourcePublication } = unit;
  const [tag, loadedLevel] = librarySource
    ? [librarySource.rulesLevel, RulesLevel.EXPERIMENTAL]
    : [sourcePublication?.rulesTag, sourcePublication?.rulesLevel];
  return tag === 'UNOFFICIAL' && unit.rulesLevel === loadedLevel;
}

/**
 * Extract common BLK header identity from either an editor store state or a
 * native handler-parsed `IBaseUnit` (which places chassis/model/year in
 * `metadata`).
 */
export function extractBlkIdentity(
  unit: IdentityCandidate,
): IBlkExportIdentity {
  const chassis = unit.chassis ?? unit.metadata?.chassis ?? '';
  const model = unit.model ?? unit.metadata?.model ?? '';
  const year = unit.year ?? unit.metadata?.year ?? 3025;
  const rawMulId = unit.mulId;
  const loaded = unit.librarySource ?? unit.sourcePublication;
  const mulId =
    rawMulId === undefined || String(rawMulId) === '-1'
      ? undefined
      : String(rawMulId);

  return {
    chassis,
    model,
    mulId,
    year,
    techBase: unit.techBase,
    rulesLevel: unit.rulesLevel,
    isUnofficial: isStillUnofficial(unit),
    role: unit.role ?? unit.metadata?.role ?? loaded?.role,
    source: unit.metadata?.source ?? loaded?.source,
    techBaseMode: unit.techBaseMode,
    chassisTechBase: unit.chassisTechBase,
  };
}

/**
 * Format the BLK `<type>` tag value, preserving Mixed Tech chassis side and
 * rules level per MegaMek `BLKFile.java:1377-1410`.
 */
export function formatBlkTypeHeader(identity: IBlkExportIdentity): string {
  if (identity.techBaseMode === TechBaseMode.MIXED) {
    const chassisSide = identity.chassisTechBase ?? identity.techBase;
    const base =
      chassisSide === TechBase.CLAN
        ? 'Mixed (Clan Chassis)'
        : 'Mixed (IS Chassis)';
    if (identity.isUnofficial) return `${base} Unofficial`;
    if (identity.rulesLevel === RulesLevel.ADVANCED) {
      return `${base} Advanced`;
    }
    if (identity.rulesLevel === RulesLevel.EXPERIMENTAL) {
      return `${base} Experimental`;
    }
    return base;
  }
  if (identity.isUnofficial) {
    return identity.techBase === TechBase.CLAN ? 'Clan Level 5' : 'IS Level 5';
  }
  return formatTechType(identity.techBase, identity.rulesLevel);
}

/**
 * Resolve whether the unit chassis is Clan, respecting Mixed Tech
 * `chassisTechBase` when present (`BLKFile.java:1379-1384`).
 */
export function isClanChassisIdentity(identity: IBlkExportIdentity): boolean {
  if (identity.techBaseMode === TechBaseMode.MIXED) {
    return (identity.chassisTechBase ?? identity.techBase) === TechBase.CLAN;
  }
  return identity.techBase === TechBase.CLAN;
}

/**
 * Validate that a single BLK value line contains no embedded line breaks or
 * tag delimiters (`<` / `>`) that would corrupt block boundaries.
 */
export function validateBlkLine(
  value: string,
  label: string,
  errors: string[],
): void {
  if (/[\r\n<>]/.test(value)) {
    errors.push(
      `${label} must be a single BLK line without tags: ${JSON.stringify(value)}`,
    );
  }
}

/**
 * The unit's quirks as BLK blocks (`BLKFile.java:825-850`), empty without any.
 * A weapon quirk under a plain weapon name has no slot, so it is not written
 * (the saved-design download reports it).
 */
export function blkQuirkBlocks(
  unit: {
    readonly quirks?: readonly string[];
    readonly weaponQuirks?: Readonly<Record<string, readonly string[]>>;
  },
  errors: string[],
): string[] {
  const weaponLines = Object.entries(unit.weaponQuirks ?? {}).flatMap(
    ([key, quirks]) =>
      parseNativeWeaponQuirkKey(key) ? quirks.map((id) => `${id}:${key}`) : [],
  );
  return [
    ['quirks', unit.quirks ?? []] as const,
    ['weaponQuirks', weaponLines] as const,
  ].flatMap(([name, entries]) => {
    entries.forEach((entry) => validateBlkLine(entry, name, errors));
    return entries.length > 0 ? [tag(name, entries.join('\n')), ''] : [];
  });
}

/**
 * Write the standard BLK preamble and identity header (`BLKFile.java:752-810`)
 * and the source book (`:1132-1134`). `includeRole` writes `Undefined` for a
 * unit without a role; a known role is always written.
 */
export function writeBlkCommonHeader(
  lines: string[],
  blkUnitType: string,
  identity: IBlkExportIdentity,
  options: { readonly includeRole: boolean },
): void {
  writeLicenseHeader(lines);

  lines.push(tag('BlockVersion', '1'));
  lines.push(tag('Version', 'MAM0'));
  lines.push(tag('UnitType', blkUnitType));
  lines.push(tag('Name', identity.chassis));
  lines.push(tag('Model', identity.model));
  if (identity.mulId !== undefined) {
    lines.push(tag('mul id:', identity.mulId));
  }
  lines.push('');

  lines.push(tag('year', identity.year.toString()));
  lines.push(tag('type', formatBlkTypeHeader(identity)));
  if (identity.role || options.includeRole) {
    lines.push(tag('role', identity.role || 'Undefined'));
  }
  if (identity.source) lines.push(tag('source', identity.source));
  lines.push('');
}

/**
 * Validate a support-vehicle tech rating index (A=0 .. F=5).
 */
export function validateSupportTechRating(
  value: number,
  tagName: string,
  errors: string[],
): void {
  if (!Number.isInteger(value) || value < 0 || value > 5) {
    errors.push(
      `Unsupported ${tagName}: expected integer 0..5 (A..F), got ${value}`,
    );
  }
}

/**
 * Validate a support-vehicle BAR rating (2..10 per `BLKFile.java:499-510`,
 * `EquipmentType.java:128-136`).
 */
export function validateSupportBarRating(
  value: number,
  errors: string[],
): void {
  if (!isSupportBarRating(value)) {
    errors.push(
      `Unsupported support BAR rating: expected integer 2..10, got ${value}`,
    );
  }
}

export { barArmorTypeCode } from '@/types/construction/SupportArmorCodes';
